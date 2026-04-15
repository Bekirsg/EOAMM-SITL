#!/usr/bin/env python3
"""
ros_env_wrapper.py — Gymnasium environment over ROS 2 for EOAMM-SITL.

Wraps the Gazebo simulation as a gym.Env subclass.
State, actions, and rewards are exchanged via ROS 2 topics.

State vector s_t ∈ ℝ^26 (per Section 4.5):
  [q(6), q̇(6), x_EE(3), x_target(3), e(3), ė(3), τ_prev(8→normalized), w(q)(1)]
  Note: 6+6+3+3+3+3+1 = 25; pad τ_prev to 1 (scalar norm) for 26 total.

Action: a_t ∈ ℝ^8 — scaled joint torques in [-tau_max, +tau_max]

Reward: R_t = -(w1*||e||^2 + w2*||τ||^2 + w3*||Δτ||^2 + w4*1_collision) + w5*w(q)
"""

import logging
import queue
import threading
import time
from typing import Any, Optional, Tuple

import gymnasium as gym
import numpy as np
import rclpy
from rclpy.node import Node
from rclpy.qos import QoSProfile, ReliabilityPolicy, HistoryPolicy
from sensor_msgs.msg import JointState
from std_msgs.msg import Bool, Float32MultiArray, Float64MultiArray
from geometry_msgs.msg import PoseStamped, Twist

logger = logging.getLogger(__name__)


