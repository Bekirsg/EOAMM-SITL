# EnergyMetrics.msg — Energy consumption monitoring
# Published by energy_monitor node at 10 Hz

std_msgs/Header header

# Instantaneous electrical power draw (Watts)
float64 power_watts

# Cumulative energy this episode (Joules)
float64 cumulative_joules

# Per-joint instantaneous power [n_joints] (Watts)
float64[] joint_power_watts

# Per-joint torque magnitude [n_joints] (N·m)
float64[] joint_torque_nm

# Per-joint velocity magnitude [n_joints] (rad/s)
float64[] joint_velocity_rads

# Torque RMS over last 1-second window
float64 torque_rms

# Jerk magnitude: ||Δτ|| (rate of torque change)
float64 jerk_magnitude

# Projected battery life remaining (seconds), -1 if unknown
float64 battery_life_seconds

# Episode number
int32 episode_number

# Step number within episode
int32 step_number
