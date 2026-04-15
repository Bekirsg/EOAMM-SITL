/**
 * ModeSelector.tsx — Pre-set control mode buttons for student view.
 *
 * Three modes per Section 8.1.2:
 *   🎯 Accuracy  — w1=2.0, w2=0.001
 *   ⚡ Energy    — w1=0.5, w2=0.1
 *   ⚖️ Balanced  — w1=1.0, w2=0.01 (default)
 *
 * Selecting a mode publishes weights to /reward_weights immediately.
 */

import React from 'react'
import { useRosStore } from '@/store/rosStore'
import { publishMessage } from '@/services/rosbridge'
import type { ControlMode } from '@/types/ros'

interface ModeConfig {
  id: ControlMode;
  icon: string;
  label: string;
  subtitle: string;
  w1: number;
  w2: number;
  color: string;
  glow: string;
  description: string;
}

const MODES: ModeConfig[] = [
  {
    id: 'accuracy',
    icon: '🎯',
    label: 'Accuracy',
    subtitle: 'Max precision',
    w1: 2.0,
    w2: 0.001,
    color: '#3b82f6',
    glow: 'rgba(59,130,246,0.25)',
    description: 'Prioritizes hitting the target precisely. Uses more energy.',
  },
  {
    id: 'balanced',
    icon: '⚖️',
    label: 'Balanced',
    subtitle: 'Default trade-off',
    w1: 1.0,
    w2: 0.01,
    color: '#10b981',
    glow: 'rgba(16,185,129,0.25)',
    description: 'Good balance between accuracy and energy efficiency.',
  },
  {
    id: 'energy',
    icon: '⚡',
    label: 'Energy Saver',
    subtitle: 'Min power draw',
    w1: 0.5,
    w2: 0.1,
    color: '#f59e0b',
    glow: 'rgba(245,158,11,0.25)',
    description: 'Saves battery by using gentler motor commands. Slightly less precise.',
  },
]

export function ModeSelector() {
  const controlMode    = useRosStore((s) => s.controlMode)
  const setControlMode = useRosStore((s) => s.setControlMode)
  const rewardWeights  = useRosStore((s) => s.rewardWeights)

  const handleSelect = (mode: ModeConfig) => {
    setControlMode(mode.id)
    // Publish updated weights immediately
    publishMessage('/reward_weights', 'std_msgs/msg/Float32MultiArray', {
      layout: { dim: [], data_offset: 0 },
      data: [mode.w1, mode.w2, rewardWeights.w3, rewardWeights.w4, rewardWeights.w5],
    })
  }

  return (
    <div className="flex flex-col gap-2">
      {MODES.map((mode) => {
        const isActive = controlMode === mode.id
        return (
          <button
            key={mode.id}
            id={`mode-btn-${mode.id}`}
            onClick={() => handleSelect(mode)}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg border text-left
                       transition-all duration-200 cursor-pointer w-full"
            style={{
              background: isActive ? `${mode.glow}` : 'transparent',
              borderColor: isActive ? mode.color : 'var(--color-border)',
              boxShadow: isActive ? `0 0 12px ${mode.glow}` : 'none',
            }}
          >
            <span className="text-xl">{mode.icon}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <span
                  className="text-sm font-semibold"
                  style={{ color: isActive ? mode.color : 'var(--color-text-primary)' }}
                >
                  {mode.label}
                </span>
                <span className="text-[10px] text-slate-500 mono">
                  w₁={mode.w1}, w₂={mode.w2}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">{mode.description}</div>
            </div>
            {isActive && (
              <div
                className="w-2 h-2 rounded-full flex-shrink-0"
                style={{ background: mode.color, boxShadow: `0 0 6px ${mode.color}` }}
              />
            )}
          </button>
        )
      })}
    </div>
  )
}
