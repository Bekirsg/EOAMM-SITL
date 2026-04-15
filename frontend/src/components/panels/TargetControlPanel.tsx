/**
 * TargetControlPanel.tsx — Target position command panel.
 *
 * Publishes geometry_msgs/msg/PoseStamped to /target_pose via rosbridge.
 * Provides:
 *   - Random Target button (generates reachable workspace point)
 *   - Return to Home button
 *   - XYZ sliders for fine-grained target placement
 *   - Current target readout
 *
 * FIX: Message type updated from 'geometry_msgs/PoseStamped' to
 *      'geometry_msgs/msg/PoseStamped' for ROS 2 rosbridge_server.
 */

import React, { useState, useCallback } from 'react'
import { publishMessage } from '@/services/rosbridge'
import { useRosStore } from '@/store/rosStore'

export function TargetControlPanel() {
  const targetPose = useRosStore((s) => s.targetPose)
  const setTargetPose = useRosStore((s) => s.setTargetPose)
  const [showSliders, setShowSliders] = useState(false)

  const publishTarget = useCallback((x: number, y: number, z: number) => {
    publishMessage('/target_pose', 'geometry_msgs/msg/PoseStamped', {
      header: { frame_id: 'world', stamp: { sec: 0, nanosec: 0 } },
      pose: {
        position: { x, y, z },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      },
    })
    setTargetPose([x, y, z])
  }, [setTargetPose])

  const handleRandomTarget = () => {
    const x = 0.3 + (Math.random() * 0.4)
    const y = -0.4 + (Math.random() * 0.8)
    const z = 0.2 + (Math.random() * 0.5)
    publishTarget(x, y, z)
  }

  const handleHomeTarget = () => {
    publishTarget(0.5, 0.0, 0.5)
  }

  const handleSliderChange = (axis: 0 | 1 | 2, value: number) => {
    const newPose: [number, number, number] = [...targetPose]
    newPose[axis] = value
    publishTarget(newPose[0], newPose[1], newPose[2])
  }

  return (
    <div className="flex items-center gap-2 border-l border-slate-700 pl-4 ml-2 relative">
      <span className="text-slate-500 font-semibold mr-1 uppercase tracking-wide text-[10px]">
        Target
      </span>

      {/* Current target readout */}
      <span className="text-[10px] mono text-cyan-400 mr-1">
        ({targetPose[0].toFixed(2)}, {targetPose[1].toFixed(2)}, {targetPose[2].toFixed(2)})
      </span>

      <button
        type="button"
        onClick={handleRandomTarget}
        className="px-3 py-1 bg-cyan-900/40 hover:bg-cyan-800 border border-cyan-800/50 hover:border-cyan-500 text-cyan-300 rounded transition duration-200 uppercase tracking-widest text-[10px] font-bold"
      >
        Random
      </button>
      <button
        type="button"
        onClick={handleHomeTarget}
        className="px-3 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-slate-500 text-slate-300 rounded transition duration-200 uppercase tracking-widest text-[10px] font-bold"
      >
        Home
      </button>
      <button
        type="button"
        onClick={() => setShowSliders((s) => !s)}
        className="px-2 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-slate-500 text-slate-400 rounded transition duration-200 text-[10px] font-bold"
        title="Toggle XYZ sliders"
      >
        {showSliders ? '▲' : '▼'}
      </button>

      {/* XYZ sliders — dropdown panel */}
      {showSliders && (
        <div
          className="absolute top-full right-0 mt-2 z-50 p-3 rounded-xl border shadow-2xl"
          style={{ background: 'var(--color-bg-elevated)', borderColor: 'var(--color-border)', width: '260px' }}
        >
          <div className="text-[10px] text-slate-500 uppercase tracking-wide mb-2 font-semibold">
            Fine Target Control (meters)
          </div>
          {(['X', 'Y', 'Z'] as const).map((axis, i) => {
            const min = axis === 'Y' ? -0.6 : 0.1
            const max = axis === 'Y' ? 0.6 : 0.8
            return (
              <div key={axis} className="flex items-center gap-2 mb-1.5">
                <span className="text-[10px] font-semibold mono w-4" style={{ color: ['#ef4444', '#10b981', '#3b82f6'][i] }}>
                  {axis}
                </span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={0.01}
                  value={targetPose[i]}
                  onChange={(e) => handleSliderChange(i as 0 | 1 | 2, parseFloat(e.target.value))}
                  className="flex-1 h-1 accent-cyan-500 cursor-pointer"
                  style={{ accentColor: ['#ef4444', '#10b981', '#3b82f6'][i] }}
                />
                <span className="text-[10px] mono text-slate-400 w-10 text-right">
                  {targetPose[i].toFixed(2)}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
