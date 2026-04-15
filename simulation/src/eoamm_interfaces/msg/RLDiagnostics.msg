# RLDiagnostics.msg — Reinforcement Learning agent diagnostics
# Published by SAC agent node at 20 Hz

std_msgs/Header header

# Scalar reward for current step R_t
float64 reward

# Individual reward terms
float64 reward_position_error   # -w1 * ||e||^2
float64 reward_torque_penalty   # -w2 * ||tau||^2
float64 reward_jerk_penalty     # -w3 * ||delta_tau||^2
float64 reward_collision        # -w4 * collision_flag
float64 reward_manipulability   # +w5 * w(q)

# Reward weights currently active
float64 w1
float64 w2
float64 w3
float64 w4
float64 w5

# Control blending weights from fuzzy supervisor
float64 alpha  # RL dominance weight [0, 1]
float64 beta   # PID dominance weight [0, 1], alpha + beta = 1

# RL agent internal state
float64 actor_loss
float64 critic_loss
float64 entropy_temperature  # SAC temperature alpha_ent
float64 mean_q_value

# Action taken: joint torques [n_joints] (N·m)
float64[] action_torques

# Training progress
int32 total_steps
int32 episode_number
int32 episode_step
float64 episode_return

# Policy entropy H(pi(·|s))
float64 policy_entropy

# Status flags
bool is_training
bool exploration_active
string active_algorithm  # "SAC" or "DDPG"
