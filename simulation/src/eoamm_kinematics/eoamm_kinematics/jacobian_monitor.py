#!/usr/bin/env python3
"""
jacobian_monitor.py — Dedicated Jacobian monitoring node for EOAMM-SITL.

Subscribes to /joint_states and publishes /jacobian_metrics at 50 Hz.
Also republishes /diagnostics_torque for Foxglove Studio (Section 5.4).
"""

from typing import Optional
import rclpy
from eoamm_kinematics.state_aggregator import StateAggregatorNode


def main(args: Optional[list] = None) -> None:
    """
    Entry point aliased from state_aggregator.
    The StateAggregatorNode publishes both /tracking_error and /jacobian_metrics.
    """
    rclpy.init(args=args)
    node = StateAggregatorNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        node.get_logger().info("Jacobian monitor shutting down.")
    finally:
        node.destroy_node()
        rclpy.shutdown()


if __name__ == "__main__":
    main()
