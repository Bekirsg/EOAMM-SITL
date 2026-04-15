#!/usr/bin/env python3
"""setup.py for eoamm_rl ROS 2 Python package."""

from setuptools import find_packages, setup

package_name = "eoamm_rl"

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
        "torch>=2.1",
        "numpy>=1.21",
        "gymnasium>=0.29",
    ],
    zip_safe=True,
    maintainer="EOAMM Team",
    maintainer_email="eoamm@robotics.dev",
    description="SAC/DDPG RL Agent for EOAMM-SITL",
    license="Apache-2.0",
    tests_require=["pytest"],
    entry_points={
        "console_scripts": [
            "rl_agent_node = eoamm_rl.train:main",
        ],
    },
)
