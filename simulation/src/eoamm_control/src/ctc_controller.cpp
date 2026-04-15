// ctc_controller.cpp — Computed Torque Control (CTC) Node for EOAMM-SITL

#include <algorithm>
#include <array>
#include <cmath>
#include <memory>
#include <string>
#include <vector>

#include <rclcpp/rclcpp.hpp>
#include <sensor_msgs/msg/joint_state.hpp>
#include <std_msgs/msg/float32_multi_array.hpp>
#include <std_msgs/msg/float64_multi_array.hpp>
#include <geometry_msgs/msg/pose_stamped.hpp>
#include <diagnostic_msgs/msg/diagnostic_array.hpp>

#include "eoamm_control/dynamics.hpp"

namespace eoamm_control {

using JointState        = sensor_msgs::msg::JointState;
using Float64MultiArray = std_msgs::msg::Float64MultiArray;
using Float32MultiArray = std_msgs::msg::Float32MultiArray;
using PoseStamped       = geometry_msgs::msg::PoseStamped;
using DiagnosticArray   = diagnostic_msgs::msg::DiagnosticArray;

static constexpr double DEFAULT_CONTROL_RATE_HZ = 100.0;
static constexpr double DEFAULT_TAU_MAX         = 150.0;  // N·m
static constexpr int    N = N_JOINTS;

// ── Trajectory Smoothing Parameters ────────────────────────────────────
// SMOOTH_ALPHA: Per-tick interpolation rate toward q_des_.
//   At 100 Hz, 0.05 means ~20 ticks (~0.2s) for full convergence.
static constexpr double SMOOTH_ALPHA = 0.05;
// MAX_STEP_RAD: Maximum per-joint position error allowed per control loop.
//   Clamps |e_i| ≤ 0.05 rad → prevents torque spikes on large target jumps.
static constexpr double MAX_STEP_RAD = 0.05;
// VEL_DAMPING: Additional velocity damping to prevent runaway oscillation.
static constexpr double VEL_DAMPING = 2.0;

class CTCControllerNode : public rclcpp::Node {
 public:
  CTCControllerNode() : Node("ctc_controller") {
    this->declare_parameter("control_rate_hz", DEFAULT_CONTROL_RATE_HZ);
    this->declare_parameter("tau_max",         DEFAULT_TAU_MAX);
    this->declare_parameter("kp", std::vector<double>{80.0, 80.0, 60.0, 40.0, 40.0, 30.0});
    this->declare_parameter("kd", std::vector<double>{12.0, 12.0, 10.0,  6.0,  6.0,  5.0});

    const double rate_hz = this->get_parameter("control_rate_hz").as_double();
    tau_max_             = this->get_parameter("tau_max").as_double();

    const auto kp_vec = this->get_parameter("kp").as_double_array();
    const auto kd_vec = this->get_parameter("kd").as_double_array();

    if (static_cast<int>(kp_vec.size()) != N || static_cast<int>(kd_vec.size()) != N) {
      RCLCPP_FATAL(this->get_logger(), "Invalid gain dimensions");
      throw std::runtime_error("Invalid gain dimensions");
    }

    for (int i = 0; i < N; ++i) {
      Kp_(i) = kp_vec[static_cast<std::size_t>(i)];
      Kd_(i) = kd_vec[static_cast<std::size_t>(i)];
    }

    RCLCPP_INFO(this->get_logger(), "CTC Controller starting at %.0f Hz", rate_hz);

    joint_state_sub_ = this->create_subscription<JointState>(
      "/joint_states", 10,
      [this](const JointState::SharedPtr msg) { on_joint_state(msg); });

    desired_joint_sub_ = this->create_subscription<JointState>(
      "/target_joint_states", 10,
      [this](const JointState::SharedPtr msg) { on_desired_joint_state(msg); });

    fuzzy_sub_ = this->create_subscription<Float32MultiArray>(
      "/fuzzy_output", 10,
      [this](const Float32MultiArray::SharedPtr msg) { on_fuzzy_output(msg); });

    rl_torque_sub_ = this->create_subscription<Float64MultiArray>(
      "/rl_torque_command", 10,
      [this](const Float64MultiArray::SharedPtr msg) { on_rl_torque(msg); });

    arm_cmd_pub_ = this->create_publisher<Float64MultiArray>("/arm_controller/commands", 10);
    ctc_torque_pub_ = this->create_publisher<Float64MultiArray>("/ctc_torque", 10);

    const auto period = std::chrono::duration<double>(1.0 / rate_hz);
    timer_ = this->create_wall_timer(period, [this]() { control_loop(); });
  }

