cmake_minimum_required(VERSION 3.8)
project(eoamm_control)

if(CMAKE_COMPILER_IS_GNUCXX OR CMAKE_CXX_COMPILER_ID MATCHES "Clang")
  add_compile_options(-Wall -Wextra -Wpedantic -O2)
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# ── Dependencies ───────────────────────────────────────────────────────────
find_package(ament_cmake           REQUIRED)
find_package(rclcpp                REQUIRED)
find_package(sensor_msgs           REQUIRED)
find_package(std_msgs              REQUIRED)
find_package(geometry_msgs         REQUIRED)
find_package(diagnostic_msgs       REQUIRED)
find_package(eoamm_interfaces      REQUIRED)
find_package(Eigen3                REQUIRED)

# ── Include directories ────────────────────────────────────────────────────
include_directories(
  include
  ${EIGEN3_INCLUDE_DIR}
)

# ── Common dependency list ─────────────────────────────────────────────────
set(COMMON_DEPS
  rclcpp
  sensor_msgs
  std_msgs
  geometry_msgs
  diagnostic_msgs
  eoamm_interfaces
)

# ── CTC Controller executable ─────────────────────────────────────────────
add_executable(ctc_controller src/ctc_controller.cpp)
ament_target_dependencies(ctc_controller ${COMMON_DEPS})
target_include_directories(ctc_controller PUBLIC
  $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>
  $<INSTALL_INTERFACE:include>
  ${EIGEN3_INCLUDE_DIR}
)

# ── PID Controller executable ─────────────────────────────────────────────
add_executable(pid_controller src/pid_controller.cpp)
ament_target_dependencies(pid_controller ${COMMON_DEPS})

# ── Safety Guard executable ───────────────────────────────────────────────
add_executable(safety_guard src/safety_guard.cpp)
ament_target_dependencies(safety_guard rclcpp std_msgs)

# ── Install ───────────────────────────────────────────────────────────────
install(
  TARGETS ctc_controller pid_controller safety_guard
  DESTINATION lib/${PROJECT_NAME}
)

install(
  DIRECTORY include/
  DESTINATION include
)

# ── Tests ─────────────────────────────────────────────────────────────────
if(BUILD_TESTING)
  find_package(ament_lint_auto REQUIRED)
  ament_lint_auto_find_test_dependencies()
endif()

ament_package()
