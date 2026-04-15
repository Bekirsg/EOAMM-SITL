/**
 * rosStore.ts — Zustand global store for all ROS topic data.
 * Includes both actual ROS connection logic and Vercel Mock Mode.
 */

import { create } from 'zustand'
import ROSLIB from 'roslib'
import type {
  JointState,
  JacobianMetrics,
  EnergyMetrics,
  RLDiagnostics,
  PoseStamped,
  Float32MultiArray,
  ConnectionStatus,
  DashboardView,
  ControlMode,
  RewardWeights,
} from '@/types/ros'

const USE_MOCK = import.meta.env.VITE_MOCK_MODE === 'true';

// ── Time-series point ─────────────────────────────────────────────────────
export interface TimeSeriesPoint {
  t: number;      // timestamp (ms since epoch)
  value: number;
}

export interface TorqueSeriesPoint {
  t: number;
  tau: number[];  // per-joint torque
}

// ── Store state ────────────────────────────────────────────────────────────
export interface RosStoreState {
  // Connection
  connectionStatus: ConnectionStatus;
  rosBridgeUrl: string;
  lastHeartbeat: number;

  // Latest ROS messages
  jointState: JointState | null;
  jacobianMetrics: JacobianMetrics | null;
  energyMetrics: EnergyMetrics | null;
  rlDiagnostics: RLDiagnostics | null;
  trackingError: PoseStamped | null;
  fuzzyOutput: Float32MultiArray | null;

  // Target pose [x, y, z]
  targetPose: [number, number, number];

  // Time-series data
  torqueHistory: TorqueSeriesPoint[];
  errorHistory: TimeSeriesPoint[];
  rewardHistory: TimeSeriesPoint[];
  energyHistory: TimeSeriesPoint[];
  jacobianHistory: TimeSeriesPoint[];
  alphaHistory: TimeSeriesPoint[];

  // Dashboard
  activeView: DashboardView;
  controlMode: ControlMode;
  rewardWeights: RewardWeights;
  engineError: string | null;
  logLines: string[];

  // Actions
  connect: () => void;
  publishTargetPose: (x: number, y: number, z: number) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  setJointState: (msg: JointState) => void;
  setJacobianMetrics: (msg: JacobianMetrics) => void;
  setEnergyMetrics: (msg: EnergyMetrics) => void;
  setRLDiagnostics: (msg: RLDiagnostics) => void;
  setTrackingError: (msg: PoseStamped) => void;
  setFuzzyOutput: (msg: Float32MultiArray) => void;
  setTargetPose: (pose: [number, number, number]) => void;
  setActiveView: (view: DashboardView) => void;
  setControlMode: (mode: ControlMode) => void;
  setRewardWeights: (weights: Partial<RewardWeights>) => void;
  setEngineError: (error: string | null) => void;
  addLogLine: (line: string) => void;
  clearHistory: () => void;
}

// ── Constants ─────────────────────────────────────────────────────────────
const MAX_TORQUE_HISTORY  = 50;
const MAX_ERROR_HISTORY   = 50;
const MAX_REWARD_HISTORY  = 40;
const MAX_ENERGY_HISTORY  = 40;
const MAX_JAC_HISTORY     = 40;
const MAX_ALPHA_HISTORY   = 40;
const MAX_LOG_LINES       = 20;

const DEFAULT_WEIGHTS: RewardWeights = {
  w1: 1.0,
  w2: 0.01,
  w3: 0.001,
  w4: 100.0,
  w5: 0.1,
};

// ── Helper ────────────────────────────────────────────────────────────────
function pushRolling<T>(arr: T[], item: T, maxLen: number): T[] {
  const next = [...arr, item];
  return next.length > maxLen ? next.slice(next.length - maxLen) : next;
}

import { publishMessage } from '@/services/rosbridge'

