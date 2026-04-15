/**
 * LogInterpreter.tsx — Auto-summarize /rosout log stream via Claude.
 *
 * Shows the last 10 log lines and the Claude-generated summary.
 * Auto-Log Mode: sends to Claude every 30s (triggered by useClaudeAssistant hook).
 */

import React from 'react'
import { useRosStore } from '@/store/rosStore'
import { useClaudeAssistant } from '@/hooks/useClaudeAssistant'

export function LogInterpreter() {
  const logLines    = useRosStore((s) => s.logLines)
  const { behaviorCard } = useClaudeAssistant()

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* AI summary */}
      <div
        className="px-3 py-2 rounded-lg border text-xs leading-relaxed"
        style={{
          background: 'rgba(168,85,247,0.08)',
          borderColor: 'rgba(168,85,247,0.3)',
          color: 'var(--color-text-primary)',
        }}
      >
        <div className="flex items-center gap-1.5 mb-1.5 text-purple-400 font-semibold">
          <span>✦</span>
          <span>AI Interpretation</span>
          <div className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-pulse ml-1" />
        </div>
        {behaviorCard}
      </div>

      {/* Raw log lines */}
      <div className="flex-1 overflow-y-auto">
        <div className="text-[10px] text-slate-600 font-medium mb-1 uppercase tracking-wide">
          /rosout — last {logLines.length} lines
        </div>
        <div className="space-y-0.5">
          {logLines.length === 0 ? (
            <div className="text-slate-600 text-xs">No log messages yet…</div>
          ) : (
            logLines.map((line, i) => (
              <div
                key={i}
                className="text-[10px] mono px-2 py-0.5 rounded"
                style={{
                  background: i % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.02)',
                  color: line.includes('WARN') ? '#f59e0b'
                       : line.includes('ERROR') ? '#ef4444'
                       : 'var(--color-text-muted)',
                }}
              >
                {line}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
