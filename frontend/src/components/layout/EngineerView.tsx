/**
 * EngineerView.tsx — Dense 6-panel engineering dashboard.
 *
 * ROOT CAUSE OF "EVERYTHING SCROLLS TO INFINITY":
 *   gridTemplateRows: 'minmax(200px, 1fr)' inside overflow-y-auto.
 *
 * WHY fr IS BROKEN IN SCROLLABLE CONTAINERS:
 *   CSS fr units distribute AVAILABLE space in a grid container.
 *   "Available space" is determined by the container's height.
 *   When a container has overflow-y: auto, its height can grow unbounded —
 *   the browser reports available space as ∞.
 *   1fr in an ∞-height container = ∞px per row.
 *   Three rows × ∞ = ∞ page height → everything "scrolls forever."
 *
 * FIX: Replace fr units with explicit pixel heights for all rows.
 *   The grid becomes a predictable total height (~950px), which scrolls
 *   comfortably inside the overflow-y-auto container.
 *
 * ALSO: Pass explicit height prop to RobotViewer3D (spans 2 rows).
 *   Computed as: row1 + gap + row2 - header - inner-padding
 *   = 300 + 16 + 280 - 40 - 16 = 540px
 */
 
import React from 'react'
import { RobotViewer3D } from '@/components/panels/RobotViewer3D'
import { TorquePlot } from '@/components/panels/TorquePlot'
import { ErrorCurvePlot } from '@/components/panels/ErrorCurvePlot'
import { JacobianPanel } from '@/components/panels/JacobianPanel'
import { EnergyGauge } from '@/components/panels/EnergyGauge'
import { ControlBlendIndicator } from '@/components/panels/ControlBlendIndicator'
import { ClaudeAssistant } from '@/components/ai/ClaudeAssistant'
import { TargetControlPanel } from '@/components/panels/TargetControlPanel'
import { useRosStore } from '@/store/rosStore'
 
// ── Grid row heights — must be explicit px values (no fr, no minmax with fr)
const ROW_1_H = 300   // Torque + Error plots (px)
const ROW_2_H = 280   // Jacobian + Control Blend (px)
const ROW_3_H = 260   // Energy Monitor + Claude (px)
const GAP     = 16    // gap-4 = 1rem = 16px
 
// Height available inside the 3D viewer panel (spans rows 1 & 2):
// Total cell height = ROW_1_H + GAP + ROW_2_H = 596px
// Subtract panel header (40px) + inner padding top/bottom (8px) = 548px
const VIEWER_H = ROW_1_H + GAP + ROW_2_H - 40 - 8  // = 548
 