class EOAMMRosEnv(gym.Env):
    """
    Gymnasium environment wrapping the EOAMM-SITL ROS 2 simulation.

    Implements the complete interface required by SAC training:
      - observation_space: Box(26,) ∈ [-inf, inf]
      - action_space:      Box(8,)  ∈ [-1, 1] (scaled to ±tau_max internally)

    Reward function (Section 4.6):
      R_t = -(w1*||x_target - x_EE||² + w2*||τ||² + w3*||Δτ||² + w4*1_collision)
                 + w5*w(q)
    """

    metadata = {"render_modes": ["human"]}

    # Default reward weights (overridden by /reward_weights topic)
    DEFAULT_W1: float = 1.0
    DEFAULT_W2: float = 0.01
    DEFAULT_W3: float = 0.001
    DEFAULT_W4: float = 100.0
    DEFAULT_W5: float = 0.1

    # Episode termination
    MAX_STEPS:        int   = 1000
    SUCCESS_THRESHOLD: float = 0.02  # meters (< 20mm = success)
    SUCCESS_STEPS:     int   = 50

    def __init__(
        self,
        ros_node: Node,
        state_dim: int   = 26,
        action_dim: int  = 6,
        tau_max: float   = 150.0,
        n_joints: int    = 6,
        step_dt: float   = 0.01,  # 100 Hz
    ) -> None:
        super().__init__()

        self._node       = ros_node
        self.state_dim   = state_dim
        self.action_dim  = action_dim
        self.tau_max     = tau_max
        self.n_joints    = n_joints
        self.step_dt     = step_dt

        # Gym spaces
        self.observation_space = gym.spaces.Box(
            low=-np.inf, high=np.inf, shape=(state_dim,), dtype=np.float32
        )
        self.action_space = gym.spaces.Box(
            low=-1.0, high=1.0, shape=(action_dim,), dtype=np.float32
        )

        # ── Reward weights (updated via /reward_weights topic) ────────────
        self._w = np.array([
            self.DEFAULT_W1, self.DEFAULT_W2, self.DEFAULT_W3,
            self.DEFAULT_W4, self.DEFAULT_W5,
        ], dtype=np.float64)

        # ── Episode state ─────────────────────────────────────────────────
        self._q:            np.ndarray = np.zeros(n_joints)
        self._qd:           np.ndarray = np.zeros(n_joints)
        self._x_ee:         np.ndarray = np.zeros(3)
        self._x_target:     np.ndarray = np.array([0.5, 0.0, 0.5])
        self._e:            np.ndarray = np.zeros(3)
        self._ed:           np.ndarray = np.zeros(3)
        self._tau_prev:     np.ndarray = np.zeros(action_dim)
        self._manipulability: float    = 0.0
        self._collision:    bool       = False

        self._prev_e:       Optional[np.ndarray] = None
        self._step_count:   int   = 0
        self._success_count: int  = 0

        self._data_lock = threading.Lock()
        self._new_data  = threading.Event()

        # QoS
        qos = QoSProfile(
            reliability=ReliabilityPolicy.BEST_EFFORT,
            history=HistoryPolicy.KEEP_LAST,
            depth=5,
        )

        # ── Subscriptions ─────────────────────────────────────────────────
        self._joint_sub = ros_node.create_subscription(
            JointState, "/joint_states", self._on_joint_state, qos
        )
        self._tracking_sub = ros_node.create_subscription(
            PoseStamped, "/tracking_error", self._on_tracking_error, qos
        )
        self._collision_sub = ros_node.create_subscription(
            Bool, "/collision_detected", self._on_collision, qos
        )
        self._reward_weights_sub = ros_node.create_subscription(
            Float32MultiArray, "/reward_weights", self._on_reward_weights, 10
        )
        self._manip_sub = ros_node.create_subscription(
            Float32MultiArray, "/manipulability", self._on_manipulability, qos
        )

        # ── Publishers ────────────────────────────────────────────────────
        self._action_pub = ros_node.create_publisher(
            Float64MultiArray, "/rl_torque_command", 10
        )
        self._target_pub = ros_node.create_publisher(
            PoseStamped, "/target_pose", 10
        )

        logger.info("EOAMMRosEnv initialized (state_dim=%d, action_dim=%d)", state_dim, action_dim)

    # ── ROS Callbacks ─────────────────────────────────────────────────────

    def _on_joint_state(self, msg: JointState) -> None:
        with self._data_lock:
            for i in range(min(self.n_joints, len(msg.position))):
                self._q[i] = msg.position[i]
            for i in range(min(self.n_joints, len(msg.velocity))):
                self._qd[i] = msg.velocity[i]
        self._new_data.set()

    def _on_tracking_error(self, msg: PoseStamped) -> None:
        with self._data_lock:
            p = msg.pose.position
            self._e = np.array([p.x, p.y, p.z])
            if self._prev_e is not None:
                self._ed = (self._e - self._prev_e) / max(self.step_dt, 1e-9)
            self._prev_e = self._e.copy()

    def _on_collision(self, msg: Bool) -> None:
        with self._data_lock:
            self._collision = msg.data

    def _on_reward_weights(self, msg: Float32MultiArray) -> None:
        """Update reward weights [w1, w2, w3, w4, w5] at runtime."""
        with self._data_lock:
            for i, w in enumerate(msg.data[:5]):
                self._w[i] = float(w)

    def _on_manipulability(self, msg: Float32MultiArray) -> None:
        with self._data_lock:
            if msg.data:
                self._manipulability = float(msg.data[0])

    # ── Gymnasium Interface ───────────────────────────────────────────────

    def _get_obs(self) -> np.ndarray:
        """Assemble the 26-dimensional state vector."""
        with self._data_lock:
            # Normalize components
            q_norm   = self._q  / np.pi          # [-1, 1]
            qd_norm  = self._qd / 3.14159         # ~normalized
            e_norm   = np.clip(self._e, -2.0, 2.0) / 2.0
            ed_norm  = np.clip(self._ed, -5.0, 5.0) / 5.0
            tau_norm = np.linalg.norm(self._tau_prev) / (self.tau_max * self.action_dim)
            manip    = np.clip(self._manipulability, 0.0, 2.0) / 2.0

            # 6 + 6 + 3 + 3 + 3 + 3 + 1 + 1 = 26
            obs = np.concatenate([
                q_norm,      # 6
                qd_norm,     # 6
                self._x_ee,  # 3
                self._x_target,  # 3
                e_norm,      # 3
                ed_norm,     # 3
                [tau_norm],  # 1
                [manip],     # 1
            ]).astype(np.float32)

        # Ensure correct shape; pad/truncate to state_dim
        if len(obs) < self.state_dim:
            obs = np.pad(obs, (0, self.state_dim - len(obs)))
        return obs[:self.state_dim]

    def _compute_reward(self, action_scaled: np.ndarray) -> float:
        """
        Compute multi-objective reward R_t (Section 4.6).

        R_t = -(w1*||e||^2 + w2*||τ||^2 + w3*||Δτ||^2 + w4*1_collision) + w5*w(q)
        """
        with self._data_lock:
            e_norm   = self._e
            collision = self._collision
            manip     = self._manipulability
            tau       = action_scaled
            delta_tau = tau - self._tau_prev
            w = self._w.copy()

        r = -(
            w[0] * float(np.dot(e_norm, e_norm))         # position error
            + w[1] * float(np.dot(tau, tau))              # torque magnitude
            + w[2] * float(np.dot(delta_tau, delta_tau))  # jerk
            + w[3] * float(collision)                     # collision penalty
        ) + w[4] * float(manip)                           # manipulability bonus

        return float(r)

    def reset(
        self,
        *,
        seed: Optional[int] = None,
        options: Optional[dict] = None,
    ) -> Tuple[np.ndarray, dict]:
        """Reset episode: publish zero torques and return initial state."""
        super().reset(seed=seed)
        self._step_count    = 0
        self._success_count = 0
        self._collision     = False
        self._prev_e        = None
        self._tau_prev      = np.zeros(self.action_dim)

        # Randomize target within reachable workspace (for curriculum phase 1)
        if options and options.get("fixed_target"):
            self._x_target = np.array([0.5, 0.0, 0.5])
        else:
            # Random reachable target
            r     = 0.3 + 0.2 * self.np_random.random()
            theta = self.np_random.uniform(-np.pi / 4.0, np.pi / 4.0)
            phi   = self.np_random.uniform(-np.pi / 6.0, np.pi / 3.0)
            self._x_target = np.array([
                r * np.cos(theta) * np.cos(phi),
                r * np.sin(theta),
                0.3 + r * np.sin(phi),
            ])

        # Publish zero action
        zero_msg = Float64MultiArray()
        zero_msg.data = [0.0] * self.action_dim
        self._action_pub.publish(zero_msg)

        # Wait for fresh sensor data
        self._new_data.clear()
        self._new_data.wait(timeout=2.0)

        return self._get_obs(), {}

    def step(
        self, action: np.ndarray
    ) -> Tuple[np.ndarray, float, bool, bool, dict]:
        """
        Apply action, return (obs, reward, terminated, truncated, info).

        Args:
            action: (action_dim,) array in [-1, 1]; scaled to ±tau_max for publishing

        Returns:
            obs, reward, terminated, truncated, info
        """
        # Scale to torque range
        action_scaled = action.astype(np.float64) * self.tau_max

        # Clip for safety (redundant with safety_guard but safer)
        action_scaled = np.clip(action_scaled, -0.95 * self.tau_max, 0.95 * self.tau_max)

        # Publish torque command
        cmd = Float64MultiArray()
        cmd.data = action_scaled.tolist()
        self._action_pub.publish(cmd)

        # Wait for next observation
        self._new_data.clear()
        self._new_data.wait(timeout=1.0 / 50.0)  # Wait up to 20ms

        obs    = self._get_obs()
        reward = self._compute_reward(action_scaled)

        with self._data_lock:
            self._tau_prev = action_scaled.copy()
            error_norm = float(np.linalg.norm(self._e))
            collision  = self._collision

        self._step_count += 1

        # Termination conditions
        terminated = False
        truncated  = False

        # Success: error below threshold for N consecutive steps
        if error_norm < self.SUCCESS_THRESHOLD:
            self._success_count += 1
            if self._success_count >= self.SUCCESS_STEPS:
                terminated = True
        else:
            self._success_count = 0

        # Episode time limit
        if self._step_count >= self.MAX_STEPS:
            truncated = True

        # Collision → terminate immediately
        if collision:
            terminated = True
            reward -= 1000.0  # large penalty on top of reward function

        info = {
            "error_norm":    error_norm,
            "step":          self._step_count,
            "success_count": self._success_count,
            "collision":     collision,
        }

        return obs, reward, terminated, truncated, info

    def close(self) -> None:
        """Cleanup: publish zero torques."""
        zero_msg = Float64MultiArray()
        zero_msg.data = [0.0] * self.action_dim
        self._action_pub.publish(zero_msg)
        logger.info("EOAMMRosEnv closed.")