 private:
  Vec6 q_     = Vec6::Zero();   
  Vec6 qd_    = Vec6::Zero();   
  
  // Hedef açıyı başlangıçta sıfır olarak başlatıyoruz.
  Vec6 q_des_ = Vec6::Zero(); 
  Vec6 qd_des_= Vec6::Zero();   
  Vec6 qdd_des_ = Vec6::Zero(); 

  // TRAJECTORY SMOOTHING: İç hedef değişkeni — her döngüde q_des_'e yaklaşır.
  // Bu sayede ani hedef değişimleri kademeli uygulanır, tork patlaması önlenir.
  Vec6 q_des_smooth_ = Vec6::Zero();

  Vec6 tau_rl_  = Vec6::Zero();  
  Vec6 tau_prev_= Vec6::Zero();  

  double alpha_ = 0.0;   
  double beta_  = 1.0;   

  Vec6 Kp_ = Vec6::Zero();
  Vec6 Kd_ = Vec6::Zero();

  double tau_max_ = DEFAULT_TAU_MAX;

  bool joint_state_received_  = false;
  bool desired_state_received_ = false;
  int  joints_received_count_ = 0;

  rclcpp::Subscription<JointState>::SharedPtr        joint_state_sub_;
  rclcpp::Subscription<JointState>::SharedPtr        desired_joint_sub_;
  rclcpp::Subscription<Float32MultiArray>::SharedPtr fuzzy_sub_;
  rclcpp::Subscription<Float64MultiArray>::SharedPtr rl_torque_sub_;
  rclcpp::Publisher<Float64MultiArray>::SharedPtr    arm_cmd_pub_;
  rclcpp::Publisher<Float64MultiArray>::SharedPtr    ctc_torque_pub_;
  rclcpp::TimerBase::SharedPtr                       timer_;

  void on_joint_state(const JointState::SharedPtr & msg) {
    static const std::array<std::string, 6> arm_joint_names = {
      "joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"
    };

    int matched = 0;
    for (std::size_t i = 0; i < msg->name.size(); ++i) {
      for (int j = 0; j < N; ++j) {
        if (msg->name[i] == arm_joint_names[static_cast<std::size_t>(j)]) {
          if (i < msg->position.size()) q_(j) = msg->position[i];
          if (i < msg->velocity.size()) qd_(j) = msg->velocity[i];
          ++matched;
          break;
        }
      }
    }

    if (matched >= N && !joint_state_received_) {
      RCLCPP_INFO(this->get_logger(), "All arm joints detected. Controller ready.");
      joint_state_received_ = true;
      
      // Kontrolcü uyanır uyanmaz, robotun mevcut açısını "hedef" olarak kabul eder.
      // Bu sayede ilk saniyede üretilen tork 0.0 N·m olur ve fizik motoru çökmez!
      q_des_ = q_;
      q_des_smooth_ = q_;  // Smooth hedef de mevcut açıdan başlar
    }

    if (matched > 0 && joints_received_count_ < 100) {
      ++joints_received_count_;
      if (joints_received_count_ >= 5) joint_state_received_ = true;
    }
  }

  void on_desired_joint_state(const JointState::SharedPtr & msg) {
    if (msg->position.empty()) return;
    static const std::array<std::string, 6> arm_joint_names = {
      "joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"
    };

    for (std::size_t i = 0; i < msg->name.size(); ++i) {
      for (int j = 0; j < N; ++j) {
        if (msg->name[i] == arm_joint_names[static_cast<std::size_t>(j)]) {
          if (i < msg->position.size()) q_des_(j) = msg->position[i];
          if (i < msg->velocity.size()) qd_des_(j) = msg->velocity[i]; else qd_des_(j) = 0.0;
          if (i < msg->effort.size()) qdd_des_(j) = msg->effort[i]; else qdd_des_(j) = 0.0;
          break;
        }
      }
    }
    desired_state_received_ = true;
  }

  void on_fuzzy_output(const Float32MultiArray::SharedPtr & msg) {
    if (msg->data.size() < 2) return;
    alpha_ = static_cast<double>(msg->data[0]);
    beta_  = static_cast<double>(msg->data[1]);
    const double sum = alpha_ + beta_;
    if (sum > 1e-9) { alpha_ /= sum; beta_ /= sum; }
  }

