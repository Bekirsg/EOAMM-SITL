#!/bin/bash
set -e

echo "[ENTRYPOINT] Starting EOAMM-SITL entrypoint script..."

# Check if we are the simulation node. If so, we are the ones who build the workspace.
if [ "$NODE_TYPE" = "simulation" ]; then
    echo "[ENTRYPOINT] Detected simulation node. Proceeding to build workspace..."
    # Execute the command passed from docker-compose.yml
    exec "$@"
fi

# For all other nodes (control, kinematics, rl, fuzzy), wait for the build to finish.
echo "[ENTRYPOINT] Detected worker node ($NODE_TYPE). Waiting for simulation to complete 'colcon build'..."

# We wait for the explicit ready signal from the simulation build step
READY_FILE="/tmp_sync/ready_v2"
MAX_RETRIES=1500 # Increased to 1500 seconds to give Windows Docker volumes plenty of time
RETRY_COUNT=0

while [ ! -f "$READY_FILE" ]; do
    echo "[ENTRYPOINT] Waiting for explicit simulation build signal... (Attempt $((RETRY_COUNT+1))/$MAX_RETRIES)"
    sleep 1
    RETRY_COUNT=$((RETRY_COUNT+1))
    
    if [ $RETRY_COUNT -ge $MAX_RETRIES ]; then
        echo "[ERROR] Timed out waiting for $READY_FILE"
        exit 1
    fi
done

echo "[ENTRYPOINT] Found setup file! Sourcing workspace and executing node..."
source /opt/ros/humble/setup.bash
source /workspace/install/setup.bash

# Execute the specific python/cpp node command
exec "$@"