// ── Store ─────────────────────────────────────────────────────────────────
export const useRosStore = create<RosStoreState>((set, get) => ({
  // Connection
  connectionStatus: 'disconnected',
  rosBridgeUrl: (import.meta.env.VITE_ROSBRIDGE_URL as string) ?? 'ws://localhost:9090',
  lastHeartbeat: 0,

  // Messages
  jointState: null,
  jacobianMetrics: null,
  energyMetrics: null,
  rlDiagnostics: null,
  trackingError: null,
  fuzzyOutput: null,
  targetPose: [0.3, 0.0, 0.4],

  // Time series
  torqueHistory: [],
  errorHistory: [],
  rewardHistory: [],
  energyHistory: [],
  jacobianHistory: [],
  alphaHistory: [],

  // UI state
  activeView: 'engineer',
  controlMode: 'balanced',
  rewardWeights: { ...DEFAULT_WEIGHTS },
  engineError: null,
  logLines: [],

  // Connection Logic - Managed entirely by useRosConnection and rosbridge.ts!
  connect: () => {
    // No-op. Connection and subscriptions are handled by useRosConnection.ts
    // to strictly enforce QoS properties and prevent duplicate websockets.
  },

  // Publish target pose to ROS
  publishTargetPose: (x: number, y: number, z: number) => {
    set({ targetPose: [x, y, z] });
    if (USE_MOCK) return;

    publishMessage('/target_pose', 'geometry_msgs/msg/PoseStamped', {
      header: { stamp: { sec: 0, nanosec: 0 }, frame_id: 'world' },
      pose: {
        position: { x: x, y: y, z: z },
        orientation: { x: 0, y: 0, z: 0, w: 1.0 }
      }
    });
  },

  // ── Setters ──────────────────────────────────────────────────────────
  setConnectionStatus: (status) => set({ connectionStatus: status }),
  setJointState: (msg) => set((state) => ({ 
    jointState: msg, 
    torqueHistory: pushRolling(
      state.torqueHistory, 
      { 
        t: Date.now(), 
        tau: (msg?.effort && Array.isArray(msg.effort) && msg.effort.length >= 6) 
          ? msg.effort.map(v => v ?? 0) 
          : Array(6).fill(0) 
      }, 
      MAX_TORQUE_HISTORY
    ) 
  })),
  setJacobianMetrics: (msg) => set((state) => ({ 
    jacobianMetrics: msg, 
    jacobianHistory: pushRolling(state.jacobianHistory, { t: Date.now(), value: msg?.manipulability ?? 0 }, MAX_JAC_HISTORY) 
  })),
  setEnergyMetrics: (msg) => set((state) => ({ 
    energyMetrics: msg, 
    energyHistory: pushRolling(state.energyHistory, { t: Date.now(), value: msg?.power_watts ?? 0 }, MAX_ENERGY_HISTORY) 
  })),
  setRLDiagnostics: (msg) => set((state) => ({ 
    rlDiagnostics: msg, 
    rewardHistory: pushRolling(state.rewardHistory, { t: Date.now(), value: msg?.reward ?? 0 }, MAX_REWARD_HISTORY), 
    alphaHistory: pushRolling(state.alphaHistory, { t: Date.now(), value: msg?.alpha ?? 0 }, MAX_ALPHA_HISTORY) 
  })),
  setTrackingError: (msg) => {
    const p = msg?.pose?.position;
    const norm = p ? Math.sqrt((p.x ?? 0) ** 2 + (p.y ?? 0) ** 2 + (p.z ?? 0) ** 2) : 0;
    set((state) => ({ 
      trackingError: msg, 
      errorHistory: pushRolling(state.errorHistory, { t: Date.now(), value: isNaN(norm) ? 0 : norm }, MAX_ERROR_HISTORY) 
    }));
  },
  setFuzzyOutput: (msg) => set({ fuzzyOutput: msg }),
  setTargetPose: (pose) => set({ targetPose: pose }),
  setActiveView: (activeView) => set({ activeView }),
  setControlMode: (mode) => {
    const presets: Record<ControlMode, Partial<RewardWeights>> = { accuracy: { w1: 2.0, w2: 0.001 }, energy: { w1: 0.5, w2: 0.1 }, balanced: { ...DEFAULT_WEIGHTS } };
    set((state) => ({ controlMode: mode, rewardWeights: { ...state.rewardWeights, ...presets[mode] } }));
  },
  setRewardWeights: (weights) => set((state) => ({ rewardWeights: { ...state.rewardWeights, ...weights } })),
  setEngineError: (error) => set({ engineError: error }),
  addLogLine: (line) => set((state) => ({ logLines: [...state.logLines, line].slice(-MAX_LOG_LINES) })),
  clearHistory: () => set({ torqueHistory: [], errorHistory: [], rewardHistory: [], energyHistory: [], jacobianHistory: [], alphaHistory: [] }),
}));