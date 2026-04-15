/**
 * FormulaExplainer.tsx — Interactive formula display with KaTeX rendering.
 *
 * Displays the active reward function and key equations from the spec.
 * Clicking any symbol triggers Claude to explain it with current numerical value.
 * Implements Section 12.1 symbol table + Section 8.2 Formula Explainer trigger mode.
 */

import React, { useState } from 'react'
import { InlineMath, BlockMath } from 'react-katex'
import 'katex/dist/katex.min.css'
import { useClaudeAssistant } from '@/hooks/useClaudeAssistant'
import { useRosStore } from '@/store/rosStore'
import { isApiKeyConfigured } from '@/services/claudeApi'

// ── Symbol definitions (from Section 12.1) ────────────────────────────────
interface SymbolDef {
  symbol: string;
  latex: string;
  plainLanguage: string;
  physicalIntuition: string;
  getValue: (state: ReturnType<typeof useRosStore.getState>) => string;
}

const SYMBOL_TABLE: SymbolDef[] = [
  {
    symbol: 'M',
    latex: '\\mathbf{M}(\\mathbf{q})',
    plainLanguage: 'Resistance to movement',
    physicalIntuition: 'Like the mass of a car — heavier = harder to accelerate',
    getValue: () => 'n×n matrix (computed numerically)',
  },
  {
    symbol: 'C',
    latex: '\\mathbf{C}(\\mathbf{q},\\dot{\\mathbf{q}})\\dot{\\mathbf{q}}',
    plainLanguage: 'Gyroscopic & centrifugal forces',
    physicalIntuition: 'The force that pushes you outward on a carousel',
    getValue: () => 'velocity-dependent coupling torques',
  },
  {
    symbol: 'G',
    latex: '\\mathbf{G}(\\mathbf{q})',
    plainLanguage: "Gravity's pull on each joint",
    physicalIntuition: 'How much torque just to hold the arm up against gravity',
    getValue: () => 'gravity compensation torques (N·m)',
  },
  {
    symbol: 'tau',
    latex: '\\boldsymbol{\\tau}',
    plainLanguage: 'Motor commands',
    physicalIntuition: 'How hard each motor pushes — the actual control output',
    getValue: (s) => {
      const torques = s.jointState?.effort ?? []
      return torques.length > 0
        ? `[${torques.slice(0, 6).map((t) => t.toFixed(1)).join(', ')}] N·m`
        : 'N/A'
    },
  },
  {
    symbol: 'det_J',
    latex: '\\det(\\mathbf{J}\\mathbf{J}^T)',
    plainLanguage: 'Reachability score',
    physicalIntuition: 'Zero = robot is stuck in a bad pose (singularity)',
    getValue: (s) => (s.jacobianMetrics?.det_jjt ?? 0).toExponential(3),
  },
  {
    symbol: 'w_q',
    latex: 'w(\\mathbf{q}) = \\sqrt{\\det(\\mathbf{J}\\mathbf{J}^T)}',
    plainLanguage: 'Dexterity score',
    physicalIntuition: 'How freely the arm can move from current pose',
    getValue: (s) => (s.jacobianMetrics?.manipulability ?? 0).toFixed(4),
  },
  {
    symbol: 'R_t',
    latex: 'R_t',
    plainLanguage: 'Report card for the AI',
    physicalIntuition: 'How well the robot did on this step — higher is better',
    getValue: (s) => (s.rlDiagnostics?.reward ?? 0).toFixed(4),
  },
  {
    symbol: 'alpha',
    latex: '\\alpha',
    plainLanguage: 'RL dominance weight',
    physicalIntuition: 'How much the neural network controls vs the math equations',
    getValue: (s) => (s.rlDiagnostics?.alpha ?? 0).toFixed(3),
  },
]

// ── TooltipPopup ─────────────────────────────────────────────────────────
interface TooltipPopupProps {
  symbolDef: SymbolDef;
  explanation: string | null;
  isLoading: boolean;
  apiKeyMissing: boolean;
  onClose: () => void;
}

function TooltipPopup({ symbolDef, explanation, isLoading, apiKeyMissing, onClose }: TooltipPopupProps) {
  return (
    <div
      className="absolute z-50 bottom-full left-0 mb-2 w-72 rounded-xl border shadow-2xl p-4 animate-fade-in"
      style={{
        background: 'var(--color-bg-elevated)',
        borderColor: 'rgba(59,130,246,0.4)',
      }}
    >
      <button
        onClick={onClose}
        className="absolute top-2 right-2 text-slate-500 hover:text-white text-lg leading-none"
      >
        ×
      </button>

      <div className="text-blue-400 font-semibold mb-1 text-sm">{symbolDef.plainLanguage}</div>
      <div className="text-xs text-slate-400 mb-2 italic">"{symbolDef.physicalIntuition}"</div>

      <div
        className="text-xs px-2 py-1 rounded mono mb-3"
        style={{ background: 'var(--color-bg-card)', color: '#06b6d4' }}
      >
        Current value: {symbolDef.getValue(useRosStore.getState())}
      </div>

      {apiKeyMissing ? (
        <div
          className="text-xs px-2 py-1.5 rounded-lg border flex items-center gap-1.5"
          style={{ background: 'rgba(245,158,11,0.08)', borderColor: 'rgba(245,158,11,0.3)', color: '#f59e0b' }}
        >
          🔑 <span>Add <code className="mono text-[10px]">VITE_ANTHROPIC_API_KEY</code> to .env for AI explanations</span>
        </div>
      ) : isLoading ? (
        <div className="text-xs text-purple-400 animate-pulse">
          ✦ Claude is explaining…
        </div>
      ) : explanation !== null ? (
        <div className="text-xs text-slate-300 leading-relaxed border-t pt-2"
             style={{ borderColor: 'var(--color-border)' }}>
          {explanation}
        </div>
      ) : null}
    </div>
  )
}

