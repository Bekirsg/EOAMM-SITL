/**
 * JacobianPanel.tsx — Jacobian determinant and manipulability monitor.
 *
 * Shows det(J·Jᵀ) time series + manipulability bar.
 * Turns amber/red as singularity approaches (Section 8.1.1).
 */

import React from 'react'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from 'recharts'
import { useRosStore } from '@/store/rosStore'

export function JacobianPanel() {
  const jacobianMetrics = useRosStore((s) => s.jacobianMetrics)
  const jacobianHistory = useRosStore((s) => s.jacobianHistory)

  const w = jacobianMetrics?.manipulability ?? 0
  const det = jacobianMetrics?.det_jjt ?? 0
  const isSingular = jacobianMetrics?.singularity_warning ?? false

  const data = jacobianHistory.map((pt) => ({
    t: pt.t,
    w: Number(pt.value.toFixed(4)),
  }))

  const wColor = isSingular ? '#ef4444' : w > 0.5 ? '#10b981' : '#f59e0b'

  return (
    <div className="h-full flex flex-col gap-2">
      {/* Quick metrics */}
      <div className="flex gap-4">
        <div className="flex-1">
          <div className="metric-label">Manipulability w(q)</div>
          <div className="metric-value text-xl" style={{ color: wColor }}>
            {w.toFixed(4)}
          </div>
        </div>
        <div className="flex-1">
          <div className="metric-label">det(J·Jᵀ)</div>
          <div className="metric-value text-xl text-purple-400">
            {det.toExponential(2)}
          </div>
        </div>
        <div className="flex-1">
          <div className="metric-label">Min σ(J)</div>
          <div className="metric-value text-xl text-cyan-400">
            {(jacobianMetrics?.min_singular_value ?? 0).toFixed(3)}
          </div>
        </div>
      </div>

      {/* Singularity warning */}
      {isSingular && (
        <div className="px-3 py-1.5 rounded-lg border text-xs font-semibold text-center animate-pulse"
             style={{ background: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.4)', color: '#ef4444' }}>
          ⚠ APPROACHING SINGULARITY — DLS pseudo-inverse active
        </div>
      )}

      {/* w(q) time series */}
      <div className="flex-1 min-h-0 min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 2, right: 4, bottom: 2, left: -20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis
              dataKey="t"
              tickFormatter={(v: number) => `${((v - (data[0]?.t ?? v)) / 1000).toFixed(0)}s`}
              tick={{ fontSize: 9 }}
              stroke="var(--color-border)"
            />
            <YAxis tick={{ fontSize: 9 }} stroke="var(--color-border)" domain={[0, 'auto']} />
            <Tooltip
              contentStyle={{ background: 'var(--color-bg-elevated)', border: '1px solid var(--color-border)', borderRadius: '8px', fontSize: '11px' }}
              formatter={(v: number) => [v.toFixed(4), 'w(q)']}
            />
            <Line type="monotone" dataKey="w" stroke={wColor} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
