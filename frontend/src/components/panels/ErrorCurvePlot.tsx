/**
 * ErrorCurvePlot.tsx — Tracking error norm over time.
 *
 * FIX: Removed hardcoded "h-[300px]" — now uses "h-full".
 * Same rationale as TorquePlot: parent grid cell determines height.
 *
 * Shows ‖e(t)‖ (position error) with RMSE annotation.
 */
 
import React from 'react'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts'
import { useRosStore } from '@/store/rosStore'
 
const TARGET_RMSE = 0.02  // 20 mm
 
export function ErrorCurvePlot() {
  const errorHistory = useRosStore((s) => s.errorHistory)
 
  const data = errorHistory.map((pt) => ({
    t: pt.t,
    error: (Number.isFinite(pt.value)) ? Number((pt.value * 1000).toFixed(1)) : 0,
  }))
 
  const rmse = data.length > 0
    ? Math.sqrt(data.reduce((acc, d) => acc + d.error ** 2, 0) / data.length)
    : 0
 
  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-slate-500 text-sm">
        Waiting for /tracking_error…
      </div>
    )
  }
 
  return (
    <div className="flex flex-col w-full h-full min-h-0 min-w-0">
      {/* RMSE annotation row — fixed height */}
      <div className="flex items-center justify-between mb-1 flex-shrink-0">
        <span className="text-[10px] text-slate-500">Error (mm)</span>
        <span className={`text-[10px] font-semibold mono ${rmse < 20 ? 'text-green-400' : 'text-amber-400'}`}>
          RMSE: {rmse.toFixed(1)} mm
        </span>
      </div>
 
      {/* Chart fills the rest — flex-1 min-h-0 is critical for Recharts */}
      <div className="flex-1 min-h-0 min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 2, right: 4, bottom: 2, left: -20 }}>
            <defs>
              <linearGradient id="errorGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor="#06b6d4" stopOpacity={0.4} />
                <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis
              dataKey="t"
              tickFormatter={(v: number) => `${((v - (data[0]?.t ?? v)) / 1000).toFixed(0)}s`}
              tick={{ fontSize: 9 }}
              stroke="var(--color-border)"
            />
            <YAxis tick={{ fontSize: 9 }} stroke="var(--color-border)" />
            <Tooltip
              contentStyle={{
                background: 'var(--color-bg-elevated)',
                border: '1px solid var(--color-border)',
                borderRadius: '8px',
                fontSize: '11px',
              }}
              formatter={(v: number) => [`${v.toFixed(1)} mm`, 'Error']}
            />
            <ReferenceLine
              y={TARGET_RMSE * 1000}
              stroke="#10b981"
              strokeDasharray="4 2"
              label={{ value: '20mm target', position: 'right', fontSize: 9, fill: '#10b981' }}
            />
            <Area
              type="monotone"
              dataKey="error"
              stroke="#06b6d4"
              fill="url(#errorGrad)"
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}