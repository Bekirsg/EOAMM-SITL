/**
 * Dashboard.tsx — Main dashboard layout with Engineer/Student view toggle.
 *
 * FIX: Changed root div from "h-screen" to "h-full".
 *
 * REASON: App.tsx owns the h-screen boundary. Dashboard fills whatever
 * height its parent (App) provides. Using h-screen here created a second,
 * nested 100vh container — the browser sums them causing scroll overflow.
 */
 
import React from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { EngineerView } from './EngineerView'
import { StudentView } from './StudentView'
import { useRosStore } from '@/store/rosStore'
import type { DashboardView } from '@/types/ros'
 
const RobotIcon = () => (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="3" y="11" width="18" height="10" rx="2" />
    <circle cx="12" cy="6" r="3" />
    <line x1="12" y1="9" x2="12" y2="11" />
    <circle cx="8" cy="16" r="1" fill="currentColor" />
    <circle cx="16" cy="16" r="1" fill="currentColor" />
    <line x1="1" y1="15" x2="3" y2="15" />
    <line x1="21" y1="15" x2="23" y2="15" />
  </svg>
)
 
export function Dashboard() {
  const activeView       = useRosStore((s) => s.activeView)
  const setActiveView    = useRosStore((s) => s.setActiveView)
  const connectionStatus = useRosStore((s) => s.connectionStatus)
 
  const handleViewChange = (value: string) => {
    setActiveView(value as DashboardView)
  }
 
  return (
    // FIX: h-full (not h-screen). App.tsx provides the h-screen boundary.
    // flex flex-col so header + tabs share the full height without overflow.
    <div className="flex flex-col h-full w-full overflow-hidden">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <header
        className="flex-shrink-0 flex items-center justify-between px-5 py-3 border-b"
        style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-surface)' }}
      >
        <div className="flex items-center gap-3">
          <div className="text-blue-400"><RobotIcon /></div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-white leading-none">
              EOAMM-SITL
            </h1>
            <p className="text-[10px] text-slate-400 font-medium tracking-wide leading-none mt-0.5">
              Energy-Optimized Autonomous Mobile Manipulator
            </p>
          </div>
        </div>
 
        <div className="flex items-center gap-2">
          <div className={`status-dot ${connectionStatus}`} />
          <span className="text-xs font-medium text-slate-400">
            {connectionStatus === 'connected'    ? 'ROS Connected'   :
             connectionStatus === 'reconnecting' ? 'Reconnecting...' :
             'ROS Offline'}
          </span>
        </div>
      </header>
 
      {/* ── View tabs ────────────────────────────────────────────────── */}
      {/* flex-1 min-h-0: Tabs.Root takes all remaining height after header */}
      <Tabs.Root
        value={activeView}
        onValueChange={handleViewChange}
        className="flex flex-col flex-1 min-h-0"
      >
        <Tabs.List
          className="flex-shrink-0 flex border-b px-4 gap-1"
          style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-surface)' }}
        >
          <DashboardTab
            value="engineer"
            label="🔬 Engineer View"
            description="Dense metrics — Jacobians, torques, RL internals"
          />
          <DashboardTab
            value="student"
            label="🎓 Student View"
            description="Interactive learning — plain-language explanations"
          />
        </Tabs.List>
 
        {/* flex-1 min-h-0: Content fills remaining space, doesn't overflow */}
        <Tabs.Content value="engineer" className="flex-1 min-h-0 focus:outline-none">
          <EngineerView />
        </Tabs.Content>
 
        <Tabs.Content value="student" className="flex-1 min-h-0 focus:outline-none">
          <StudentView />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  )
}
 
// ── Tab trigger component ────────────────────────────────────────────────
function DashboardTab({
  value, label, description,
}: { value: string; label: string; description: string }) {
  return (
    <Tabs.Trigger
      value={value}
      className="
        flex flex-col items-start py-2 px-4 text-sm font-medium
        border-b-2 border-transparent
        text-slate-400 hover:text-slate-200
        data-[state=active]:border-blue-400
        data-[state=active]:text-blue-300
        transition-colors duration-150 cursor-pointer select-none
        outline-none min-w-0
      "
    >
      <span>{label}</span>
      <span className="text-[10px] text-slate-500 font-normal">{description}</span>
    </Tabs.Trigger>
  )
}