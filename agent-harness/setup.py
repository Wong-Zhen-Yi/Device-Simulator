from setuptools import find_namespace_packages, setup

setup(
    name="cli-anything-device-simulator",
    version="0.1.0",
    description="CLI-Anything harness for Device Preview",
    packages=find_namespace_packages(include=["cli_anything.*"]),
    package_data={"cli_anything.device_simulator": ["README.md", "skills/*.md"]},
    install_requires=["click>=8.1", "prompt-toolkit>=3"],
    python_requires=">=3.10",
    entry_points={
        "console_scripts": [
            "cli-anything-device-simulator=cli_anything.device_simulator.device_simulator_cli:main",
        ],
    },
)
