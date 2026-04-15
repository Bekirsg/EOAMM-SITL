FROM osrf/ros:humble-desktop-full

LABEL maintainer="EOAMM Team <eoamm@robotics.dev>"
LABEL description="EOAMM-SITL simulation environment — ROS 2 Humble + Gazebo"

# ── System dependencies ───────────────────────────────────────────────────
ARG DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    # ROS / Gazebo
    ros-humble-gazebo-ros-pkgs \
    ros-humble-gazebo-ros2-control \
    ros-humble-ros2-control \
    ros-humble-ros2-controllers \
    ros-humble-joint-state-publisher \
    ros-humble-robot-state-publisher \
    ros-humble-xacro \
    ros-humble-rosbridge-suite \
    ros-humble-foxglove-bridge \
    ros-humble-rmw-fastrtps-cpp \
    # Build tools
    python3-pip \
    python3-colcon-common-extensions \
    python3-rosdep \
    python3-vcstool \
    # Numeric / ML
    libeigen3-dev \
    && rm -rf /var/lib/apt/lists/*

# ── Python ML dependencies ───────────────────────────────────────────────
RUN pip3 install --no-cache-dir \
    torch>=2.1.0 \
    torchvision \
    numpy>=1.21 \
    scikit-fuzzy>=0.4 \
    gymnasium>=0.29 \
    networkx

# ── Workspace setup ───────────────────────────────────────────────────────
WORKDIR /workspace

# Initialize rosdep
RUN rosdep init 2>/dev/null || true && rosdep update

# Copy workspace
COPY . /workspace/

# Ensure scripts are executable
RUN chmod +x /workspace/entrypoint.sh

# Install rosdep dependencies
RUN . /opt/ros/humble/setup.sh && \
    rosdep install --from-paths src --ignore-src -r -y || true

# Build workspace
RUN . /opt/ros/humble/setup.sh && \
    colcon build --symlink-install --cmake-args -DCMAKE_BUILD_TYPE=Release

# Source workspace in every new shell
RUN echo "source /opt/ros/humble/setup.bash" >> /root/.bashrc && \
    echo "source /workspace/install/setup.bash" >> /root/.bashrc

EXPOSE 9090 8765

ENTRYPOINT ["/workspace/entrypoint.sh"]
CMD ["bash"]
