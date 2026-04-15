#!/usr/bin/env python3
"""
energy_monitor.py — Energy consumption monitor for EOAMM-SITL.

Computes instantaneous power P = Σ |τ_i * q̇_i| and cumulative energy.
Publishes EnergyMetrics at 10 Hz on /energy_metrics.
"""

import logging
from typing import Optional

import numpy as np
import rclpy
from rclpy.node import Node
from rclpy.qos import QoSProfile, ReliabilityPolicy, HistoryPolicy
from sensor_msgs.msg import JointState
from std_msgs.msg import Float64MultiArray
from eoamm_interfaces.msg import EnergyMetrics

logger = logging.getLogger(__name__)

N_JOINTS = 6
PUBLISH_HZ = 10.0
DT = 1.0 / PUBLISH_HZ


class EnergyMonitorNode(Node):
    """
    Monitors energy consumption of the arm.

    Subscribes:
      /joint_states           — positions and velocities
      /arm_controller/command — commanded torques

    Publishes:
      /energy_metrics (10 Hz) — EnergyMetrics custom message
    """

    def __init__(self) -> None:
        super().__init__("energy_monitor")

        self.declare_parameter("publish_rate_hz", PUBLISH_HZ)
        rate = self.get_parameter("publish_rate_hz").value
        self._dt = 1.0 / rate

        self._q:        np.ndarray = np.zeros(N_JOINTS)
        self._qd:       np.ndarray = np.zeros(N_JOINTS)
        self._tau:      np.ndarray = np.zeros(N_JOINTS)
        self._tau_prev: np.ndarray = np.zeros(N_JOINTS)

        self._cumulative_joules: float = 0.0
        self._episode_number:    int   = 0
        self._step_number:       int   = 0
        self._torque_window:     list  = []  # last 100 readings for RMS

        qos = QoSProfile(
            reliability=ReliabilityPolicy.BEST_EFFORT,
            history=HistoryPolicy.KEEP_LAST,
            depth=10,
        )

        self.create_subscription(JointState, "/joint_states", self._on_joint_state, qos)
        self.create_subscription(
            Float64MultiArray, "/arm_controller/commands", self._on_torque_command, qos
        )

        self._pub = self.create_publisher(EnergyMetrics, "/energy_metrics", 10)
        self.create_timer(self._dt, self._publish_energy)

        self.get_logger().info(f"Energy monitor started at {rate:.0f} Hz")

    def _on_joint_state(self, msg: JointState) -> None:
        arm_joints = ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"]
        for i, name in enumerate(msg.name):
            if name in arm_joints:
                idx = arm_joints.index(name)
                if i < len(msg.position):
                    self._q[idx] = float(msg.position[i])
                if i < len(msg.velocity):
                    self._qd[idx] = float(msg.velocity[i])

    def _on_torque_command(self, msg: Float64MultiArray) -> None:
        n = min(N_JOINTS, len(msg.data))
        self._tau[:n] = list(msg.data[:n])

    def _publish_energy(self) -> None:
        """Compute and publish energy metrics."""
        # Instantaneous power: P = Σ |τ_i * q̇_i|
        joint_power = np.abs(self._tau * self._qd)
        total_power = float(np.sum(joint_power))

        # Integrate energy
        delta_e = total_power * self._dt
        self._cumulative_joules += delta_e

        # Jerk: rate of change of torque
        delta_tau = self._tau - self._tau_prev
        jerk_mag  = float(np.linalg.norm(delta_tau))
        self._tau_prev = self._tau.copy()

        # Torque RMS (sliding window of 100 samples = 10 seconds)
        self._torque_window.append(float(np.linalg.norm(self._tau)))
        if len(self._torque_window) > 100:
            self._torque_window.pop(0)
        torque_rms = float(np.sqrt(np.mean(np.array(self._torque_window)**2)))

        self._step_number += 1

        msg = EnergyMetrics()
        msg.header.stamp      = self.get_clock().now().to_msg()
        msg.header.frame_id   = "world"
        msg.power_watts        = total_power
        msg.cumulative_joules  = self._cumulative_joules
        msg.joint_power_watts  = joint_power.tolist()
        msg.joint_torque_nm    = np.abs(self._tau).tolist()
        msg.joint_velocity_rads = np.abs(self._qd).tolist()
        msg.torque_rms         = torque_rms
        msg.jerk_magnitude     = jerk_mag
        msg.battery_life_seconds = -1.0  # unknown
        msg.episode_number     = self._episode_number
        msg.step_number        = self._step_number

        self._pub.publish(msg)


def main(args: Optional[list] = None) -> None:
    """Entry point for the energy monitor node."""
    rclpy.init(args=args)
    node = EnergyMonitorNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        node.get_logger().info("Energy monitor shutting down.")
    finally:
        node.destroy_node()
        rclpy.shutdown()


if __name__ == "__main__":
    main()
