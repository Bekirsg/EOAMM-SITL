#!/usr/bin/env python3
import rclpy
from rclpy.node import Node
from geometry_msgs.msg import PoseStamped
from sensor_msgs.msg import JointState
import numpy as np

# Senin state_aggregator.py dosyasındaki hazır fonksiyonları kullanıyoruz!
from .state_aggregator import forward_kinematics, compute_jacobian, N_JOINTS

class IKSolverNode(Node):
    def __init__(self):
        super().__init__('ik_solver')
        self.q_current = np.zeros(N_JOINTS)
        
        self.create_subscription(JointState, '/joint_states', self.joint_cb, 10)
        self.create_subscription(PoseStamped, '/target_pose', self.pose_cb, 10)
        self.pub_joint = self.create_publisher(JointState, '/target_joint_states', 10)
        
        self.get_logger().info("IK Solver started. Waiting for UI targets...")

    def joint_cb(self, msg: JointState):
        arm_joints = ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"]
        for i, name in enumerate(msg.name):
            if name in arm_joints:
                idx = arm_joints.index(name)
                if i < len(msg.position):
                    self.q_current[idx] = msg.position[i]

    def pose_cb(self, msg: PoseStamped):
        # Arayüzden gelen X,Y,Z hedefini al
        target_p = np.array([msg.pose.position.x, msg.pose.position.y, msg.pose.position.z])
        q = self.q_current.copy()
        
        # Jacobian Inverse Kinematics (Damped Least Squares - DLS)
        lam = 0.05  # DLS Sönümleme katsayısı (Tekillik kalkanı)
        for _ in range(100):
            _, x_ee = forward_kinematics(q_ik)
            e = self._x_target - x_ee
            if np.linalg.norm(e) < 0.01:
                break
                
            J = compute_jacobian(q_ik)[:3, :] # Sadece doğrusal kısım
            
            # Standart Pseudo-Inverse yerine DLS kullanıyoruz
            JJt = J @ J.T
            J_dls = J.T @ np.linalg.inv(JJt + (lam**2) * np.eye(3))
            
            q_ik += J_dls @ e * 0.1
        
        # Hesaplanan yeni açıları C++ Kontrolcüsüne gönder
        out_msg = JointState()
        out_msg.header.stamp = self.get_clock().now().to_msg()
        out_msg.name = ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"]
        out_msg.position = q.tolist()
        self.pub_joint.publish(out_msg)
        self.get_logger().info(f"New target sent to CTC Controller!")

def main(args=None):
    rclpy.init(args=args)
    node = IKSolverNode()
    rclpy.spin(node)
    node.destroy_node()
    rclpy.shutdown()

if __name__ == '__main__':
    main()