  void on_rl_torque(const Float64MultiArray::SharedPtr & msg) {
    if (msg->data.size() != static_cast<std::size_t>(N)) {
      RCLCPP_WARN(this->get_logger(), "Rejecting RL torque: expected %d joints, got %zu", N, msg->data.size());
      return;
    }
    static constexpr double RL_SAFE_MAX = 50.0;
    for (int i = 0; i < N; ++i) {
      double val = msg->data[static_cast<std::size_t>(i)];
      if (std::isnan(val) || std::isinf(val)) {
        val = 0.0;
      }
      val = std::clamp(val, -RL_SAFE_MAX, RL_SAFE_MAX);
      tau_rl_(i) = val;
    }
  }

  void control_loop() {
    if (!joint_state_received_) return;

    // Compute gravity compensation — always needed to hold position
    const Vec6 G = gravity_vector(q_);

    // If we haven't received a desired state yet, just hold position
    // with pure gravity compensation + velocity damping (no PD)
    if (!desired_state_received_) {
      Vec6 tau_hold = G;
      // Add velocity damping to prevent any drift
      for (int i = 0; i < N; ++i) {
        tau_hold(i) -= VEL_DAMPING * qd_(i);
      }
      for (int i = 0; i < N; ++i) {
        double val = tau_hold(i);
        if (val != val) val = 0.0;
        if (val > tau_max_)  val = tau_max_;
        if (val < -tau_max_) val = -tau_max_;
        tau_hold(i) = val;
      }
      publish_torques(ctc_torque_pub_, tau_hold);
      publish_torques(arm_cmd_pub_, tau_hold);
      return;
    }

    // ── TRAJECTORY SMOOTHING ──────────────────────────────────────────
    q_des_smooth_ = q_des_smooth_ + SMOOTH_ALPHA * (q_des_ - q_des_smooth_);

    // ── ERROR CLAMPING ────────────────────────────────────────────────
    Vec6 e  = q_des_smooth_ - q_;
    for (int i = 0; i < N; ++i) {
      if (e(i) > MAX_STEP_RAD)   e(i) = MAX_STEP_RAD;
      if (e(i) < -MAX_STEP_RAD)  e(i) = -MAX_STEP_RAD;
    }
    const Vec6 ed = qd_des_ - qd_;

    const Mat6 M = inertia_matrix(q_);
    const Mat6 C = coriolis_matrix(q_, qd_);

    // CTC law: τ = M(q) * v + C(q,q̇) * q̇ + G(q)
    // v = q̈_des + Kd * ė + Kp * e
    const Vec6 v = qdd_des_ + Kd_.cwiseProduct(ed) + Kp_.cwiseProduct(e);
    Vec6 tau_ctc = M * v + C * qd_ + G;

    // Additional velocity damping to prevent oscillation
    for (int i = 0; i < N; ++i) {
      tau_ctc(i) -= VEL_DAMPING * qd_(i);
    }

    for (int i = 0; i < N; ++i) {
      double val = tau_ctc(i);
      if (std::isnan(val) || std::isinf(val)) val = 0.0;
      val = std::clamp(val, -tau_max_, tau_max_);
      tau_ctc(i) = val;
    }

    publish_torques(ctc_torque_pub_, tau_ctc);

    Vec6 tau_final = beta_ * tau_ctc + alpha_ * tau_rl_;

    const double hard_limit = 0.95 * tau_max_;
    for (int i = 0; i < N; ++i) {
      double val = tau_final(i);
      if (std::isnan(val) || std::isinf(val)) val = 0.0;
      val = std::clamp(val, -hard_limit, hard_limit);
      tau_final(i) = val;
    }

    publish_torques(arm_cmd_pub_, tau_final);
    tau_prev_ = tau_final;
  }

  void publish_torques(const rclcpp::Publisher<Float64MultiArray>::SharedPtr & pub, const Vec6 & tau) {
    Float64MultiArray msg;
    msg.data.resize(N);
    for (int i = 0; i < N; ++i) {
      double val = tau(i);
      
      // KRİPTONİT ZIRHI: Derleyicinin "Fast-Math" optimizasyonu bunu SİLEMEZ!
      // Eğer sayı NaN ise, büyüklük/küçüklük karşılaştırmaları daima FALSE döner.
      // !(false) = true olur ve sayı 0.0'a çekilir.
      if (!(val > -100000.0 && val < 100000.0)) {
        val = 0.0;
      }
      
      msg.data[static_cast<std::size_t>(i)] = val;
    }
    pub->publish(msg);
  }
};
}  

int main(int argc, char * argv[]) {
  rclcpp::init(argc, argv);
  try {
    rclcpp::spin(std::make_shared<eoamm_control::CTCControllerNode>());
  } catch (const std::exception & ex) {
    RCLCPP_FATAL(rclcpp::get_logger("ctc_controller"), "Fatal exception: %s", ex.what());
    return 1;
  }
  rclcpp::shutdown();
  return 0;
}