/**
 * ros.d.ts — Complete ROS 2 message type definitions for EOAMM-SITL
 *
 * Every type here corresponds exactly to a ROS message type.
 * Zero 'any' types as required by the spec.
 */

// ── Standard message headers ───────────────────────────────────────────────

export interface RosTime {
  sec: number;
  nanosec: number;
}

export interface RosHeader {
  stamp: RosTime;
  frame_id: string;
}

// ── sensor_msgs/JointState ─────────────────────────────────────────────────

export interface JointState {
  header: RosHeader;
  name: string[];
  position: number[];  // rad
  velocity: number[];  // rad/s
  effort: number[];    // N·m
}

// ── nav_msgs/Odometry ─────────────────────────────────────────────────────

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Pose {
  position: Vector3;
  orientation: Quaternion;
}

export interface Twist {
  linear: Vector3;
  angular: Vector3;
}

export interface PoseWithCovariance {
  pose: Pose;
  covariance: number[];  // 36 elements
}

export interface TwistWithCovariance {
  twist: Twist;
  covariance: number[];  // 36 elements
}

export interface Odometry {
  header: RosHeader;
  child_frame_id: string;
  pose: PoseWithCovariance;
  twist: TwistWithCovariance;
}

// ── geometry_msgs/PoseStamped ─────────────────────────────────────────────

export interface PoseStamped {
  header: RosHeader;
  pose: Pose;
}

// ── sensor_msgs/LaserScan ─────────────────────────────────────────────────

export interface LaserScan {
  header: RosHeader;
  angle_min: number;
  angle_max: number;
  angle_increment: number;
  time_increment: number;
  scan_time: number;
  range_min: number;
  range_max: number;
  ranges: number[];
  intensities: number[];
}

// ── std_msgs/Float32MultiArray ────────────────────────────────────────────

export interface MultiArrayDimension {
  label: string;
  size: number;
  stride: number;
}

export interface MultiArrayLayout {
  dim: MultiArrayDimension[];
  data_offset: number;
}

export interface Float32MultiArray {
  layout: MultiArrayLayout;
  data: number[];  // float32 values
}

export interface Float64MultiArray {
  layout: MultiArrayLayout;
  data: number[];  // float64 values
}

// ── eoamm_interfaces/JacobianMetrics ─────────────────────────────────────

export interface JacobianMetrics {
  header: RosHeader;
  det_jjt: number;
  manipulability: number;
  jacobian_flat: number[];
  min_singular_value: number;
  singularity_warning: boolean;
  epsilon_singularity: number;
  dls_lambda: number;
}

// ── eoamm_interfaces/EnergyMetrics ───────────────────────────────────────

export interface EnergyMetrics {
  header: RosHeader;
  power_watts: number;
  cumulative_joules: number;
  joint_power_watts: number[];
  joint_torque_nm: number[];
  joint_velocity_rads: number[];
  torque_rms: number;
  jerk_magnitude: number;
  battery_life_seconds: number;
  episode_number: number;
  step_number: number;
}

// ── eoamm_interfaces/RLDiagnostics ───────────────────────────────────────

export interface RLDiagnostics {
  header: RosHeader;
  reward: number;
  reward_position_error: number;
  reward_torque_penalty: number;
  reward_jerk_penalty: number;
  reward_collision: number;
  reward_manipulability: number;
  w1: number;
  w2: number;
  w3: number;
  w4: number;
  w5: number;
  alpha: number;   // RL blending weight
  beta: number;    // PID blending weight
  actor_loss: number;
  critic_loss: number;
  entropy_temperature: number;
  mean_q_value: number;
  action_torques: number[];
  total_steps: number;
  episode_number: number;
  episode_step: number;
  episode_return: number;
  policy_entropy: number;
  is_training: boolean;
  exploration_active: boolean;
  active_algorithm: string;
}

// ── roslib message wrapper ────────────────────────────────────────────────
// roslibjs delivers messages as JSON-deserialized objects

export type RosMessage =
  | JointState
  | Odometry
  | PoseStamped
  | LaserScan
  | Float32MultiArray
  | Float64MultiArray
  | JacobianMetrics
  | EnergyMetrics
  | RLDiagnostics;

// ── Topic subscription callback type ─────────────────────────────────────

export type TopicCallback<T extends RosMessage> = (message: T) => void;

// ── Control mode ──────────────────────────────────────────────────────────

export type ControlMode = 'accuracy' | 'energy' | 'balanced';

// ── Reward weights ────────────────────────────────────────────────────────

export interface RewardWeights {
  w1: number;  // position error weight
  w2: number;  // torque magnitude weight
  w3: number;  // jerk penalty weight
  w4: number;  // collision penalty weight
  w5: number;  // manipulability bonus weight
}

// ── Dashboard view ────────────────────────────────────────────────────────

export type DashboardView = 'engineer' | 'student';

// ── Connection status ─────────────────────────────────────────────────────

export type ConnectionStatus = 'connected' | 'disconnected' | 'reconnecting';
