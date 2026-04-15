#!/usr/bin/env python3
"""
train.py — RL agent training + inference ROS 2 node for EOAMM-SITL.

Dual-mode node:
  - training:   collects transitions, updates SAC from replay buffer
  - inference:  loads saved policy, publishes torques at 100 Hz

Publishes:
  /rl_torque_command  (Float64MultiArray) — raw torque commands
  /rl_diagnostics     (RLDiagnostics)     — reward, alpha, losses at 20 Hz

Subscribes:
  /joint_states       — current robot state
  /tracking_error     — tracking error
  /fuzzy_output       — blending weights (for diagnostics)
  /reward_weights     — runtime weight updates
"""

import logging
import os
import time
from pathlib import Path
from typing import Optional

import numpy as np
import rclpy
from rclpy.node import Node
from rclpy.qos import QoSProfile, ReliabilityPolicy, HistoryPolicy
import torch

from sensor_msgs.msg import JointState
from std_msgs.msg import Float32MultiArray, Float64MultiArray
from geometry_msgs.msg import PoseStamped
from eoamm_interfaces.msg import RLDiagnostics

from eoamm_rl.sac_agent import SACAgent
from eoamm_rl.ddpg_agent import DDPGAgent
from eoamm_rl.replay_buffer import PrioritizedReplayBuffer
from eoamm_rl.ros_env_wrapper import EOAMMRosEnv

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("rl_agent_node")

N_JOINTS   = 6
STATE_DIM  = 26
ACTION_DIM = 6
BATCH_SIZE = 256
UPDATE_AFTER_STEPS = 1000
UPDATE_EVERY_STEPS = 50
DIAG_RATE_HZ = 20.0
MODEL_DIR = Path("/models")


