# JacobianMetrics.msg — Jacobian monitoring metrics
# Published by jacobian_monitor node at 50 Hz

std_msgs/Header header

# Determinant of J*J^T — used for singularity detection
float64 det_jjt

# Manipulability measure: w(q) = sqrt(det(J*J^T))
float64 manipulability

# Full Jacobian matrix flattened row-major [6 x n_joints]
float64[] jacobian_flat

# Smallest singular value of J
float64 min_singular_value

# Singularity warning flag (det < epsilon_sing)
bool singularity_warning

# Epsilon threshold used for this reading
float64 epsilon_singularity

# Damping coefficient lambda (DLS) — set > 0 near singularities
float64 dls_lambda