// ── Symbol chip ───────────────────────────────────────────────────────────
interface SymbolChipProps {
  def: SymbolDef;
  onExplain: (def: SymbolDef) => void;
  activeSymbol: string | null;
  explanation: string | null;
  isLoading: boolean;
  apiKeyMissing: boolean;
  onClose: () => void;
}

function SymbolChip({ def, onExplain, activeSymbol, explanation, isLoading, apiKeyMissing, onClose }: SymbolChipProps) {
  const isActive = activeSymbol === def.symbol

  return (
    <div className="relative inline-block">
      <button
        id={`symbol-${def.symbol}`}
        onClick={() => onExplain(def)}
        title={def.plainLanguage}
        className="px-2 py-1 rounded-lg border text-sm transition-all cursor-pointer hover:scale-105
                   active:scale-95"
        style={{
          background: isActive ? 'rgba(59,130,246,0.15)' : 'transparent',
          borderColor: isActive ? 'rgba(59,130,246,0.5)' : 'var(--color-border)',
        }}
      >
        <InlineMath math={def.latex} />
      </button>
      {isActive && (
        <TooltipPopup
          symbolDef={def}
          explanation={explanation}
          isLoading={isLoading}
          apiKeyMissing={apiKeyMissing}
          onClose={onClose}
        />
      )}
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────
export function FormulaExplainer() {
  const { explainSymbol } = useClaudeAssistant()
  const [activeSymbol, setActiveSymbol] = useState<string | null>(null)
  const [explanation, setExplanation]   = useState<string | null>(null)
  const [isLoading, setIsLoading]       = useState(false)
  const apiKeyMissing = !isApiKeyConfigured()

  const handleExplain = async (def: SymbolDef) => {
    if (activeSymbol === def.symbol) {
      setActiveSymbol(null)
      setExplanation(null)
      return
    }
    setActiveSymbol(def.symbol)
    setExplanation(null)

    // If API key is missing, show the local info only (no API call)
    if (apiKeyMissing) {
      return
    }

    setIsLoading(true)
    const currentValue = def.getValue(useRosStore.getState())
    const result = await explainSymbol(def.symbol, def.plainLanguage, currentValue)
    setExplanation(result)
    setIsLoading(false)
  }

  const closeTooltip = () => {
    setActiveSymbol(null)
    setExplanation(null)
  }

  return (
    <div>
      <div className="flex items-center gap-2 mb-3">
        <span className="text-sm font-semibold text-slate-300">📐 Key Equations</span>
        <span className="text-[10px] text-slate-500">Click any symbol for an explanation</span>
      </div>

      {/* Reward function */}
      <div
        className="p-3 rounded-xl border mb-4 overflow-x-auto"
        style={{ background: 'var(--color-bg-card)', borderColor: 'var(--color-border)' }}
      >
        <div className="text-[10px] text-slate-500 mb-2 uppercase tracking-wide">
          Multi-Objective Reward Function (Section 4.6)
        </div>
        <BlockMath
          math={String.raw`R_t = -\bigl(w_1\|\mathbf{e}\|^2 + w_2\|\boldsymbol{\tau}\|^2 + w_3\|\Delta\boldsymbol{\tau}\|^2 + w_4 \cdot \mathbf{1}_{collision}\bigr) + w_5 \cdot w(\mathbf{q})`}
        />
      </div>

      {/* Symbol chips */}
      <div className="flex flex-wrap gap-2">
        {SYMBOL_TABLE.map((def) => (
          <SymbolChip
            key={def.symbol}
            def={def}
            onExplain={(d) => void handleExplain(d)}
            activeSymbol={activeSymbol}
            explanation={explanation}
            isLoading={isLoading}
            apiKeyMissing={apiKeyMissing}
            onClose={closeTooltip}
          />
        ))}
      </div>

      {/* Manipulator equation */}
      <div
        className="p-3 rounded-xl border mt-4 overflow-x-auto"
        style={{ background: 'var(--color-bg-card)', borderColor: 'var(--color-border)' }}
      >
        <div className="text-[10px] text-slate-500 mb-2 uppercase tracking-wide">
          Euler-Lagrange Dynamics (Section 4.1)
        </div>
        <BlockMath math={String.raw`\mathbf{M}(\mathbf{q})\ddot{\mathbf{q}} + \mathbf{C}(\mathbf{q},\dot{\mathbf{q}})\dot{\mathbf{q}} + \mathbf{G}(\mathbf{q}) = \boldsymbol{\tau}`} />
      </div>
    </div>
  )
}
