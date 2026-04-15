// dynamics.hpp — Euler-Lagrange manipulator dynamics helpers
// Computes M(q), C(q,q̇), G(q) for the EOAMM 6-DOF arm.
//
// Model: UR5-like arm with DH parameters matching manipulator_6dof.xacro
// Reference: Spong, Hutchinson, Vidyasagar — "Robot Modeling and Control"
//
// All matrices use Eigen3 (column-major). Variable names match the spec:
//   M — inertia matrix
//   C — Coriolis/centrifugal matrix
//   G — gravity torque vector
//   tau — joint torque vector

#pragma once

#include <array>
#include <cmath>
#include <stdexcept>

#include <Eigen/Dense>

namespace eoamm_control {

// ── DH Link Parameters ────────────────────────────────────────────────────
// Each row: {alpha_{i-1}, a_{i-1}, d_i, theta_offset}
// theta_i  = q_i + theta_offset
struct DHParam {
  double alpha;   // twist angle (rad)
  double a;       // link length (m)
  double d;       // link offset (m)
  double theta0;  // joint angle offset (rad)
};

// UR5-like DH table (6 joints)
static constexpr std::array<DHParam, 6> DH_PARAMS = {{
  {0.0,       0.0,     0.089159, 0.0},   // Joint 1
  {M_PI_2,    0.0,     0.0,      0.0},   // Joint 2
  {0.0,       0.425,   0.0,      0.0},   // Joint 3
  {0.0,       0.39225, 0.10915,  0.0},   // Joint 4
  {M_PI_2,    0.0,     0.09465,  0.0},   // Joint 5
  {-M_PI_2,   0.0,     0.0823,   0.0},   // Joint 6
}};

// ── Link masses (kg) ──────────────────────────────────────────────────────
static constexpr std::array<double, 6> LINK_MASSES = {
  3.761, 8.393, 2.275, 1.219, 1.219, 0.1879
};

// ── Link COM offsets along z-axis (m, approximation) ─────────────────────
static constexpr std::array<double, 6> LINK_COM_Z = {
  0.06, 0.213, 0.196, 0.055, 0.047, 0.041
};

// ── Link cylinder radii for inertia computation ───────────────────────────
static constexpr std::array<double, 6> LINK_RADII = {
  0.035, 0.035, 0.030, 0.025, 0.025, 0.020
};

static constexpr double GRAVITY = 9.81;  // m/s^2
constexpr int N_JOINTS = 6;

using Vec6  = Eigen::Matrix<double, 6, 1>;
using Mat6  = Eigen::Matrix<double, 6, 6>;
using Mat4  = Eigen::Matrix<double, 4, 4>;
using Mat36 = Eigen::Matrix<double, 3, 6>;
using Mat66 = Eigen::Matrix<double, 6, 6>;

// ── Homogeneous DH transformation T_{i-1}^{i} ────────────────────────────
/**
 * @brief Compute the homogeneous DH transformation matrix.
 * @param alpha  Twist angle α_{i-1} (rad)
 * @param a      Link length a_{i-1} (m)
 * @param d      Link offset d_i (m)
 * @param theta  Joint variable θ_i (rad)
 * @return 4×4 homogeneous transformation matrix
 */
inline Mat4 dh_transform(double alpha, double a, double d, double theta) {
  const double ct = std::cos(theta);
  const double st = std::sin(theta);
  const double ca = std::cos(alpha);
  const double sa = std::sin(alpha);

  Mat4 T;
  T <<  ct,    -st,     0.0,   a,
        st*ca,  ct*ca, -sa,   -d*sa,
        st*sa,  ct*sa,  ca,    d*ca,
        0.0,    0.0,    0.0,   1.0;
  return T;
}

// ── Forward Kinematics ────────────────────────────────────────────────────
/**
 * @brief Compute full FK: returns array of transforms T_0^i for i=0..6.
 * @param q Joint positions (rad), size 6
 * @return Array of 7 transforms: T[0]=identity, T[i]=T_0^{i}
 */
inline std::array<Mat4, 7> forward_kinematics(const Vec6& q) {
  std::array<Mat4, 7> T;
  T[0] = Mat4::Identity();
  for (int i = 0; i < N_JOINTS; ++i) {
    const auto& dh = DH_PARAMS[static_cast<std::size_t>(i)];
    T[i + 1] = T[i] * dh_transform(dh.alpha, dh.a, dh.d, q(i) + dh.theta0);
  }
  return T;
}

// ── Geometric Jacobian ────────────────────────────────────────────────────
/**
 * @brief Compute the 6×6 geometric Jacobian J(q).
 *
 * Column i of J:
 *   Linear part:    z_{i-1} × (p_n - p_{i-1})   [revolute]
 *   Angular part:   z_{i-1}
 *
 * @param q Joint positions (rad), size 6
 * @return 6×6 Jacobian matrix [linear; angular]
 */
inline Eigen::Matrix<double, 6, 6> jacobian(const Vec6& q) {
  auto T = forward_kinematics(q);

  // End-effector position
  const Eigen::Vector3d p_n = T[N_JOINTS].block<3, 1>(0, 3);

  Eigen::Matrix<double, 6, 6> J = Eigen::Matrix<double, 6, 6>::Zero();

  for (int i = 0; i < N_JOINTS; ++i) {
    const Eigen::Vector3d z_i   = T[i].block<3, 1>(0, 2);
    const Eigen::Vector3d p_i   = T[i].block<3, 1>(0, 3);
    const Eigen::Vector3d delta = p_n - p_i;

    // Linear velocity component: z_{i-1} × (p_n - p_{i-1})
    J.block<3, 1>(0, i) = z_i.cross(delta);
    // Angular velocity component: z_{i-1}
    J.block<3, 1>(3, i) = z_i;
  }
  return J;
}

// ── Manipulability Measure ────────────────────────────────────────────────
/**
 * @brief Compute Yoshikawa's manipulability: w(q) = sqrt(det(J * J^T))
 * @param J Jacobian matrix 6×6
 * @return Manipulability scalar (≥ 0)
 */
inline double manipulability(const Eigen::Matrix<double, 6, 6>& J) {
  const double det = (J * J.transpose()).determinant();
  return std::sqrt(std::max(0.0, det));
}

// ── Link Inertia Tensor (cylinder approximation) ─────────────────────────
/**
 * @brief Compute the 3×3 inertia tensor for a link modeled as a cylinder.
 * @param mass   Link mass (kg)
 * @param radius Link cylinder radius (m)
 * @param length Link length (m)
 * @return 3×3 inertia tensor in the link frame
 */
inline Eigen::Matrix3d link_inertia_tensor(
    double mass, double radius, double length) {
  const double Ixx = mass * (3.0 * radius * radius + length * length) / 12.0;
  const double Izz = 0.5 * mass * radius * radius;
  Eigen::Matrix3d I = Eigen::Matrix3d::Zero();
  I(0, 0) = Ixx;
  I(1, 1) = Ixx;
  I(2, 2) = Izz;
  return I;
}

// ── Inertia Matrix M(q) ───────────────────────────────────────────────────
/**
 * @brief Compute the n×n symmetric positive-definite inertia matrix M(q).
 *
 * Uses the composite rigid body algorithm:
 *   M(q) = Σ_i [J_vi^T * m_i * J_vi + J_ωi^T * R_i * I_ci * R_i^T * J_ωi]
 *
 * @param q Joint positions (rad)
 * @return 6×6 inertia matrix
 */
inline Mat6 inertia_matrix(const Vec6& q) {
  auto T = forward_kinematics(q);
  Mat6 M = Mat6::Zero();

  // DH link lengths for Jacobian computation
  static constexpr std::array<double, 6> LINK_LENGTHS = {
    0.120, 0.425, 0.392, 0.120, 0.100, 0.080
  };

  for (int k = 0; k < N_JOINTS; ++k) {
    // Build Jacobian up to link k's COM
    // p_com_k = T[k] * [0, 0, z_com, 1]
    const Eigen::Vector3d p_k = T[static_cast<std::size_t>(k + 1)].block<3, 1>(0, 3);
    const Eigen::Vector3d p_com_k = T[static_cast<std::size_t>(k)].block<3, 1>(0, 3)
      + T[static_cast<std::size_t>(k)].block<3, 1>(0, 2) * LINK_COM_Z[static_cast<std::size_t>(k)];

    // Build partial Jacobian to COM of link k (only joints 0..k contribute)
    Eigen::Matrix<double, 6, 6> Jk = Eigen::Matrix<double, 6, 6>::Zero();
    for (int i = 0; i <= k; ++i) {
      const Eigen::Vector3d z_i   = T[static_cast<std::size_t>(i)].block<3, 1>(0, 2);
      const Eigen::Vector3d p_i   = T[static_cast<std::size_t>(i)].block<3, 1>(0, 3);
      const Eigen::Vector3d delta = p_com_k - p_i;
      Jk.block<3, 1>(0, i) = z_i.cross(delta);
      Jk.block<3, 1>(3, i) = z_i;
    }

    // Link inertia in world frame
    const double m = LINK_MASSES[static_cast<std::size_t>(k)];
    const double r = LINK_RADII[static_cast<std::size_t>(k)];
    const double l = LINK_LENGTHS[static_cast<std::size_t>(k)];
    const Eigen::Matrix3d I_ci = link_inertia_tensor(m, r, l);
    const Eigen::Matrix3d R_k  = T[static_cast<std::size_t>(k + 1)].block<3, 3>(0, 0);
    const Eigen::Matrix3d I_wi = R_k * I_ci * R_k.transpose();

    // Contribution to M
    const Eigen::Matrix<double, 3, 6>& Jv = Jk.topRows<3>();
    const Eigen::Matrix<double, 3, 6>& Jw = Jk.bottomRows<3>();
    M += m * Jv.transpose() * Jv + Jw.transpose() * I_wi * Jw;
  }

  // Symmetrize to remove numerical asymmetry
  M = 0.5 * (M + M.transpose());
  
  // Add small diagonal regularization to ensure positive-definiteness
  // at singular configurations (prevents ill-conditioned dynamics)
  constexpr double M_REG = 0.01;  // kg·m² — small enough to not affect physics
  for (int i = 0; i < N_JOINTS; ++i) {
    M(i, i) += M_REG;
  }
  
  return M;
}

// ── Coriolis Matrix C(q,q̇) via Christoffel Symbols ────────────────────────
/**
 * @brief Compute the Coriolis/centrifugal matrix C(q, q̇).
 *
 * Uses the Christoffel symbol method (numerical differentiation of M):
 *   Γ_{ijk} = 0.5 * (∂M_{ij}/∂q_k + ∂M_{ik}/∂q_j - ∂M_{jk}/∂q_i)
 *   C_{ij}  = Σ_k Γ_{ijk} * q̇_k
 *
 * @param q  Joint positions (rad)
 * @param qd Joint velocities (rad/s)
 * @return 6×6 Coriolis matrix
 */
inline Mat6 coriolis_matrix(const Vec6& q, const Vec6& qd) {
  constexpr double eps = 1e-5;  // finite difference step

  // Compute ∂M/∂q_k numerically for each joint k
  std::array<Mat6, N_JOINTS> dMdq;
  const Mat6 M0 = inertia_matrix(q);
  for (int k = 0; k < N_JOINTS; ++k) {
    Vec6 q_plus = q;
    q_plus(k) += eps;
    dMdq[static_cast<std::size_t>(k)] = (inertia_matrix(q_plus) - M0) / eps;
  }

  // Christoffel symbols and C matrix
  Mat6 C = Mat6::Zero();
  for (int i = 0; i < N_JOINTS; ++i) {
    for (int j = 0; j < N_JOINTS; ++j) {
      double c_ij = 0.0;
      for (int k = 0; k < N_JOINTS; ++k) {
        // Γ_{ijk} = 0.5*(∂M_{ij}/∂q_k + ∂M_{ik}/∂q_j - ∂M_{jk}/∂q_i)
        const double gamma_ijk =
          0.5 * (dMdq[static_cast<std::size_t>(k)](i, j)
               + dMdq[static_cast<std::size_t>(j)](i, k)
               - dMdq[static_cast<std::size_t>(i)](j, k));
        c_ij += gamma_ijk * qd(k);
      }
      C(i, j) = c_ij;
    }
  }
  return C;
}

// ── Gravity Torque Vector G(q) ────────────────────────────────────────────
/**
 * @brief Compute the gravity torque vector G(q).
 *
 * G_i(q) = Σ_k m_k * g^T * ∂p_com_k/∂q_i
 *
 * Numerically via potential energy differentiation:
 *   V(q) = Σ_k m_k * g * p_z_com_k(q)
 *   G_i  = ∂V/∂q_i
 *
 * @param q Joint positions (rad)
 * @return 6×1 gravity torque vector (N·m)
 */
inline Vec6 gravity_vector(const Vec6& q) {
  auto compute_potential = [](const Vec6& q_in) -> double {
    auto T = forward_kinematics(q_in);
    double V = 0.0;
    for (int k = 0; k < N_JOINTS; ++k) {
      // COM z position (approximate as midpoint of each link in world frame)
      const Eigen::Vector3d p_frame = T[static_cast<std::size_t>(k)].block<3, 1>(0, 3);
      const Eigen::Vector3d z_axis  = T[static_cast<std::size_t>(k)].block<3, 1>(0, 2);
      const double z_com = (p_frame + z_axis * LINK_COM_Z[static_cast<std::size_t>(k)])(2);
      V += LINK_MASSES[static_cast<std::size_t>(k)] * GRAVITY * z_com;
    }
    return V;
  };

  constexpr double eps = 1e-5;
  Vec6 G;
  const double V0 = compute_potential(q);
  for (int i = 0; i < N_JOINTS; ++i) {
    Vec6 q_plus = q;
    q_plus(i) += eps;
    G(i) = (compute_potential(q_plus) - V0) / eps;
  }
  return G;
}

// ── DLS Pseudo-Inverse ────────────────────────────────────────────────────
/**
 * @brief Damped Least Squares pseudo-inverse of the Jacobian.
 *
 * J_dls^+ = J^T * (J*J^T + λ²*I)^{-1}
 *
 * @param J      Jacobian matrix 6×6
 * @param lambda Damping coefficient (larger near singularities)
 * @return 6×6 DLS pseudo-inverse
 */
inline Eigen::Matrix<double, 6, 6> dls_pseudoinverse(
    const Eigen::Matrix<double, 6, 6>& J, double lambda) {
  const Eigen::Matrix<double, 6, 6> JJt = J * J.transpose();
  const Eigen::Matrix<double, 6, 6> reg = JJt + lambda * lambda * Eigen::Matrix<double, 6, 6>::Identity();
  return J.transpose() * reg.inverse();
}

}  // namespace eoamm_control
