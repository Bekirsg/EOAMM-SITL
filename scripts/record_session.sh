#!/usr/bin/env bash
# =============================================================================
# record_session.sh — EOAMM-SITL Session Recorder
#
# Records a full session using rosbag2 inside the simulation container.
# All ROS topics are recorded at native rate with metadata.
#
# Usage:
#   ./scripts/record_session.sh [session_name] [duration_seconds]
#
# Output:
#   ./data/sessions/<session_name>_<timestamp>/  (rosbag2 directory)
# =============================================================================

set -euo pipefail

SESSION_NAME="${1:-eoamm_session}"
DURATION="${2:-300}"     # default 5 minutes
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
SESSION_DIR="./data/sessions/${SESSION_NAME}_${TIMESTAMP}"

mkdir -p "${SESSION_DIR}"

echo "🔴 Recording session '${SESSION_NAME}' for ${DURATION}s..."
echo "   Output: ${SESSION_DIR}"
echo ""

# Topics to record
TOPICS=(
  "/joint_states"
  "/tracking_error"
  "/jacobian_metrics"
  "/energy_metrics"
  "/rl_diagnostics"
  "/fuzzy_output"
  "/arm_controller/command"
  "/rl_torque_command"
  "/blended_torque_raw"
  "/safety_diagnostics"
  "/odom"
  "/scan"
  "/rosout"
)

TOPICS_STR="${TOPICS[*]}"

docker exec eoamm_simulation bash -c "
  source /opt/ros/humble/setup.bash &&
  source /workspace/install/setup.bash &&
  ros2 bag record \
    --output /workspace/data/sessions/${SESSION_NAME}_${TIMESTAMP} \
    --max-bag-duration ${DURATION} \
    ${TOPICS_STR}
" &

RECORD_PID=$!
echo "📡 Recording PID: ${RECORD_PID}"
echo "   Press Ctrl+C to stop early."

# Wait for duration or interrupt
sleep "${DURATION}" && kill "${RECORD_PID}" 2>/dev/null || true

echo ""
echo "✅ Session saved to ${SESSION_DIR}"
echo "   Play back with:"
echo "   docker exec eoamm_simulation ros2 bag play ${SESSION_DIR}"
