#!/usr/bin/env bash
# =============================================================================
# stop_all.sh — EOAMM-SITL Platform Shutdown
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}/.."

echo "🛑 Stopping all EOAMM-SITL services..."
docker compose down --remove-orphans

echo "✅ All services stopped."
