#!/usr/bin/env python3
"""
joint_state_relay.py — QoS durability bridge for /joint_states.

Problem
-------
ros2_control's joint_state_broadcaster publishes /joint_states with
RELIABLE + TRANSIENT_LOCAL durability.  All other consumers
(rosbridge_websocket, ctc_controller, state_aggregator) subscribe with
RELIABLE/BEST_EFFORT + VOLATILE, which is QoS-incompatible → they
receive ZERO data from the hardware.

Solution
--------
This node subscribes to /joint_states with TRANSIENT_LOCAL (matching
the broadcaster) and re-publishes the same messages on the same topic
with VOLATILE.  Because a TRANSIENT_LOCAL *subscriber* is incompatible
with a VOLATILE *publisher*, the relay will NOT receive its own
re-published messages → no feedback loop.

Data flow after relay is running:
  joint_state_broadcaster (TL) → relay_sub (TL) → relay_pub (VOL)
                                                  → rosbridge  (VOL) → frontend
                                                  → ctc_controller (VOL)
                                                  → state_aggregator (VOL)
"""

import rclpy
from rclpy.node import Node
from sensor_msgs.msg import JointState
from rclpy.qos import QoSProfile, ReliabilityPolicy, DurabilityPolicy, HistoryPolicy


class JointStateRelay(Node):
    """Re-publishes /joint_states bridging TRANSIENT_LOCAL → VOLATILE."""

    def __init__(self) -> None:
        super().__init__("joint_state_relay")

        # Subscribe with TRANSIENT_LOCAL to match joint_state_broadcaster
        hw_qos = QoSProfile(
            reliability=ReliabilityPolicy.RELIABLE,
            durability=DurabilityPolicy.TRANSIENT_LOCAL,
            history=HistoryPolicy.KEEP_LAST,
            depth=10,
        )

        # Publish with VOLATILE so every VOLATILE subscriber can receive
        pub_qos = QoSProfile(
            reliability=ReliabilityPolicy.RELIABLE,
            durability=DurabilityPolicy.VOLATILE,
            history=HistoryPolicy.KEEP_LAST,
            depth=10,
        )

        # Publisher FIRST (important: advertise before subscribing)
        self._pub = self.create_publisher(JointState, "/joint_states", pub_qos)

        # Subscriber with TRANSIENT_LOCAL — will NOT receive the relay's own
        # VOLATILE publications (durability mismatch prevents self-loop)
        self._sub = self.create_subscription(
            JointState, "/joint_states", self._cb, hw_qos
        )

        self._count = 0
        self.get_logger().info(
            "JointStateRelay active: /joint_states "
            "[TRANSIENT_LOCAL] → /joint_states [VOLATILE]"
        )

    def _cb(self, msg: JointState) -> None:
        self._pub.publish(msg)
        self._count += 1
        if self._count % 500 == 1:
            names = list(msg.name[:4]) if msg.name else []
            pos   = [f"{p:.3f}" for p in list(msg.position[:4])] if msg.position else []
            self.get_logger().info(
                f"Relayed {self._count} frames | "
                f"joints={names} pos={pos}"
            )


def main(args=None) -> None:
    rclpy.init(args=args)
    node = JointStateRelay()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        node.get_logger().info("Joint state relay shutting down.")
    finally:
        node.destroy_node()
        rclpy.shutdown()


if __name__ == "__main__":
    main()