class RLAgentNode(Node):
    """
    ROS 2 node wrapping the SAC/DDPG training and inference loop.

    Mode 'inference': loads checkpoint, runs policy at 100 Hz.
    Mode 'training': asynchronously samples from replay buffer and updates.
    """

    def __init__(self) -> None:
        super().__init__("rl_agent_node")

        # Parameters
        self.declare_parameter("mode",        "inference")
        self.declare_parameter("state_dim",   STATE_DIM)
        self.declare_parameter("action_dim",  ACTION_DIM)
        self.declare_parameter("tau_max",     150.0)
        self.declare_parameter("active_algorithm", "SAC")

        self._mode      = self.get_parameter("mode").value
        self._tau_max   = self.get_parameter("tau_max").value
        self._algorithm = self.get_parameter("active_algorithm").value

        self.get_logger().info(
            f"RL Agent starting in {self._mode} mode with {self._algorithm}"
        )

        # Agent
        if self._algorithm == "DDPG":
            self._agent: SACAgent | DDPGAgent = DDPGAgent(
                state_dim=STATE_DIM, action_dim=ACTION_DIM, tau_max=self._tau_max
            )
        else:
            self._agent = SACAgent(
                state_dim=STATE_DIM, action_dim=ACTION_DIM, tau_max=self._tau_max
            )

        # Replay buffer (only used in training mode)
        self._buffer = PrioritizedReplayBuffer(
            capacity=1_000_000,
            state_dim=STATE_DIM,
            action_dim=ACTION_DIM,
        ) if self._mode == "training" else None

        # Try to load checkpoint
        ckpt = MODEL_DIR / f"{self._algorithm.lower()}_checkpoint.pt"
        if ckpt.exists():
            self._agent.load(str(ckpt))
            self.get_logger().info(f"Loaded checkpoint: {ckpt}")
        else:
            self.get_logger().warn(f"No checkpoint at {ckpt} — starting from scratch")

        # State
        self._q:        np.ndarray = np.zeros(N_JOINTS)
        self._qd:       np.ndarray = np.zeros(N_JOINTS)
        self._x_ee:     np.ndarray = np.zeros(3)
        self._x_target: np.ndarray = np.array([0.3, 0.0, 0.4])
        self._e:        np.ndarray = np.zeros(3)
        self._ed:       np.ndarray = np.zeros(3)
        self._tau_prev: np.ndarray = np.zeros(ACTION_DIM)
        self._manip:    float      = 0.0
        self._alpha_w:  float      = 0.0
        self._beta_w:   float      = 1.0
        self._reward_w: list[float] = [1.0, 0.01, 0.001, 100.0, 0.1]

        # Episode tracking
        self._total_steps:   int   = 0
        self._episode_num:   int   = 0
        self._episode_step:  int   = 0
        self._episode_return:float = 0.0

        # Training metrics
        self._last_critic_loss: float = 0.0
        self._last_actor_loss:  float = 0.0
        self._last_entropy:     float = 0.0

        qos_rt = QoSProfile(
            reliability=ReliabilityPolicy.BEST_EFFORT,
            history=HistoryPolicy.KEEP_LAST,
            depth=5,
        )

        # Subscriptions
        self.create_subscription(JointState, "/joint_states", self._on_joint_state, qos_rt)
        self.create_subscription(PoseStamped, "/tracking_error", self._on_tracking_error, qos_rt)
        self.create_subscription(Float32MultiArray, "/fuzzy_output", self._on_fuzzy, qos_rt)
        self.create_subscription(Float32MultiArray, "/reward_weights", self._on_reward_weights, 10)
        self.create_subscription(Float32MultiArray, "/manipulability", self._on_manipulability, qos_rt)

        # Publishers
        self._action_pub = self.create_publisher(Float64MultiArray, "/rl_torque_command", 10)
        self._diag_pub   = self.create_publisher(RLDiagnostics, "/rl_diagnostics", 10)

        # 100 Hz action timer
        self.create_timer(0.01, self._inference_step)
        # 20 Hz diagnostics timer
        self.create_timer(1.0 / DIAG_RATE_HZ, self._publish_diagnostics)

    # ── ROS callbacks ─────────────────────────────────────────────────────

    def _on_joint_state(self, msg: JointState) -> None:
        n = min(N_JOINTS, len(msg.position))
        
        # Guard against NaN virus from Gazebo
        if msg.position and np.isnan(msg.position).any():
            self.get_logger().warning("NaN detected in Gazebo joint position! Dropping frame.", throttle_duration_sec=1.0)
            return
        if msg.velocity and np.isnan(msg.velocity).any():
            self.get_logger().warning("NaN detected in Gazebo joint velocity! Dropping frame.", throttle_duration_sec=1.0)
            return
            
        self._q[:n]  = list(msg.position[:n])
        if len(msg.velocity) >= n:
            self._qd[:n] = list(msg.velocity[:n])

    def _on_tracking_error(self, msg: PoseStamped) -> None:
        p = msg.pose.position
        self._e = np.array([p.x, p.y, p.z])

    def _on_fuzzy(self, msg: Float32MultiArray) -> None:
        if len(msg.data) >= 2:
            self._alpha_w = float(msg.data[0])
            self._beta_w  = float(msg.data[1])

    def _on_reward_weights(self, msg: Float32MultiArray) -> None:
        self._reward_w = [float(x) for x in msg.data[:5]]

    def _on_manipulability(self, msg: Float32MultiArray) -> None:
        if msg.data:
            self._manip = float(msg.data[0])

    # ── State builder ─────────────────────────────────────────────────────

    def _build_state(self) -> np.ndarray:
        """Assemble 26-dimensional state vector."""
        tau_norm = float(np.linalg.norm(self._tau_prev)) / (self._tau_max * ACTION_DIM + 1e-9)
        state = np.concatenate([
            self._q  / np.pi,
            self._qd / 3.14159,
            self._x_ee,
            self._x_target,
            np.clip(self._e, -2, 2) / 2.0,
            np.clip(self._ed, -5, 5) / 5.0,
            [tau_norm],
            [min(self._manip / 2.0, 1.0)],
        ]).astype(np.float32)
        state[:STATE_DIM] = np.nan_to_num(state[:STATE_DIM], nan=0.0) # Ultimate safety net against PyTorch graph corruption
        return state[:STATE_DIM]

    # ── Reward computation ─────────────────────────────────────────────────

    def _compute_reward(self, tau: np.ndarray) -> float:
        """Section 4.6 reward function."""
        w = self._reward_w
        delta_tau = tau - self._tau_prev
        r = -(
            w[0] * float(np.dot(self._e, self._e))
            + w[1] * float(np.dot(tau, tau))
            + w[2] * float(np.dot(delta_tau, delta_tau))
        ) + w[4] * self._manip
        
        # Reward guard: if math collapses (e.g. tracking error e becomes NaN due to missing TF), penalize heavily but do not return NaN
        if np.isnan(r):
            self.get_logger().error("NaN computed in reward function! Shielding PyTorch.", throttle_duration_sec=1.0)
            return -1000.0
            
        return float(r)

    # ── Main inference step (100 Hz) ──────────────────────────────────────

    def _inference_step(self) -> None:
        state  = self._build_state()
        action = self._agent.select_action(
            state, deterministic=(self._mode == "inference")
        )

        # Clip for safety (Defense in Depth: Armor Layer 2)
        action = np.nan_to_num(action, nan=0.0, posinf=50.0, neginf=-50.0)
        action = np.clip(action, -50.0, 50.0)

        # Publish
        cmd = Float64MultiArray()
        cmd.data = action.tolist()
        self._action_pub.publish(cmd)

        # Compute reward and store transition (training mode)
        reward = self._compute_reward(action)
        self._episode_return += reward
        self._total_steps    += 1
        self._episode_step   += 1

        if self._mode == "training" and self._buffer is not None:
            next_state = self._build_state()  # approximate; ideally after env step
            self._buffer.add(state, action, reward, next_state, False)

            if (self._total_steps > UPDATE_AFTER_STEPS
                    and self._total_steps % UPDATE_EVERY_STEPS == 0):
                self._do_update()

        self._tau_prev = action

    def _do_update(self) -> None:
        """Sample from replay buffer and update SAC."""
        if self._buffer is None or self._buffer.size < BATCH_SIZE:
            return
        batch = self._buffer.sample(BATCH_SIZE, self._agent.device)
        states, actions, rewards, next_states, dones, weights, indices = batch

        if isinstance(self._agent, SACAgent):
            result = self._agent.update(states, actions, rewards, next_states, dones, weights)
            self._last_critic_loss = result.get("critic_loss", 0.0)
            self._last_actor_loss  = result.get("actor_loss", 0.0)
            self._last_entropy     = result.get("entropy", 0.0)
            self._buffer.update_priorities(indices, result["td_errors"])
        else:
            result = self._agent.update(states, actions, rewards, next_states, dones)
            self._last_critic_loss = result.get("critic_loss", 0.0)
            self._last_actor_loss  = result.get("actor_loss", 0.0)

        # Save checkpoint every 10k steps
        if self._total_steps % 10_000 == 0:
            MODEL_DIR.mkdir(parents=True, exist_ok=True)
            self._agent.save(str(MODEL_DIR / f"{self._algorithm.lower()}_checkpoint.pt"))
            self.get_logger().info(f"Checkpoint saved at step {self._total_steps}")

    # ── Diagnostics publisher (20 Hz) ─────────────────────────────────────

    def _publish_diagnostics(self) -> None:
        """Publish RLDiagnostics message."""
        w = self._reward_w
        e = self._e
        tau = self._tau_prev
        delta_tau = tau - np.zeros(ACTION_DIM)

        msg = RLDiagnostics()
        msg.header.stamp = self.get_clock().now().to_msg()
        msg.reward = -(w[0]*float(np.dot(e,e)) + w[1]*float(np.dot(tau,tau))) + w[4]*self._manip
        msg.reward_position_error   = -w[0] * float(np.dot(e, e))
        msg.reward_torque_penalty   = -w[1] * float(np.dot(tau, tau))
        msg.reward_jerk_penalty     = -w[2] * float(np.dot(delta_tau, delta_tau))
        msg.reward_collision        = 0.0
        msg.reward_manipulability   =  w[4] * self._manip
        msg.w1, msg.w2, msg.w3     = w[0], w[1], w[2]
        msg.w4, msg.w5             = w[3], w[4]
        msg.alpha                  = float(self._alpha_w)
        msg.beta                   = float(self._beta_w)
        msg.actor_loss             = self._last_actor_loss
        msg.critic_loss            = self._last_critic_loss
        msg.entropy_temperature    = float(getattr(self._agent, 'alpha', torch.tensor(0)).item()
                                           if isinstance(self._agent, SACAgent) else 0.0)
        msg.mean_q_value           = 0.0
        msg.action_torques         = self._tau_prev.tolist()
        msg.total_steps            = self._total_steps
        msg.episode_number         = self._episode_num
        msg.episode_step           = self._episode_step
        msg.episode_return         = self._episode_return
        msg.policy_entropy         = self._last_entropy
        msg.is_training            = self._mode == "training"
        msg.exploration_active     = self._mode == "training"
        msg.active_algorithm       = self._algorithm
        self._diag_pub.publish(msg)


def main(args: Optional[list] = None) -> None:
    """Entry point for the RL agent node."""
    rclpy.init(args=args)
    node = RLAgentNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        node.get_logger().info("RL agent shutting down.")
    finally:
        node.destroy_node()
        rclpy.shutdown()


if __name__ == "__main__":
    main()
