#!/usr/bin/env python3
import os
from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, ExecuteProcess, TimerAction
from launch.conditions import IfCondition, UnlessCondition
from launch.substitutions import Command, FindExecutable, LaunchConfiguration
from launch_ros.actions import Node

def generate_launch_description() -> LaunchDescription:
    pkg_description = get_package_share_directory("eoamm_description")
    pkg_gazebo      = get_package_share_directory("eoamm_gazebo")

    arg_world = DeclareLaunchArgument("world", default_value=os.path.join(pkg_gazebo, "worlds", "warehouse.sdf"))
    arg_use_sim_time = DeclareLaunchArgument("use_sim_time", default_value="true")
    arg_gui = DeclareLaunchArgument("gui", default_value="false")

    use_sim_time = LaunchConfiguration("use_sim_time")
    world        = LaunchConfiguration("world")
    gui          = LaunchConfiguration("gui")

    xacro_file = os.path.join(pkg_description, "urdf", "eoamm_complete.urdf.xacro")
    robot_description_content = Command([FindExecutable(name="xacro"), " ", xacro_file])
    robot_description = {"robot_description": robot_description_content}

    gazebo = ExecuteProcess(
        cmd=["gazebo", "--verbose", world, "-s", "libgazebo_ros_init.so", "-s", "libgazebo_ros_factory.so"],
        output="screen", condition=IfCondition(gui)
    )
    gazebo_headless = ExecuteProcess(
        cmd=["gzserver", "--verbose", world, "-s", "libgazebo_ros_init.so", "-s", "libgazebo_ros_factory.so"],
        output="screen", condition=UnlessCondition(gui)
    )

    robot_state_publisher_node = Node(
        package="robot_state_publisher", executable="robot_state_publisher",
        output="screen", parameters=[robot_description, {"use_sim_time": use_sim_time}],
    )

    spawn_robot = Node(
        package="gazebo_ros", executable="spawn_entity.py",
        arguments=["-topic", "robot_description", "-entity", "eoamm", "-x", "0.0", "-y", "0.0", "-z", "0.2", "-unpause"],
        output="screen",
    )
    delayed_spawn = TimerAction(period=5.0, actions=[spawn_robot])

    return LaunchDescription([
        arg_world, arg_use_sim_time, arg_gui,
        gazebo, gazebo_headless, robot_state_publisher_node,
        delayed_spawn
    ])