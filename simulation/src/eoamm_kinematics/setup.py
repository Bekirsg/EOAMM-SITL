#!/usr/bin/env python3
"""setup.py for eoamm_kinematics ROS 2 Python package."""

from setuptools import find_packages, setup

package_name = "eoamm_kinematics"

setup(
    name=package_name,
    version="1.0.0",
    packages=find_packages(exclude=["test"]),
    data_files=[
        ("share/ament_index/resource_index/packages", [f"resource/{package_name}"]),
        (f"share/{package_name}", ["package.xml"]),
    ],
    install_requires=[
        "setuptools",
        "numpy>=1.21",
    ],
    zip_safe=True,
    maintainer="EOAMM Team",
    maintainer_email="eoamm@robotics.dev",
    description="State aggregator, Jacobian monitor, and energy monitor for EOAMM-SITL",
    license="Apache-2.0",
    tests_require=["pytest"],
    entry_points={
        "console_scripts": [
            "state_aggregator   = eoamm_kinematics.state_aggregator:main",
            "energy_monitor     = eoamm_kinematics.energy_monitor:main",
            "joint_state_relay  = eoamm_kinematics.joint_state_relay:main",
        ],
    },
)
