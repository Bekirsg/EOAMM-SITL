#!/usr/bin/env python3
#!/usr/bin/env python3
import logging
import math
from typing import Optional

import numpy as np
import rclpy
from rclpy.node import Node
from sensor_msgs.msg import JointState
from geometry_msgs.msg import PoseStamped
from std_msgs.msg import Float32MultiArray
from eoamm_interfaces.msg import JacobianMetrics

logger = logging.getLogger(__name__)

DH_PARAMS = [
    (0.0,       0.0,       0.089159, 0.0),
    (math.pi/2, 0.0,       0.0,      0.0),
    (0.0,       0.425,     0.0,      0.0),
    (0.0,       0.39225,   0.10915,  0.0),
    (math.pi/2, 0.0,       0.09465,  0.0),
    (-math.pi/2,0.0,       0.0823,   0.0),
]
N_JOINTS = 6

def dh_matrix(alpha: float, a: float, d: float, theta: float) -> np.ndarray:
    ct, st = math.cos(theta), math.sin(theta)
    ca, sa = math.cos(alpha), math.sin(alpha)
    return np.array([
        [ct,       -st,       0.0,    a    ],
        [st*ca,     ct*ca,   -sa,    -d*sa ],
        [st*sa,     ct*sa,    ca,     d*ca ],
        [0.0,       0.0,      0.0,    1.0  ],
    ], dtype=np.float64)

def forward_kinematics(q: np.ndarray) -> tuple[list[np.ndarray], np.ndarray]:
    T = [np.eye(4)]
    for i, (alpha, a, d, theta0) in enumerate(DH_PARAMS):
        Ti = dh_matrix(alpha, a, d, q[i] + theta0)
        T.append(T[-1] @ Ti)
    x_ee = T[-1][:3, 3]
    return T, x_ee

def compute_jacobian(q: np.ndarray) -> np.ndarray:
    T, x_ee = forward_kinematics(q)
    J = np.zeros((6, N_JOINTS), dtype=np.float64)
    for i in range(N_JOINTS):
        z_i = T[i][:3, 2]
        p_i = T[i][:3, 3]
        J[:3, i] = np.cross(z_i, x_ee - p_i)
        J[3:, i] = z_i
    return J

class StateAggregatorNode(Node):
    def __init__(self) -> None:
        super().__init__("state_aggregator")
        self._q = np.zeros(N_JOINTS)
        self._qd = np.zeros(N_JOINTS)
        self._x_target = np.array([0.3, 0.0, 0.4])  # Reachable default within workspace

        # QoS ayarları düzeltildi (10)
        self.create_subscription(JointState, "/joint_states", self._on_joint_state, 10)
        self.create_subscription(PoseStamped, "/target_pose", self._on_target_pose, 10)

        self._tracker_pub = self.create_publisher(PoseStamped, "/tracking_error", 10)
        self._jac_pub     = self.create_publisher(JacobianMetrics, "/jacobian_metrics", 10)
        self._manip_pub   = self.create_publisher(Float32MultiArray, "/manipulability", 10)
        self._target_joint_pub = self.create_publisher(JointState, "/target_joint_states", 10)

        self.create_timer(0.01, self._publish_tracking_error)
        self.create_timer(0.02, self._publish_jacobian_metrics)

        # KODUN DEĞİŞTİĞİNİ KANITLAYACAK OLAN YENİ LOG MESAJI
        self.get_logger().info("State Aggregator & IK Solver started successfully! (GOD MODE)")

    def _on_joint_state(self, msg: JointState) -> None:
        arm_joints = ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"]
        for i, name in enumerate(msg.name):
            if name in arm_joints:
                idx = arm_joints.index(name)
                if i < len(msg.position):
                    self._q[idx] = float(msg.position[i])
                if i < len(msg.velocity):
                    self._qd[idx] = float(msg.velocity[i])

    def _on_target_pose(self, msg: PoseStamped) -> None:
        p = msg.pose.position
        self._x_target = np.array([p.x, p.y, p.z])

        # DLS IK Solver
        q_ik = self._q.copy()
        lam = 0.1  # Higher damping for stability
        step_gain = 0.3  # Conservative step to prevent overshoot
        for iteration in range(200):
            _, x_ee = forward_kinematics(q_ik)
            e = self._x_target - x_ee
            err_norm = np.linalg.norm(e)
            if err_norm < 0.005:
                break
            J = compute_jacobian(q_ik)[:3, :]
            JJt = J @ J.T
            J_dls = J.T @ np.linalg.inv(JJt + (lam**2) * np.eye(3))
            dq = J_dls @ e * step_gain
            # Clamp joint step to prevent large jumps
            dq = np.clip(dq, -0.1, 0.1)
            q_ik += dq

        js = JointState()
        js.header.stamp = self.get_clock().now().to_msg()
        js.name = ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"]
        js.position = q_ik.tolist()
        self._target_joint_pub.publish(js)
        self.get_logger().info(f"Target processed. Error: {np.linalg.norm(e):.3f} in {iteration+1} iters")

    def _publish_tracking_error(self) -> None:
        try:
            _, x_ee = forward_kinematics(self._q)
            e = self._x_target - x_ee
            msg = PoseStamped()
            msg.header.stamp = self.get_clock().now().to_msg()
            msg.header.frame_id = "world"
            msg.pose.position.x = float(e[0])
            msg.pose.position.y = float(e[1])
            msg.pose.position.z = float(e[2])
            self._tracker_pub.publish(msg)
        except Exception:
            pass

    def _publish_jacobian_metrics(self) -> None:
        try:
            J   = compute_jacobian(self._q)
            det = float(np.linalg.det(J @ J.T))
            w   = float(np.sqrt(max(0.0, det)))

            msg = JacobianMetrics()
            msg.header.stamp   = self.get_clock().now().to_msg()
            msg.header.frame_id = "base_link"
            msg.det_jjt        = det
            msg.manipulability = w
            self._jac_pub.publish(msg)

            m_msg = Float32MultiArray()
            m_msg.data = [float(w)]
            self._manip_pub.publish(m_msg)
        except Exception:
            pass

def main(args=None) -> None:
    rclpy.init(args=args)
    node = StateAggregatorNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.shutdown()

if __name__ == "__main__":
    main()