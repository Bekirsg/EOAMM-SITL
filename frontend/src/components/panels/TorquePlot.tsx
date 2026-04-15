/**
 * TorquePlot.tsx — Real-time joint torque time-series chart.
 *
 * FIX: Removed hardcoded "h-[300px]" — now uses "h-full".
 * The parent panel cell (grid row height) controls this component's height.
 * h-full + min-h-0 ensures the Recharts ResponsiveContainer gets a real
 * pixel height from its parent rather than computing it as 0.
 *
 * τ₁–τ₆ over a rolling window. τ_max thresholds in red.
 */
 
import React from 'react'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ReferenceLine, ResponsiveContainer, Legend,
} from 'recharts'
import { useRosStore } from '@/store/rosStore'
 
const TAU_MAX      = 150.0
const JOINT_COLORS = ['#3b82f6', '#06b6d4', '#10b981', '#f59e0b', '#ef4444', '#a855f7']
const JOINT_NAMES  = ['τ₁', 'τ₂', 'τ₃', 'τ₄', 'τ₅', 'τ₆']
 
export function TorquePlot() {
  const torqueHistory = useRosStore((s) => s.torqueHistory)
 
  const data = torqueHistory.map((pt) => {
    const row: Record<string, number> = { t: pt.t }
    // GÜVENLİK ZIRHI: pt.tau gerçekten varsa ve bir diziyse (array) işlem yap.
    if (pt.tau && Array.isArray(pt.tau)) {
      pt.tau.slice(0, 6).forEach((v, i) => { 
        row[`tau${i + 1}`] = (v !== null && v !== undefined && Number.isFinite(v)) 
          ? Number(v.toFixed(2)) 
          : 0 
      })
    }
    return row
  })
 
  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-slate-500 text-sm">
        Waiting for /joint_states…
      </div>
    )
  }
 
  return (
    <div className="w-full h-full min-h-0 min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 8, bottom: 4, left: -10 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
          <XAxis
            dataKey="t"
            tickFormatter={(v: number) => `${((v - (data[0]?.t ?? v)) / 1000).toFixed(1)}s`}
            tick={{ fontSize: 10 }}
            stroke="var(--color-border)"
          />
          <YAxis
            domain={[-TAU_MAX, TAU_MAX]}
            tick={{ fontSize: 10 }}
            stroke="var(--color-border)"
            tickFormatter={(v: number) => `${v}`}
            unit=" Nm"
          />
          <Tooltip
            contentStyle={{
              background: 'var(--color-bg-elevated)',
              border: '1px solid var(--color-border)',
              borderRadius: '8px',
              fontSize: '11px',
            }}
            formatter={(value: number, name: string) => [`${value.toFixed(1)} N·m`, name]}
          />
          <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '4px' }} />
 
          <ReferenceLine y={TAU_MAX * 0.95} stroke="#ef4444" strokeDasharray="4 2"
            label={{ value: '95% τmax', position: 'right', fontSize: 9, fill: '#ef4444' }} />
          <ReferenceLine y={-TAU_MAX * 0.95} stroke="#ef4444" strokeDasharray="4 2" />
 
          {JOINT_NAMES.map((name, i) => (
            <Line
              key={name}
              type="monotone"
              dataKey={`tau${i + 1}`}
              name={name}
              stroke={JOINT_COLORS[i]}
              strokeWidth={1.5}
              dot={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}