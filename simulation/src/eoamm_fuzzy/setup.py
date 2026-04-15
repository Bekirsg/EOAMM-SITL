#!/usr/bin/env python3
"""setup.py for eoamm_fuzzy ROS 2 Python package."""

from setuptools import find_packages, setup

package_name = "eoamm_fuzzy"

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
        "scikit-fuzzy>=0.4",
        "numpy>=1.21",
    ],
    zip_safe=True,
    maintainer="EOAMM Team",
    maintainer_email="eoamm@robotics.dev",
    description="Fuzzy Logic Supervisor for EOAMM-SITL",
    license="Apache-2.0",
    tests_require=["pytest"],
    entry_points={
        "console_scripts": [
            "fuzzy_supervisor = eoamm_fuzzy.fuzzy_supervisor:main",
        ],
    },
)
