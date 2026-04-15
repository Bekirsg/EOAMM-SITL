/**
 * EnergyGauge.tsx — Energy consumption visualization.
 *
 * Engineer mode: Instantaneous power (W) gauge + cumulative (J) area chart
 * Student mode:  Simple radial color gauge (GREEN → RED)
 */

import React from 'react'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from 'recharts'
import { useRosStore } from '@/store/rosStore'

const POWER_MAX_W = 1000  // Watt ceiling for gauge normalization

interface EnergyGaugeProps {
  studentMode?: boolean;
}

export function EnergyGauge({ studentMode = false }: EnergyGaugeProps) {
  const energyMetrics = useRosStore((s) => s.energyMetrics)
  const energyHistory = useRosStore((s) => s.energyHistory)

  const power      = energyMetrics?.power_watts        ?? 0
  const cumulative = energyMetrics?.cumulative_joules   ?? 0
  const torqueRms  = energyMetrics?.torque_rms          ?? 0
  const jerk       = energyMetrics?.jerk_magnitude      ?? 0

  const powerRatio = Math.min(1, power / POWER_MAX_W)

  // Color by power level: green → amber → red
  const gaugeColor =
    powerRatio < 0.3 ? '#10b981' :
    powerRatio < 0.6 ? '#f59e0b' :
    '#ef4444'

  if (studentMode) {
    return (
      <div className="flex flex-col items-center gap-3">
        {/* Radial gauge (SVG) */}
        <svg width="120" height="70" viewBox="0 0 120 70">
          <path d="M 10 60 A 50 50 0 0 1 110 60" fill="none" stroke="var(--color-border)" strokeWidth="10" strokeLinecap="round" />
          <path
            d={`M 10 60 A 50 50 0 0 1 110 60`}
            fill="none"
            stroke={gaugeColor}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${powerRatio * 157} 157`}
            style={{ transition: 'stroke-dasharray 0.5s ease, stroke 0.5s ease' }}
          />
          <text x="60" y="55" textAnchor="middle" fontSize="12" fontWeight="bold"
                fill="white" fontFamily="JetBrains Mono, monospace">
            {power.toFixed(0)} W
          </text>
        </svg>

        <div className="text-center">
          <div className="text-xs text-slate-400">Total Energy Used</div>
          <div className="text-xl font-bold mono" style={{ color: gaugeColor }}>
            {cumulative.toFixed(1)} J
          </div>
        </div>

        <div className="w-full text-xs text-center text-slate-500">
          {powerRatio < 0.3 ? '🟢 Efficient' : powerRatio < 0.6 ? '🟡 Moderate' : '🔴 High consumption'}
        </div>
      </div>
    )
  }

  // Engineer mode: power chart + stats
  const chartData = energyHistory.map((pt) => ({
    t: pt.t,
    power: Number(pt.value.toFixed(1)),
  }))

  return (
    <div className="flex gap-4 h-full">
      {/* Quick metrics column */}
      <div className="flex flex-col justify-around min-w-24 border-r pr-4" style={{ borderColor: 'var(--color-border)' }}>
        <div>
          <div className="metric-label">Power</div>
          <div className="metric-value text-lg" style={{ color: gaugeColor }}>
            {power.toFixed(1)} W
          </div>
        </div>
        <div>
          <div className="metric-label">Cumulative</div>
          <div className="metric-value text-lg text-cyan-400">
            {cumulative.toFixed(1)} J
          </div>
        </div>
        <div>
          <div className="metric-label">τ RMS</div>
          <div className="metric-value text-base text-purple-400">
            {torqueRms.toFixed(1)} N·m
          </div>
        </div>
        <div>
          <div className="metric-label">Jerk ‖Δτ‖</div>
          <div className="metric-value text-base text-amber-400">
            {jerk.toFixed(1)} N·m/s
          </div>
        </div>
      </div>

      {/* Power over time */}
      <div className="flex-1 min-h-0 min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 2, right: 4, bottom: 2, left: -20 }}>
            <defs>
              <linearGradient id="powerGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={gaugeColor} stopOpacity={0.4} />
                <stop offset="95%" stopColor={gaugeColor} stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis
              dataKey="t"
              tickFormatter={(v: number) => `${((v - (chartData[0]?.t ?? v)) / 1000).toFixed(0)}s`}
              tick={{ fontSize: 9 }}
              stroke="var(--color-border)"
            />
            <YAxis tick={{ fontSize: 9 }} stroke="var(--color-border)" unit=" W" />
            <Tooltip
              contentStyle={{ background: 'var(--color-bg-elevated)', border: '1px solid var(--color-border)', borderRadius: '8px', fontSize: '11px' }}
              formatter={(v: number) => [`${v.toFixed(1)} W`, 'Power']}
            />
            <Area type="monotone" dataKey="power" stroke={gaugeColor} fill="url(#powerGrad)"
                  strokeWidth={2} dot={false} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
