/**
 * PhysicsTooltip.tsx — Hover tooltip for physics term explanations.
 *
 * Wraps any children in a Radix UI Tooltip with plain-language physics
 * explanation. Used throughout the dashboard for educational annotations.
 */

import React from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'

interface PhysicsTooltipProps {
  term: string;
  latex?: string;
  explanation: string;
  children: React.ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
}

export function PhysicsTooltip({
  explanation,
  children,
  side = 'top',
}: PhysicsTooltipProps) {
  return (
    <Tooltip.Provider delayDuration={200}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <span className="cursor-help underline decoration-dotted decoration-slate-500">
            {children}
          </span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side={side}
            sideOffset={6}
            className="px-3 py-2 rounded-lg text-xs max-w-xs shadow-2xl z-[9999] animate-fade-in"
            style={{
              background: 'var(--color-bg-elevated)',
              border: '1px solid rgba(59,130,246,0.4)',
              color: 'var(--color-text-primary)',
            }}
          >
            {explanation}
            <Tooltip.Arrow style={{ fill: 'var(--color-bg-elevated)' }} />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}
