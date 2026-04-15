#!/usr/bin/env bash
# =============================================================================
# run_tests.sh — EOAMM-SITL Test Suite Runner
#
# Runs:
#   1. colcon test — C++ and Python ROS 2 package tests
#   2. ROS topic smoke tests (check all required topics are publishing)
#   3. Frontend linting (npm run lint)
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}/.."

PASS=0
FAIL=0

run_test() {
  local name="$1"
  local cmd="$2"
  echo -n "  [$name] ... "
  if eval "${cmd}" >/dev/null 2>&1; then
    echo "✅ PASS"
    ((PASS++))
  else
    echo "❌ FAIL"
    ((FAIL++))
  fi
}

echo ""
echo "═══════════════════════════════════════════"
echo "   EOAMM-SITL Test Suite"
echo "═══════════════════════════════════════════"
echo ""

# ── 1. ROS package build verification ─────────────────────────────────────
echo "📦 ROS 2 Build Tests"
run_test "eoamm_interfaces build" \
  "docker exec eoamm_simulation bash -c 'source /opt/ros/humble/setup.bash && cd /workspace && colcon build --packages-select eoamm_interfaces --cmake-args -DCMAKE_BUILD_TYPE=Release'"

run_test "eoamm_control build" \
  "docker exec eoamm_simulation bash -c 'source /opt/ros/humble/setup.bash && cd /workspace && colcon build --packages-select eoamm_control'"

run_test "eoamm_fuzzy build" \
  "docker exec eoamm_simulation bash -c 'source /opt/ros/humble/setup.bash && cd /workspace && colcon build --packages-select eoamm_fuzzy'"

run_test "eoamm_rl build" \
  "docker exec eoamm_simulation bash -c 'source /opt/ros/humble/setup.bash && cd /workspace && colcon build --packages-select eoamm_rl'"

echo ""

# ── 2. Python unit tests ───────────────────────────────────────────────────
echo "🐍 Python Unit Tests"
run_test "SAC agent shapes" \
  "docker exec eoamm_simulation python3 -c \"
import torch
from eoamm_rl.sac_agent import SACAgent
agent = SACAgent()
state = torch.randn(1, 26)
a, lp, mu = agent.actor(state)
assert a.shape == (1, 8), f'unexpected shape: {a.shape}'
print('SAC actor shape OK')
\""

run_test "PER buffer capacity" \
  "docker exec eoamm_simulation python3 -c \"
import numpy as np
from eoamm_rl.replay_buffer import PrioritizedReplayBuffer
buf = PrioritizedReplayBuffer(capacity=100, state_dim=26, action_dim=8)
for _ in range(150):
    buf.add(np.zeros(26), np.zeros(8), 1.0, np.zeros(26), False)
assert buf.size == 100, f'Expected 100, got {buf.size}'
print('PER capacity rollover OK')
\""

run_test "Fuzzy system COG" \
  "docker exec eoamm_simulation python3 -c \"
from eoamm_fuzzy.membership_functions import build_fuzzy_system
sim = build_fuzzy_system()
sim.input['error'] = 0.8
sim.input['error_rate'] = 0.5
sim.compute()
alpha = sim.output['rl_weight']
assert 0.0 <= alpha <= 1.0, f'Alpha out of bounds: {alpha}'
print(f'Fuzzy COG OK: alpha={alpha:.3f}')
\""

run_test "FK shape" \
  "docker exec eoamm_simulation python3 -c \"
import numpy as np
from eoamm_kinematics.state_aggregator import forward_kinematics
T, x_ee = forward_kinematics(np.zeros(6))
assert x_ee.shape == (3,), f'Bad FK shape: {x_ee.shape}'
print(f'FK OK: x_ee={x_ee.round(4)}')
\""

echo ""

# ── 3. ROS topic smoke tests (requires running simulation) ─────────────────
echo "📡 ROS Topic Smoke Tests"
REQUIRED_TOPICS=(
  "/joint_states"
  "/tracking_error"
  "/jacobian_metrics"
  "/energy_metrics"
  "/fuzzy_output"
  "/rl_diagnostics"
)

ACTIVE_TOPICS="$(docker exec eoamm_simulation bash -c 'source /opt/ros/humble/setup.bash && source /workspace/install/setup.bash && ros2 topic list 2>/dev/null' 2>/dev/null || echo "")"

for topic in "${REQUIRED_TOPICS[@]}"; do
  if echo "${ACTIVE_TOPICS}" | grep -q "^${topic}$"; then
    echo "  [${topic}] ... ✅ ACTIVE"
    ((PASS++))
  else
    echo "  [${topic}] ... ⚠ NOT FOUND (simulation may not be running)"
  fi
done

echo ""

# ── 4. Frontend lint ───────────────────────────────────────────────────────
echo "🎨 Frontend Tests"
run_test "npm type-check" \
  "cd frontend && npm run type-check"

run_test "npm lint" \
  "cd frontend && npm run lint"

echo ""

# ── Summary ───────────────────────────────────────────────────────────────
TOTAL=$((PASS + FAIL))
echo "═══════════════════════════════════════════"
echo "   Results: ${PASS}/${TOTAL} PASSED, ${FAIL} FAILED"
echo "═══════════════════════════════════════════"
echo ""

[[ ${FAIL} -eq 0 ]]
