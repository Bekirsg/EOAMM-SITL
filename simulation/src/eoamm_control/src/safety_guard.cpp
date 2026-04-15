// safety_guard.cpp — Torque Safety Guard Node for EOAMM-SITL
//
// Intercepts torque commands, applies:
//   1. Hard torque clamp (95% τ_max)
//   2. Rate limiter (jerk limiting)
//   3. NaN/Inf detection and zeroing
//   4. Collision detection zeroing
//
// Publishes to /arm_controller/command (final safe output)
// Runs at 100 Hz via WallTimer.

#include <algorithm>
#include <cmath>
#include <memory>
#include <string>

#include <rclcpp/rclcpp.hpp>
#include <std_msgs/msg/bool.hpp>
#include <std_msgs/msg/float64_multi_array.hpp>

namespace eoamm_control {

using Float64MultiArray = std_msgs::msg::Float64MultiArray;
using Bool              = std_msgs::msg::Bool;

static constexpr int    N_JOINTS     = 6;
static constexpr double DEFAULT_TAU_MAX        = 150.0;   // N·m
static constexpr double DEFAULT_JERK_LIMIT     = 500.0;   // N·m/s
static constexpr double DEFAULT_CONTROL_HZ     = 100.0;

/**
 * @brief Safety guard node — wraps torque commands with hard limits,
 *        jerk clamping, and collision zeroing.
 */
class SafetyGuardNode : public rclcpp::Node {
 public:
  SafetyGuardNode() : Node("safety_guard") {
    this->declare_parameter("tau_max",      DEFAULT_TAU_MAX);
    this->declare_parameter("jerk_limit",   DEFAULT_JERK_LIMIT);
    this->declare_parameter("control_hz",   DEFAULT_CONTROL_HZ);

    tau_max_   = this->get_parameter("tau_max").as_double();
    jerk_limit_ = this->get_parameter("jerk_limit").as_double();
    const double control_hz = this->get_parameter("control_hz").as_double();
    dt_ = 1.0 / control_hz;

    // Input: raw combined torque from blender
    raw_sub_ = this->create_subscription<Float64MultiArray>(
      "/blended_torque_raw", 10,
      [this](const Float64MultiArray::SharedPtr msg) { on_raw_torque(msg); });

    // Collision flag from Gazebo contact sensors
    collision_sub_ = this->create_subscription<Bool>(
      "/collision_detected", 10,
      [this](const Bool::SharedPtr msg) { collision_active_ = msg->data; });

    // Output: safe torque to Gazebo
    safe_pub_ = this->create_publisher<Float64MultiArray>(
      "/arm_controller/command", 10);

    // Diagnostic: clamp events
    diag_pub_ = this->create_publisher<Float64MultiArray>(
      "/safety_diagnostics", 10);

    for (int i = 0; i < N_JOINTS; ++i) {
      tau_prev_[static_cast<std::size_t>(i)] = 0.0;
    }

    RCLCPP_INFO(this->get_logger(),
      "Safety guard: τ_max=%.1f N·m, jerk_limit=%.1f N·m/s",
      tau_max_, jerk_limit_);
  }

 private:
  double tau_max_     = DEFAULT_TAU_MAX;
  double jerk_limit_  = DEFAULT_JERK_LIMIT;
  double dt_          = 1.0 / DEFAULT_CONTROL_HZ;
  bool   collision_active_ = false;

  std::array<double, N_JOINTS> tau_prev_{};

  rclcpp::Subscription<Float64MultiArray>::SharedPtr raw_sub_;
  rclcpp::Subscription<Bool>::SharedPtr              collision_sub_;
  rclcpp::Publisher<Float64MultiArray>::SharedPtr    safe_pub_;
  rclcpp::Publisher<Float64MultiArray>::SharedPtr    diag_pub_;

  void on_raw_torque(const Float64MultiArray::SharedPtr & msg) {
    if (static_cast<int>(msg->data.size()) < N_JOINTS) {
      RCLCPP_WARN_THROTTLE(this->get_logger(), *this->get_clock(), 2000,
        "Expected %d torques, got %zu", N_JOINTS, msg->data.size());
      return;
    }

    Float64MultiArray safe_msg;
    safe_msg.data.resize(N_JOINTS, 0.0);

    // If collision detected: zero all torques immediately (safety halt)
    if (collision_active_) {
      RCLCPP_WARN_THROTTLE(this->get_logger(), *this->get_clock(), 1000,
        "COLLISION DETECTED — zeroing all torques");
      std::fill(safe_msg.data.begin(), safe_msg.data.end(), 0.0);
      safe_pub_->publish(safe_msg);
      std::fill(tau_prev_.begin(), tau_prev_.end(), 0.0);
      return;
    }

    bool any_clamped = false;
    for (int i = 0; i < N_JOINTS; ++i) {
      const std::size_t si = static_cast<std::size_t>(i);
      double tau = msg->data[si];

      // NaN/Inf guard
      if (tau != tau || tau == 1.0/0.0 || tau == -1.0/0.0) {
        RCLCPP_ERROR(this->get_logger(),
          "Joint %d: non-finite torque → zeroed", i);
        tau = 0.0;
      }

      // Jerk rate limiter
      const double delta_tau = tau - tau_prev_[si];
      const double max_delta = jerk_limit_ * dt_;
      double abs_delta = delta_tau;
      if (abs_delta < 0.0) abs_delta = -abs_delta;
      if (abs_delta > max_delta) {
        tau = tau_prev_[si] + (delta_tau > 0.0 ? max_delta : -max_delta);
        any_clamped = true;
      }

      // Hard torque clamp at 95% τ_max (per spec Section 13)
      const double hard_limit = 0.95 * tau_max_;
      if (tau > hard_limit)  tau = hard_limit;
      if (tau < -hard_limit) tau = -hard_limit;

      safe_msg.data[si] = tau;
      tau_prev_[si] = tau;
    }

    if (any_clamped) {
      RCLCPP_DEBUG(this->get_logger(), "Jerk/torque clamp applied");
    }

    safe_pub_->publish(safe_msg);
  }
};

}  // namespace eoamm_control

int main(int argc, char * argv[]) {
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<eoamm_control::SafetyGuardNode>());
  rclcpp::shutdown();
  return 0;
}