export function EngineerView() {
  const rlDiag     = useRosStore((s) => s.rlDiagnostics)
  const jacMetrics = useRosStore((s) => s.jacobianMetrics)
  const engineError = useRosStore((s) => s.engineError)

  return (
    // overflow-y-auto: vertical scroll when content is taller than viewport.
    // overflow-x-hidden: no horizontal scroll bar ever.
    <div className="h-full overflow-y-auto overflow-x-hidden p-4 relative">
      
      {/* ── CRITICAL ERROR TOASTER ─────────────────────────────── */}
      {engineError && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-red-600/90 backdrop-blur-sm text-white px-8 py-4 rounded-xl shadow-[0_0_40px_rgba(220,38,38,0.6)] animate-pulse font-bold border-2 border-red-400 flex items-center gap-3">
          <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <span className="text-lg tracking-wide uppercase shadow-sm">{engineError}</span>
        </div>
      )}
 
      {/* ── Info strip ─────────────────────────────────────────────── */}
      <div
        className="flex flex-wrap items-center gap-4 px-4 py-2 rounded-lg mb-4 text-xs border"
        style={{ background: 'var(--color-bg-elevated)', borderColor: 'var(--color-border)' }}
      >
        <MetricPill label="Algorithm"       value={rlDiag?.active_algorithm ?? 'SAC'}              accent="blue" />
        <MetricPill label="Episode"         value={String(rlDiag?.episode_number ?? 0)}             accent="cyan" />
        <MetricPill label="Total Steps"     value={String(rlDiag?.total_steps ?? 0)}               accent="purple" />
        <MetricPill
          label="w(q) Manipulability"
          value={(jacMetrics?.manipulability ?? 0).toFixed(4)}
          accent={jacMetrics?.singularity_warning ? 'amber' : 'green'}
        />
        {jacMetrics?.singularity_warning && (
          <span className="text-amber-400 font-semibold animate-pulse">
            ⚠ SINGULARITY WARNING
          </span>
        )}
        <div className="flex-1" />
        <TargetControlPanel />
      </div>
 
      {/* ── Main 6-panel grid ────────────────────────────────────────
          FIX: All rows are explicit pixel heights.
          No fr units — prevents infinite height in overflow container.
      ──────────────────────────────────────────────────────────────── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gridTemplateRows: `${ROW_1_H}px ${ROW_2_H}px ${ROW_3_H}px`,
          gap: `${GAP}px`,
        }}
      >
        {/* ── 1: 3D Robot Viewer — col 1, spans rows 1–2 ─────────── */}
        <div
          className="glass-card flex flex-col overflow-hidden"
          style={{ gridColumn: '1', gridRow: '1 / 3' }}
        >
          <div className="panel-header flex-shrink-0">
            <span className="text-blue-400">●</span> 3D Robot Viewer
          </div>
          {/* No flex-1 here — RobotViewer3D controls its own height via prop */}
          <div className="p-2">
            <RobotViewer3D height={VIEWER_H} />
          </div>
        </div>
 
        {/* ── 2: Torque Monitor ────────────────────────────────────── */}
        <div
          className="glass-card flex flex-col overflow-hidden"
          style={{ gridColumn: '2', gridRow: '1' }}
        >
          <div className="panel-header flex-shrink-0">
            <span className="text-red-400">●</span> Joint Torques τ₁–τ₆
          </div>
          {/* flex-1 min-h-0: fills remaining cell height after header */}
          <div className="flex-1 min-h-0 p-3">
            <TorquePlot />
          </div>
        </div>
 
        {/* ── 3: Tracking Error ────────────────────────────────────── */}
        <div
          className="glass-card flex flex-col overflow-hidden"
          style={{ gridColumn: '3', gridRow: '1' }}
        >
          <div className="panel-header flex-shrink-0">
            <span className="text-cyan-400">●</span> Tracking Error ‖e(t)‖
          </div>
          <div className="flex-1 min-h-0 p-3">
            <ErrorCurvePlot />
          </div>
        </div>
 
        {/* ── 4: Jacobian Panel ────────────────────────────────────── */}
        <div
          className="glass-card flex flex-col overflow-hidden"
          style={{ gridColumn: '2', gridRow: '2' }}
        >
          <div className="panel-header flex-shrink-0">
            <span className="text-purple-400">●</span> Jacobian &amp; Singularity
          </div>
          <div className="flex-1 min-h-0 p-3">
            <JacobianPanel />
          </div>
        </div>
 
        {/* ── 5: Control Blending ──────────────────────────────────── */}
        <div
          className="glass-card flex flex-col overflow-hidden"
          style={{ gridColumn: '3', gridRow: '2' }}
        >
          <div className="panel-header flex-shrink-0">
            <span className="text-amber-400">●</span> Control Blending α/β
          </div>
          <div className="flex-1 min-h-0 p-4">
            <ControlBlendIndicator />
          </div>
        </div>
 
        {/* ── 6: Energy Dashboard — cols 1–2, row 3 ───────────────── */}
        <div
          className="glass-card flex flex-col overflow-hidden"
          style={{ gridColumn: '1 / 3', gridRow: '3' }}
        >
          <div className="panel-header flex-shrink-0">
            <span className="text-green-400">●</span> Energy Monitor
          </div>
          <div className="flex-1 min-h-0 p-4">
            <EnergyGauge />
          </div>
        </div>
 
        {/* ── 7: Claude AI Assistant — col 3, row 3 ───────────────── */}
        <div
          className="glass-card flex flex-col overflow-hidden"
          style={{ gridColumn: '3', gridRow: '3' }}
        >
          <div className="panel-header flex-shrink-0">
            <span className="text-pink-400">●</span> Claude AI Assistant
          </div>
          <div className="flex-1 min-h-0">
            <ClaudeAssistant />
          </div>
        </div>
      </div>
    </div>
  )
}
 
// ── Metric pill ──────────────────────────────────────────────────────────
type AccentColor = 'blue' | 'cyan' | 'green' | 'amber' | 'red' | 'purple'
 
function MetricPill({ label, value, accent }: { label: string; value: string; accent: AccentColor }) {
  const colors: Record<AccentColor, string> = {
    blue:   'text-blue-400',
    cyan:   'text-cyan-400',
    green:  'text-green-400',
    amber:  'text-amber-400',
    red:    'text-red-400',
    purple: 'text-purple-400',
  }
  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap">
      <span className="text-slate-500">{label}:</span>
      <span className={`font-semibold mono ${colors[accent]}`}>{value}</span>
    </div>
  )
}