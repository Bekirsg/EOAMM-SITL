#!/usr/bin/env bash
# =============================================================================
# start_all.sh — EOAMM-SITL Full Platform Launcher
#
# Usage:
#   ./scripts/start_all.sh [OPTIONS]
#
# Options:
#   --mode training|inference     RL agent mode (default: inference)
#   --algorithm SAC|DDPG          RL algorithm (default: SAC)
#   --no-gpu                      Disable NVIDIA GPU passthrough
#   --no-dashboard                Skip launching the React dashboard
#   --rebuild                     Force Docker image rebuild
#
# Environment Variables:
#   ANTHROPIC_API_KEY             Required for Claude AI features
#   DISPLAY                       X11 display (default: :0)
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

# ── Defaults ──────────────────────────────────────────────────────────────
RL_MODE="${RL_MODE:-inference}"
RL_ALGORITHM="${RL_ALGORITHM:-SAC}"
USE_GPU=true
START_DASHBOARD=true
REBUILD=false

# ── Parse arguments ───────────────────────────────────────────────────────
while [[ $# -gt 0 ]]; do
  case $1 in
    --mode)          RL_MODE="$2";         shift 2 ;;
    --algorithm)     RL_ALGORITHM="$2";    shift 2 ;;
    --no-gpu)        USE_GPU=false;        shift 1 ;;
    --no-dashboard)  START_DASHBOARD=false; shift 1 ;;
    --rebuild)       REBUILD=true;         shift 1 ;;
    -h|--help)
      head -20 "$0" | tail -16
      exit 0 ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 1 ;;
  esac
done

# ── Validate ──────────────────────────────────────────────────────────────
if [[ -z "${ANTHROPIC_API_KEY:-}" ]]; then
  echo "⚠  WARNING: ANTHROPIC_API_KEY is not set. Claude AI features will be unavailable."
  echo "   Set it with: export ANTHROPIC_API_KEY=your-key-here"
fi

echo ""
echo "╔══════════════════════════════════════════════════════╗"
echo "║  EOAMM-SITL — Starting Platform                     ║"
echo "╠══════════════════════════════════════════════════════╣"
echo "║  RL Mode:    ${RL_MODE}                                      "
echo "║  Algorithm:  ${RL_ALGORITHM}                                     "
echo "║  GPU:        ${USE_GPU}                                     "
echo "║  Dashboard:  ${START_DASHBOARD}                                 "
echo "╚══════════════════════════════════════════════════════╝"
echo ""

cd "${ROOT_DIR}"

# ── Models directory ──────────────────────────────────────────────────────
mkdir -p "${ROOT_DIR}/models"

# ── X11 forwarding (Linux) ────────────────────────────────────────────────
if command -v xhost &>/dev/null; then
  xhost +local:docker 2>/dev/null || true
fi

# ── Build compose command ──────────────────────────────────────────────────
COMPOSE_CMD="docker compose"
COMPOSE_ARGS=(
  -f docker-compose.yml
)

if [[ "${REBUILD}" == "true" ]]; then
  COMPOSE_ARGS+=(--build)
fi

# ── Export env vars for docker compose ────────────────────────────────────
export RL_MODE
export RL_ALGORITHM
export DISPLAY="${DISPLAY:-:0}"

if [[ "${USE_GPU}" == "false" ]]; then
  # Override GPU section with empty device list
  export CUDA=""
fi

# ── Services to start ─────────────────────────────────────────────────────
SERVICES=(simulation fuzzy_supervisor kinematics rl_agent)
if [[ "${START_DASHBOARD}" == "true" ]]; then
  SERVICES+=(dashboard)
fi

echo "🚀 Starting services: ${SERVICES[*]}"
echo ""

${COMPOSE_CMD} "${COMPOSE_ARGS[@]}" up -d "${SERVICES[@]}"

echo ""
echo "✅ All services started. Access points:"
echo "   • Gazebo    : Check simulation container X11 window"
echo "   • rosbridge : ws://localhost:9090"
echo "   • Dashboard : http://localhost:3000"
echo "   • Foxglove  : ws://localhost:8765"
echo ""
echo "📋 To view logs:"
echo "   docker compose logs -f simulation"
echo "   docker compose logs -f rl_agent"
echo ""
echo "🛑 To stop all:"
echo "   ./scripts/stop_all.sh"
