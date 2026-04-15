/**
 * ControlBlendIndicator.tsx — Arc diagram showing α (RL) vs β (PID) ratio.
 *
 * Visualizes the fuzzy supervisor output as a radial arc gauge.
 * α + β = 1 always enforced.
 */

import React from 'react'
import { useRosStore } from '@/store/rosStore'

export function ControlBlendIndicator() {
  const rlDiag     = useRosStore((s) => s.rlDiagnostics)
  const fuzzyOut   = useRosStore((s) => s.fuzzyOutput)

  // Prefer fuzzy_output topic, fall back to rl_diagnostics
  const alpha = fuzzyOut?.data?.[0] ?? rlDiag?.alpha ?? 0
  const beta  = fuzzyOut?.data?.[1] ?? rlDiag?.beta  ?? 1

  const alphaNorm = Math.max(0, Math.min(1, alpha))
  const betaNorm  = 1 - alphaNorm

  // SVG arc parameters
  const cx = 80, cy = 80, r = 60
  const circumference = Math.PI * r  // half circle

  const alphaArc = alphaNorm * circumference
  const betaArc  = betaNorm  * circumference

  return (
    <div className="flex flex-col items-center h-full justify-center gap-2">
      {/* Arc gauge */}
      <svg width="160" height="100" viewBox="0 0 160 100">
        {/* Background arc */}
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="var(--color-border)"
          strokeWidth="12"
          strokeLinecap="round"
        />
        {/* β (PID) arc — blue */}
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="#3b82f6"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={`${betaArc} ${circumference}`}
          style={{ transition: 'stroke-dasharray 0.3s ease' }}
        />
        {/* α (RL) arc — purple, rotated from right */}
        <g transform={`rotate(180, ${cx}, ${cy})`}>
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="#a855f7"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={`${alphaArc} ${circumference}`}
            style={{ transition: 'stroke-dasharray 0.3s ease' }}
          />
        </g>
        {/* Center label */}
        <text x={cx} y={cy - 10} textAnchor="middle" fontSize="10" fill="var(--color-text-secondary)">
          Control Mix
        </text>
        {/* Alpha value */}
        <text x={cx} y={cy + 8} textAnchor="middle" fontSize="14" fontWeight="bold" fill="white"
              fontFamily="JetBrains Mono, monospace">
          {(alphaNorm * 100).toFixed(0)}% RL
        </text>
      </svg>

      {/* Legend */}
      <div className="flex gap-6 text-xs">
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 rounded-full bg-purple-500" />
          <span className="text-slate-400">RL (α = {alphaNorm.toFixed(2)})</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-3 h-3 rounded-full bg-blue-500" />
          <span className="text-slate-400">CTC (β = {betaNorm.toFixed(2)})</span>
        </div>
      </div>

      {/* Blending equation */}
      <div className="text-[10px] text-slate-500 mono text-center">
        τ = {alphaNorm.toFixed(2)}·τ<sub>RL</sub> + {betaNorm.toFixed(2)}·τ<sub>CTC</sub>
      </div>
    </div>
  )
}
