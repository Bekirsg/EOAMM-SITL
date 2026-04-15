/**
 * useRosConnection.ts — Custom hook managing the ROS WebSocket connection.
 *
 * Connects to rosbridge on mount, subscribes to all EOAMM-SITL topics,
 * and cleans up subscriptions on unmount.
 *
 * FIX v3: Completely rewritten to solve the 100Hz main-thread choke.
 *
 * ROOT CAUSE: Even with getState(), every 100Hz message triggered a Zustand
 * set() call which scheduled a React re-render. At 8 topics × 100Hz = 800
 * state updates/sec, the main thread was permanently blocked, causing the
 * charts to freeze and the WebSocket to appear as rapid sub/unsub.
 *
 * SOLUTION: Client-side throttle via timestamp gating. Each topic callback
 * checks a lastUpdate timestamp and only calls set() if enough time has
 * passed. This guarantees ≤15 Hz Zustand writes regardless of incoming rate.
 * rosbridge throttle_rate is kept as a secondary defense but NOT relied upon.
 *
 * STRICTMODE: Removed the broken mountedRef guard. Instead, we simply let
 * StrictMode double-mount happen — the cleanup properly unsubscribes, and
 * the re-mount re-subscribes. Since getRos() returns a singleton, the
 * underlying WebSocket connection is stable across mounts.
 */

import { useEffect, useRef } from 'react'
import ROSLIB from 'roslib'
import { getRos } from '@/services/rosbridge'
import { useRosStore } from '@/store/rosStore'
import type {
  JointState,
  JacobianMetrics,
  EnergyMetrics,
  RLDiagnostics,
  PoseStamped,
  Float32MultiArray,
} from '@/types/ros'

// ── Client-side throttle gate ─────────────────────────────────────────────
// Returns a callback that only invokes `fn` if at least `intervalMs` has
// elapsed since the last invocation. This is cheaper than lodash.throttle
// because it avoids closures and timers — just a timestamp comparison.
function makeThrottled<T>(fn: (msg: T) => void, intervalMs: number): (msg: T) => void {
  let lastCall = 0
  return (msg: T) => {
    const now = performance.now()
    if (now - lastCall >= intervalMs) {
      lastCall = now
      fn(msg)
    }
  }
}

export function useRosConnection(): void {
  const topicsRef = useRef<ROSLIB.Topic[]>([])

  useEffect(() => {
    const ros = getRos()
    const topics: ROSLIB.Topic[] = []

    // Helper: subscribe with BOTH server-side AND client-side throttle.
    function sub<T>(
      name: string,
      type: string,
      cb: (m: T) => void,
      serverThrottleMs: number, // Projenin diğer yerleri hata vermesin diye parametreyi silmiyoruz
      clientThrottleMs: number,
    ): void {
      const topic = new ROSLIB.Topic({
        ros,
        name,
        messageType: type,
        throttle_rate: 0,
        queue_length: 1,      // only keep latest message
        queue_size: 1,
      })
      
      const throttledCb = makeThrottled(cb, clientThrottleMs)
      
      topic.subscribe((msg: ROSLIB.Message) => {
        // Eğer verilerin gelip gelmediğini terminalden/konsoldan görmek istersen alttaki satırı açabilirsin:
        // console.log(`[ROS Data] ${name} verisi ulaştı!`); 
        throttledCb(msg as unknown as T)
      })
      topics.push(topic)
    }

    // Stable store accessor — never triggers re-renders
    const s = () => useRosStore.getState()

    // ── Topic subscriptions ───────────────────────────────────────────────
    // Format: sub(topic, msgType, handler, serverThrottleMs, clientThrottleMs)
    // clientThrottleMs is the REAL guard — limits Zustand set() calls.

    // /joint_states — 100 Hz source → 15 Hz to React
    sub<JointState>(
      '/joint_states', 'sensor_msgs/msg/JointState',
      (m) => {
        // ONLY PROCESS THE MESSAGE IF IT CONTAINS THE ARM JOINTS!
        const isArm = m.name?.includes("joint_1");
        if (!isArm) return;

        // NaN SANITIZATION: Replace NaN values with 0 instead of dropping the frame.
        // This ensures charts always render, even during Gazebo startup transients.
        const sanitize = (arr: number[] | undefined): number[] => {
          if (!arr || arr.length === 0) return Array(6).fill(0);
          return arr.map(v => (v === null || v === undefined || isNaN(v)) ? 0 : v);
        };
        m.position = sanitize(m.position);
        m.velocity = sanitize(m.velocity);
        m.effort   = sanitize(m.effort);

        s().setJointState(m)
      },
      50, 66,  // server: ~20Hz request, client: hard cap at ~15Hz
    )

    // /tracking_error — 100 Hz source → 15 Hz to React
    sub<PoseStamped>(
      '/tracking_error', 'geometry_msgs/msg/PoseStamped',
      (m) => {
        if (m?.pose?.position) {
          s().setTrackingError(m);
        }
      },
      50, 66,
    )

    // /jacobian_metrics — 50 Hz source → 10 Hz to React
    sub<JacobianMetrics>(
      '/jacobian_metrics', 'eoamm_interfaces/msg/JacobianMetrics',
      (m) => {
        // NaN sanitization: replace NaN with 0 to keep charts rendering
        if (m.manipulability === null || m.manipulability === undefined || isNaN(m.manipulability)) {
          m.manipulability = 0;
        }
        s().setJacobianMetrics(m)
      },
      100, 100,
    )

    // /energy_metrics — 10 Hz source → 5 Hz to React
    sub<EnergyMetrics>(
      '/energy_metrics', 'eoamm_interfaces/msg/EnergyMetrics',
      (m) => s().setEnergyMetrics(m),
      200, 200,
    )

    // /rl_diagnostics — 20 Hz source → 5 Hz to React
    sub<RLDiagnostics>(
      '/rl_diagnostics', 'eoamm_interfaces/msg/RLDiagnostics',
      (m) => s().setRLDiagnostics(m),
      100, 200,
    )

    // /fuzzy_output — 100 Hz source → 10 Hz to React
    sub<Float32MultiArray>(
      '/fuzzy_output', 'std_msgs/msg/Float32MultiArray',
      (m) => s().setFuzzyOutput(m),
      50, 100,
    )

    // /target_pose — user-driven, low rate → pass through
    sub<PoseStamped>(
      '/target_pose', 'geometry_msgs/msg/PoseStamped',
      (m) => {
        if (m?.pose?.position) {
          s().setTargetPose([m.pose.position.x ?? 0, m.pose.position.y ?? 0, m.pose.position.z ?? 0]);
        }
      },
      100, 100,
    )

    // /rosout — log stream → 2 Hz max
    sub<{ msg: string; name: string }>(
      '/rosout', 'rcl_interfaces/msg/Log',
      (m) => s().addLogLine(`[${m.name}] ${m.msg}`),
      500, 500,
    )

    topicsRef.current = topics

    // Cleanup: unsubscribe all topics on unmount
    return () => {
      topics.forEach((t) => t.unsubscribe())
      topicsRef.current = []
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Empty deps — runs once. Store accessed via getState().
}
