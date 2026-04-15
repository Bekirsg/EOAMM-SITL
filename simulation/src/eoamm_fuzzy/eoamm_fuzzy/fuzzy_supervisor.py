#!/usr/bin/env python3
"""
fuzzy_supervisor.py — Mamdani Fuzzy Logic Supervisor for EOAMM-SITL.

Implements the 9-rule fuzzy supervisor from Section 4.7 / 10.2.
Publishes blending weights [α, β] on /fuzzy_output at 100 Hz.

Inference: Mamdani production rules
Defuzzification: Center of Gravity (COG) — exact as specified

Inputs:
  - e_norm  ∈ [0, 1]  : normalized tracking error
  - ė_norm  ∈ [-1, 1] : normalized error rate

Output:
  - rl_weight α ∈ [0, 1]  (β = 1 - α enforced)
"""

import time
from typing import Optional

import numpy as np
import rclpy
from rclpy.node import Node
from rclpy.qos import QoSProfile, ReliabilityPolicy, HistoryPolicy
import skfuzzy as fuzz
from skfuzzy import control as ctrl
from std_msgs.msg import Float32MultiArray
from geometry_msgs.msg import PoseStamped

from eoamm_fuzzy.membership_functions import build_fuzzy_system


class FuzzySupervisorNode(Node):
    """
    ROS 2 node implementing the Mamdani fuzzy supervisor.

    Subscribes to tracking error metrics and publishes α/β blending weights
    at 100 Hz. Uses scikit-fuzzy's ControlSystemSimulation with COG defuzz.
    """

    def __init__(self) -> None:
        super().__init__("fuzzy_supervisor")

        # ── Parameters ────────────────────────────────────────────────────
        self.declare_parameter("publish_rate_hz", 100.0)
        self.declare_parameter("error_max", 1.0)       # meters — normalization
        self.declare_parameter("error_rate_max", 1.0)  # m/s — normalization

        self._rate_hz: float = self.get_parameter("publish_rate_hz").value
        self._error_max: float = self.get_parameter("error_max").value
        self._error_rate_max: float = self.get_parameter("error_rate_max").value

        # ── Fuzzy system (from membership_functions.py) ───────────────────
        self._supervisor_sim: ctrl.ControlSystemSimulation = build_fuzzy_system()

        # State
        self._e_norm: float  = 0.0
        self._ed_norm: float = 0.0
        self._alpha: float   = 0.0   # RL weight
        self._beta: float    = 1.0   # CTC weight
        self._prev_error: Optional[float] = None
        self._prev_time: Optional[float]  = None

        # QoS profile for real-time topics
        qos = QoSProfile(
            reliability=ReliabilityPolicy.BEST_EFFORT,
            history=HistoryPolicy.KEEP_LAST,
            depth=10,
        )

        # ── Subscriptions ─────────────────────────────────────────────────
        self._tracking_sub = self.create_subscription(
            PoseStamped,
            "/tracking_error",
            self._on_tracking_error,
            qos,
        )

        # ── Publisher ─────────────────────────────────────────────────────
        self._fuzzy_pub = self.create_publisher(
            Float32MultiArray,
            "/fuzzy_output",
            10,
        )

        # ── 100 Hz timer ──────────────────────────────────────────────────
        period_s = 1.0 / self._rate_hz
        self._timer = self.create_timer(period_s, self._publish_weights)

        self.get_logger().info(
            f"Fuzzy Supervisor started at {self._rate_hz:.0f} Hz "
            f"(error_max={self._error_max}, error_rate_max={self._error_rate_max})"
        )

    def _on_tracking_error(self, msg: PoseStamped) -> None:
        """Callback: update normalized error and error rate."""
        # Use position magnitude as scalar error
        x = msg.pose.position.x
        y = msg.pose.position.y
        z = msg.pose.position.z
        error_norm_raw = float(np.sqrt(x**2 + y**2 + z**2))

        # Normalize to [0, 1]
        self._e_norm = min(error_norm_raw / max(self._error_max, 1e-9), 1.0)

        # Compute error rate via finite difference
        now = time.monotonic()
        if self._prev_error is not None and self._prev_time is not None:
            dt = now - self._prev_time
            if dt > 1e-6:
                raw_rate = (error_norm_raw - self._prev_error) / dt
                self._ed_norm = float(
                    np.clip(raw_rate / max(self._error_rate_max, 1e-9), -1.0, 1.0)
                )

        self._prev_error = error_norm_raw
        self._prev_time  = now

    def _compute_fuzzy(self) -> tuple[float, float]:
        """
        Run Mamdani fuzzy inference and return (alpha, beta).

        Uses COG defuzzification via skfuzzy's ControlSystemSimulation.
        Enforces α + β = 1.
        """
        try:
            # Clip inputs to universe bounds
            e_in  = float(np.clip(self._e_norm,  0.0, 1.0))
            ed_in = float(np.clip(self._ed_norm, -1.0, 1.0))

            self._supervisor_sim.input["error"]      = e_in
            self._supervisor_sim.input["error_rate"] = ed_in
            self._supervisor_sim.compute()

            alpha = float(np.clip(self._supervisor_sim.output["rl_weight"], 0.0, 1.0))
            beta  = 1.0 - alpha
            return alpha, beta

        except Exception as exc:  # noqa: BLE001
            self.get_logger().warn(
                f"Fuzzy inference failed: {exc!r}. Using previous weights.",
                throttle_duration_sec=2.0,
            )
            return self._alpha, self._beta

    def _publish_weights(self) -> None:
        """Timer callback: compute and publish [α, β] at 100 Hz."""
        self._alpha, self._beta = self._compute_fuzzy()

        msg = Float32MultiArray()
        msg.data = [float(self._alpha), float(self._beta)]
        self._fuzzy_pub.publish(msg)


def main(args: Optional[list] = None) -> None:
    """Entry point for the fuzzy supervisor node."""
    rclpy.init(args=args)
    node = FuzzySupervisorNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        node.get_logger().info("Fuzzy supervisor shutting down.")
    finally:
        node.destroy_node()
        rclpy.shutdown()


if __name__ == "__main__":
    main()
