/**
 * RewardWeightPanel.tsx — Sliders for w1, w2, w3 reward weights.
 *
 * Publishing to /reward_weights produces immediate behavioral change
 * in the simulation (core educational demonstration per spec Section 4.6).
 * Tooltips explain each weight in plain language.
 */

import React, { useEffect, useRef } from 'react'
import * as Slider from '@radix-ui/react-slider'
import * as Tooltip from '@radix-ui/react-tooltip'
import { useRosStore } from '@/store/rosStore'
import { publishMessage } from '@/services/rosbridge'

interface WeightSliderProps {
  id: string;
  label: string;
  symbol: string;
  value: number;
  min: number;
  max: number;
  step: number;
  description: string;
  color: string;
  onChange: (value: number) => void;
}

function WeightSlider({
  id, label, symbol, value, min, max, step, description, color, onChange,
}: WeightSliderProps) {
  return (
    <Tooltip.Provider delayDuration={300}>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <label
                htmlFor={id}
                className="text-xs font-medium cursor-help flex items-center gap-1.5"
                style={{ color }}
              >
                <span className="mono font-semibold">{symbol}</span>
                <span className="text-slate-400">{label}</span>
              </label>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                className="px-3 py-2 rounded-lg text-xs max-w-xs shadow-xl"
                style={{ background: 'var(--color-bg-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)', zIndex: 9999 }}
                sideOffset={5}
              >
                {description}
                <Tooltip.Arrow style={{ fill: 'var(--color-bg-elevated)' }} />
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
          <span className="text-xs font-semibold mono" style={{ color }}>
            {value.toFixed(3)}
          </span>
        </div>

        <Slider.Root
          id={id}
          min={min}
          max={max}
          step={step}
          value={[value]}
          onValueChange={([v]) => onChange(v)}
          className="relative flex items-center h-5 w-full"
        >
          <Slider.Track className="relative h-1 flex-1 rounded-full bg-slate-800">
            <Slider.Range
              className="absolute h-full rounded-full"
              style={{ background: `linear-gradient(90deg, ${color}88, ${color})` }}
            />
          </Slider.Track>
          <Slider.Thumb
            className="block w-4 h-4 rounded-full bg-white shadow-md cursor-pointer
                       border-2 transition-all hover:scale-110 active:scale-95"
            style={{ borderColor: color }}
          />
        </Slider.Root>
      </div>
    </Tooltip.Provider>
  )
}

export function RewardWeightPanel() {
  const rewardWeights = useRosStore((s) => s.rewardWeights)
  const setRewardWeights = useRosStore((s) => s.setRewardWeights)

  // Debounce publish to avoid flooding the ROS bridge
  const publishTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const publishWeights = (weights: typeof rewardWeights) => {
    if (publishTimer.current !== null) clearTimeout(publishTimer.current)
    publishTimer.current = setTimeout(() => {
      publishMessage('/reward_weights', 'std_msgs/msg/Float32MultiArray', {
        layout: { dim: [], data_offset: 0 },
        data: [weights.w1, weights.w2, weights.w3, weights.w4, weights.w5],
      })
    }, 50)
  }

  const handleChange = (key: keyof typeof rewardWeights, value: number) => {
    const newWeights = { ...rewardWeights, [key]: value }
    setRewardWeights({ [key]: value })
    publishWeights(newWeights)
  }

  // Initial publish on mount
  useEffect(() => {
    publishWeights(rewardWeights)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="flex flex-col gap-4">
      <WeightSlider
        id="slider-w1"
        label="Position Accuracy"
        symbol="w₁"
        value={rewardWeights.w1}
        min={0.0} max={5.0} step={0.05}
        description="Higher = robot focuses on reaching the target precisely. Think of it as how much the robot 'cares' about accuracy."
        color="#3b82f6"
        onChange={(v) => handleChange('w1', v)}
      />
      <WeightSlider
        id="slider-w2"
        label="Energy Saving"
        symbol="w₂"
        value={rewardWeights.w2}
        min={0.0} max={0.5} step={0.001}
        description="Higher = robot uses less powerful motor commands. Like asking it to be more 'gentle' to save battery."
        color="#10b981"
        onChange={(v) => handleChange('w2', v)}
      />
      <WeightSlider
        id="slider-w3"
        label="Smoothness"
        symbol="w₃"
        value={rewardWeights.w3}
        min={0.0} max={0.1} step={0.0005}
        description="Higher = robot moves more smoothly with less jerky motion. Reduces mechanical wear."
        color="#a855f7"
        onChange={(v) => handleChange('w3', v)}
      />
    </div>
  )
}
