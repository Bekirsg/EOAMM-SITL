/**
 * StudentView.tsx — Educational simplified dashboard.
 *
 * FIX: Pass explicit height prop to RobotViewer3D.
 *
 * REASON: The viewer card is 340px total. Panel header is 40px.
 * h-[calc(100%-40px)] gives 300px to the viewer container. RobotViewer3D
 * used to default to height=360, overflowing its container (glass-card
 * had overflow:hidden but this caused visual clipping). Now we pass 292px
 * (300px - 8px for border/padding) so the Canvas gets the right size.
 */
 
import React from 'react'
import { RobotViewer3D } from '@/components/panels/RobotViewer3D'
import { ModeSelector } from '@/components/panels/ModeSelector'
import { RewardWeightPanel } from '@/components/panels/RewardWeightPanel'
import { EnergyGauge } from '@/components/panels/EnergyGauge'
import { FormulaExplainer } from '@/components/education/FormulaExplainer'
import { ClaudeAssistant } from '@/components/ai/ClaudeAssistant'
import { useClaudeAssistant } from '@/hooks/useClaudeAssistant'
import { useRosStore } from '@/store/rosStore'
 
// Height computation for the robot viewer in StudentView:
// Card total = 340px, header = 40px → content = 300px → viewer = 292px (margin)
const STUDENT_VIEWER_H = 292
 
export function StudentView() {
  const { behaviorCard } = useClaudeAssistant()
  const trackingError    = useRosStore((s) => s.trackingError)
 
  const pos = trackingError?.pose.position ?? { x: 0, y: 0, z: 0 }
  const errorNorm = Math.sqrt(pos.x ** 2 + pos.y ** 2 + pos.z ** 2)
 
  return (
    <div className="h-full overflow-y-auto overflow-x-hidden p-4">
      {/* ── Title strip ─────────────────────────────────────────── */}
      <div className="text-center mb-6">
        <h2 className="text-xl font-bold text-white">🤖 What is the Robot Doing?</h2>
        <p className="text-sm text-slate-400 mt-1">
          Adjust the sliders to change robot behavior — watch it respond in real time
        </p>
      </div>
 
      {/* ── Behavior card (Claude generated) ───────────────────── */}
      <div
        className="glass-card p-4 mb-4 rounded-xl border"
        style={{ borderColor: 'rgba(168,85,247,0.3)', background: 'rgba(168,85,247,0.05)' }}
      >
        <div className="flex items-center gap-2 mb-2">
          <span className="text-purple-400 text-sm font-semibold">🧠 AI Behavior Summary</span>
          <div className="w-2 h-2 rounded-full bg-purple-400 animate-pulse" />
        </div>
        <p className="text-sm text-slate-300 leading-relaxed">{behaviorCard}</p>
      </div>
 
      {/* ── Main grid ──────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
 
        {/* Robot viewer — fixed total card height so viewer height is predictable */}
        <div
          className="glass-card overflow-hidden lg:col-span-2 xl:col-span-1"
          style={{ height: '340px' }}
        >
          <div className="panel-header">
            <span className="text-blue-400">●</span> Robot Live View
          </div>
          {/* FIX: Pass height={STUDENT_VIEWER_H} so Canvas gets concrete px */}
          <RobotViewer3D colorByEnergy height={STUDENT_VIEWER_H} />
        </div>
 
        {/* Mode selector + weight sliders */}
        <div className="flex flex-col gap-4">
          <div className="glass-card p-4">
            <h3 className="text-sm font-semibold text-slate-300 mb-3">⚡ Control Mode</h3>
            <ModeSelector />
          </div>
          <div className="glass-card p-4">
            <h3 className="text-sm font-semibold text-slate-300 mb-3">🎛 Reward Weights</h3>
            <RewardWeightPanel />
          </div>
        </div>
 
        {/* Energy + tracking accuracy */}
        <div className="flex flex-col gap-4">
          <div className="glass-card p-4">
            <h3 className="text-sm font-semibold text-slate-300 mb-3">🔋 Energy Monitor</h3>
            <EnergyGauge studentMode />
          </div>
 
          <div
            className="glass-card p-4 border"
            style={{
              borderColor: errorNorm > 0.05 ? 'rgba(239,68,68,0.4)' : 'rgba(16,185,129,0.4)',
            }}
          >
            <h3 className="text-sm font-semibold text-slate-300 mb-3">🎯 Tracking Accuracy</h3>
            <div
              className="text-3xl font-bold mono text-center mb-1"
              style={{ color: errorNorm > 0.05 ? '#ef4444' : '#10b981' }}
            >
              {(errorNorm * 100).toFixed(1)}
              <span className="text-base font-normal text-slate-400 ml-1">cm</span>
            </div>
            <div className="text-xs text-center text-slate-500">
              {errorNorm < 0.02 ? '✅ Excellent tracking' :
               errorNorm < 0.05 ? '⚡ Good tracking' :
               '⚠ High tracking error'}
            </div>
            <div className="mt-2 bg-slate-800 rounded-full h-1.5 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.min(100, errorNorm / 0.1 * 100)}%`,
                  background: errorNorm > 0.05 ? '#ef4444' : '#10b981',
                }}
              />
            </div>
          </div>
        </div>
 
        {/* Formula explainer */}
        <div className="glass-card p-4 lg:col-span-2 xl:col-span-3">
          <FormulaExplainer />
        </div>
 
        {/* Claude chat */}
        <div className="glass-card lg:col-span-2 xl:col-span-3" style={{ height: '280px' }}>
          <div className="panel-header">
            <span className="text-pink-400">●</span> Ask the AI Assistant
          </div>
          <div className="h-[calc(100%-40px)]">
            <ClaudeAssistant />
          </div>
        </div>
      </div>
    </div>
  )
}