// pid_controller.cpp — PID Controller node for EOAMM-SITL
//
// Standalone PID for comparison and fallback.
// Features: anti-windup, derivative filtering, per-joint gains.
// Publishes torques on /pid_torque at 100 Hz.

#include <algorithm>
#include <cmath>
#include <memory>
#include <vector>

#include <rclcpp/rclcpp.hpp>
#include <sensor_msgs/msg/joint_state.hpp>
#include <std_msgs/msg/float64_multi_array.hpp>

namespace eoamm_control {

using JointState        = sensor_msgs::msg::JointState;
using Float64MultiArray = std_msgs::msg::Float64MultiArray;

static constexpr int    N     = 6;
static constexpr double HZ    = 100.0;
static constexpr double DT    = 1.0 / HZ;

/**
 * @brief Per-joint PID state with anti-windup and derivative filter.
 */
struct PIDState {
  double integral    = 0.0;
  double prev_error  = 0.0;
  double d_filtered  = 0.0;  // filtered derivative
};

/**
 * @brief PID Controller node — standalone, publishes on /pid_torque.
 */
class PIDControllerNode : public rclcpp::Node {
 public:
  PIDControllerNode() : Node("pid_controller") {
    this->declare_parameter("kp", std::vector<double>{200.0,200.0,150.0,100.0,100.0,80.0});
    this->declare_parameter("ki", std::vector<double>{1.0,1.0,0.8,0.5,0.5,0.4});
    this->declare_parameter("kd", std::vector<double>{30.0,30.0,20.0,15.0,15.0,12.0});
    this->declare_parameter("tau_max",      150.0);
    this->declare_parameter("integral_max", 50.0);
    this->declare_parameter("d_filter_alpha", 0.1);  // 1st-order LP for derivative

    tau_max_      = this->get_parameter("tau_max").as_double();
    int_max_      = this->get_parameter("integral_max").as_double();
    d_alpha_      = this->get_parameter("d_filter_alpha").as_double();

    auto kp_v = this->get_parameter("kp").as_double_array();
    auto ki_v = this->get_parameter("ki").as_double_array();
    auto kd_v = this->get_parameter("kd").as_double_array();

    for (int i = 0; i < N; ++i) {
      const std::size_t si = static_cast<std::size_t>(i);
      Kp_[si] = kp_v[si];
      Ki_[si] = ki_v[si];
      Kd_[si] = kd_v[si];
    }

    joint_sub_ = this->create_subscription<JointState>(
      "/joint_states", 10,
      [this](const JointState::SharedPtr m) { on_joint_state(m); });

    desired_sub_ = this->create_subscription<JointState>(
      "/target_joint_states", 10,
      [this](const JointState::SharedPtr m) { on_desired(m); });

    pid_pub_ = this->create_publisher<Float64MultiArray>("/pid_torque", 10);

    const auto period = std::chrono::duration<double>(DT);
    timer_ = this->create_wall_timer(period, [this]() { control_loop(); });

    RCLCPP_INFO(this->get_logger(), "PID Controller initialized at %.0f Hz", HZ);
  }

 private:
  std::array<double, N> Kp_{}, Ki_{}, Kd_{};
  std::array<PIDState, N> pid_state_{};
  std::array<double, N> q_{}, qd_{}, q_des_{};

  double tau_max_  = 150.0;
  double int_max_  = 50.0;
  double d_alpha_  = 0.1;

  bool received_state_   = false;
  bool received_desired_ = false;

  rclcpp::Subscription<JointState>::SharedPtr        joint_sub_;
  rclcpp::Subscription<JointState>::SharedPtr        desired_sub_;
  rclcpp::Publisher<Float64MultiArray>::SharedPtr    pid_pub_;
  rclcpp::TimerBase::SharedPtr                       timer_;

  void on_joint_state(const JointState::SharedPtr & msg) {
    if (static_cast<int>(msg->position.size()) < N) return;
    for (int i = 0; i < N; ++i) {
      const std::size_t si = static_cast<std::size_t>(i);
      q_[si]  = msg->position[si];
      qd_[si] = msg->velocity.size() >= static_cast<std::size_t>(N) ? msg->velocity[si] : 0.0;
    }
    received_state_ = true;
  }

  void on_desired(const JointState::SharedPtr & msg) {
    if (static_cast<int>(msg->position.size()) < N) return;
    for (int i = 0; i < N; ++i) {
      q_des_[static_cast<std::size_t>(i)] = msg->position[static_cast<std::size_t>(i)];
    }
    received_desired_ = true;
  }

  void control_loop() {
    if (!received_state_ || !received_desired_) return;

    Float64MultiArray msg;
    msg.data.resize(N);

    for (int i = 0; i < N; ++i) {
      const std::size_t si = static_cast<std::size_t>(i);
      const double e = q_des_[si] - q_[si];

      // Integral with anti-windup (clamp)
      pid_state_[si].integral += e * DT;
      double integ = pid_state_[si].integral;
      if (integ > int_max_)  integ = int_max_;
      if (integ < -int_max_) integ = -int_max_;
      pid_state_[si].integral = integ;

      // Derivative with 1st-order low-pass filter
      const double d_raw = (e - pid_state_[si].prev_error) / DT;
      pid_state_[si].d_filtered = d_alpha_ * d_raw + (1.0 - d_alpha_) * pid_state_[si].d_filtered;
      pid_state_[si].prev_error = e;

      double tau = Kp_[si] * e
                 + Ki_[si] * pid_state_[si].integral
                 + Kd_[si] * pid_state_[si].d_filtered;

      if (tau > tau_max_)  tau = tau_max_;
      if (tau < -tau_max_) tau = -tau_max_;
      msg.data[si] = tau;
    }

    pid_pub_->publish(msg);
  }
};

}  // namespace eoamm_control

int main(int argc, char * argv[]) {
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<eoamm_control::PIDControllerNode>());
  rclcpp::shutdown();
  return 0;
}
