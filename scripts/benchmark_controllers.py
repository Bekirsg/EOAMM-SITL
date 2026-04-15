#!/usr/bin/env python3
"""
benchmark_controllers.py — Benchmark CTC vs RL vs PID controller performance.

Records per-controller statistics over N episodes:
  - Tracking RMSE (mm)
  - Mean energy (J/episode)
  - Singularity events
  - Episode completion rate

Publishes activation signals via /benchmark_mode to switch controllers.
Reads from /rl_diagnostics and /energy_metrics for metrics.

Usage:
    python3 scripts/benchmark_controllers.py --episodes 20 --output results.json
"""

import argparse
import json
import logging
import time
from dataclasses import dataclass, field, asdict
from typing import Optional

import rclpy
from rclpy.node import Node
from std_msgs.msg import String
from geometry_msgs.msg import PoseStamped
from eoamm_interfaces.msg import EnergyMetrics, RLDiagnostics

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("benchmark")


@dataclass
class EpisodeResult:
    controller: str
    episode: int
    rmse_mm: float
    total_joules: float
    singularity_events: int = 0
    completed: bool = False
    duration_s: float = 0.0


@dataclass
class ControllerStats:
    name: str
    episodes: list[EpisodeResult] = field(default_factory=list)

    @property
    def mean_rmse(self) -> float:
        return sum(e.rmse_mm for e in self.episodes) / max(len(self.episodes), 1)

    @property
    def mean_energy(self) -> float:
        return sum(e.total_joules for e in self.episodes) / max(len(self.episodes), 1)

    @property
    def completion_rate(self) -> float:
        return sum(e.completed for e in self.episodes) / max(len(self.episodes), 1)

    def summary(self) -> dict:
        return {
            "controller":       self.name,
            "n_episodes":       len(self.episodes),
            "mean_rmse_mm":     round(self.mean_rmse, 3),
            "mean_energy_j":    round(self.mean_energy, 2),
            "completion_rate":  round(self.completion_rate, 3),
            "episodes":         [asdict(e) for e in self.episodes],
        }


class BenchmarkNode(Node):
    """Runs N episodes per controller and collects metrics."""

    CONTROLLERS = ["CTC", "SAC", "PID"]
    EPISODE_TIMEOUT_S = 60.0

    def __init__(self, n_episodes: int, output_path: str) -> None:
        super().__init__("benchmark_node")
        self._n_episodes  = n_episodes
        self._output_path = output_path

        self._stats = {c: ControllerStats(name=c) for c in self.CONTROLLERS}

        # Subscriptions
        self.create_subscription(PoseStamped, "/tracking_error", self._on_tracking_error, 10)
        self.create_subscription(EnergyMetrics, "/energy_metrics", self._on_energy, 10)
        self.create_subscription(RLDiagnostics, "/rl_diagnostics", self._on_rl_diag, 10)

        # Publisher: tells simulator which controller is active
        self._mode_pub = self.create_publisher(String, "/benchmark_mode", 10)

        # Per-step state
        self._tracking_errors: list[float] = []
        self._energy_start: float = 0.0
        self._energy_current: float = 0.0
        self._singularity_count: int = 0

        self.get_logger().info(
            f"Benchmarking {self.CONTROLLERS} over {n_episodes} episodes each"
        )

    def _on_tracking_error(self, msg: PoseStamped) -> None:
        p = msg.pose.position
        norm_mm = (p.x**2 + p.y**2 + p.z**2)**0.5 * 1000.0
        self._tracking_errors.append(norm_mm)

    def _on_energy(self, msg: EnergyMetrics) -> None:
        self._energy_current = msg.cumulative_joules

    def _on_rl_diag(self, msg: RLDiagnostics) -> None:
        # Count singularity events via manipulability threshold
        pass  # handled in jacobian metrics; placeholder

    def _reset_episode_state(self) -> None:
        """Clear per-episode accumulators."""
        self._tracking_errors.clear()
        self._energy_start    = self._energy_current
        self._singularity_count = 0

    def _compute_rmse(self) -> float:
        if not self._tracking_errors:
            return 0.0
        import math
        return math.sqrt(sum(e**2 for e in self._tracking_errors) / len(self._tracking_errors))

    def run(self) -> None:
        """Main benchmark loop — sequential per controller."""
        for controller in self.CONTROLLERS:
            logger.info(f"\n{'='*50}")
            logger.info(f"  Benchmarking: {controller}")
            logger.info(f"{'='*50}")

            # Activate controller
            mode_msg = String()
            mode_msg.data = controller
            self._mode_pub.publish(mode_msg)
            time.sleep(3.0)  # Allow switch to stabilize

            for ep in range(self._n_episodes):
                self._reset_episode_state()
                ep_start = time.monotonic()

                # Run episode (publish reset signal, wait for completion or timeout)
                # In real use, this would trigger a Gazebo reset action
                logger.info(f"  Episode {ep + 1}/{self._n_episodes} for {controller}...")

                # Spin for episode duration
                end_time = time.monotonic() + self.EPISODE_TIMEOUT_S
                while time.monotonic() < end_time:
                    rclpy.spin_once(self, timeout_sec=0.1)
                    # Check success condition (< 20mm for 50 consecutive steps)
                    recent = self._tracking_errors[-50:]
                    if len(recent) >= 50 and max(recent) < 20.0:
                        break

                ep_duration = time.monotonic() - ep_start
                rmse_mm = self._compute_rmse()
                energy_j = self._energy_current - self._energy_start
                recent = self._tracking_errors[-50:]
                completed = (len(recent) >= 50 and max(recent) < 20.0)

                result = EpisodeResult(
                    controller=controller,
                    episode=ep + 1,
                    rmse_mm=round(rmse_mm, 3),
                    total_joules=round(energy_j, 2),
                    singularity_events=self._singularity_count,
                    completed=completed,
                    duration_s=round(ep_duration, 2),
                )
                self._stats[controller].episodes.append(result)

                logger.info(
                    f"  → RMSE={rmse_mm:.1f}mm  Energy={energy_j:.1f}J  "
                    f"Complete={completed}  t={ep_duration:.1f}s"
                )

        # Output results
        summary = {c: s.summary() for c, s in self._stats.items()}
        with open(self._output_path, "w") as f:
            json.dump(summary, f, indent=2)

        logger.info(f"\n✅ Results written to {self._output_path}")
        logger.info("\n=== BENCHMARK SUMMARY ===")
        for c, stats in self._stats.items():
            logger.info(
                f"  {c:6s}: RMSE={stats.mean_rmse:.1f}mm  "
                f"Energy={stats.mean_energy:.1f}J  "
                f"Completion={stats.completion_rate*100:.0f}%"
            )


def main() -> None:
    parser = argparse.ArgumentParser(description="EOAMM-SITL Controller Benchmark")
    parser.add_argument("--episodes", type=int, default=10, help="Episodes per controller")
    parser.add_argument("--output", type=str, default="benchmark_results.json")
    args = parser.parse_args()

    rclpy.init()
    node = BenchmarkNode(n_episodes=args.episodes, output_path=args.output)
    try:
        node.run()
    finally:
        node.destroy_node()
        rclpy.shutdown()


if __name__ == "__main__":
    main()
