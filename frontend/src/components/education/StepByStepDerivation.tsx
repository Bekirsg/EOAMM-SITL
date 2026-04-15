/**
 * StepByStepDerivation.tsx — Collapsible educational derivation panels.
 *
 * Per Section 12.2: expandable sections with step-by-step math derivations.
 * Topics:
 *   1. Why do we need M(q)?
 *   2. How does the Jacobian work?
 *   3. Why SAC instead of Q-learning?
 *   4. What is fuzzy logic really doing?
 */

import React, { useState } from 'react'
import { BlockMath, InlineMath } from 'react-katex'
import 'katex/dist/katex.min.css'

interface DerivationPanelProps {
  id: string;
  title: string;
  icon: string;
  children: React.ReactNode;
}

function DerivationPanel({ id, title, icon, children }: DerivationPanelProps) {
  const [open, setOpen] = useState(false)

  return (
    <div
      id={`derivation-${id}`}
      className="border rounded-xl overflow-hidden transition-all duration-300"
      style={{ borderColor: open ? 'rgba(59,130,246,0.4)' : 'var(--color-border)' }}
    >
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-white/5
                   transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <span className="text-lg">{icon}</span>
          <span className="text-sm font-semibold text-slate-200">{title}</span>
        </div>
        <span
          className="text-slate-400 text-lg transition-transform duration-300"
          style={{ transform: open ? 'rotate(90deg)' : 'rotate(0deg)' }}
        >
          ›
        </span>
      </button>

      {open && (
        <div
          className="px-5 py-4 text-sm text-slate-300 leading-relaxed border-t space-y-4 animate-fade-in"
          style={{ borderColor: 'var(--color-border)' }}
        >
          {children}
        </div>
      )}
    </div>
  )
}

export function StepByStepDerivation() {
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-bold text-slate-200 mb-4">
        📚 Learn the Math — Step by Step
      </h3>

      {/* 1. Why M(q) */}
      <DerivationPanel id="mass-matrix" title='Why do we need M(q)?' icon="⚙️">
        <p>
          Newton's 2nd Law says <InlineMath math="F = ma" /> for a single mass.
          For a robot arm, every joint has a different "effective mass" depending on the arm's pose.
        </p>
        <p className="text-slate-400">Step 1 — Newton for a particle:</p>
        <BlockMath math="F = m\ddot{x}" />
        <p className="text-slate-400">Step 2 — Generalize to N joints via Lagrangian mechanics:</p>
        <BlockMath math={"\\frac{d}{dt}\\frac{\\partial L}{\\partial \\dot{q}_i} - \\frac{\\partial L}{\\partial q_i} = \\tau_i"} />
        <p className="text-slate-400">Step 3 — Expand to get the manipulator equation:</p>
        <BlockMath math={"\\mathbf{M}(\\mathbf{q})\\ddot{\\mathbf{q}} + \\mathbf{C}\\dot{\\mathbf{q}} + \\mathbf{G} = \\boldsymbol{\\tau}"} />
        <p>
          <strong className="text-blue-400">M(q)</strong> captures how the arm's moment of inertia changes with pose.
          It's a 6×6 matrix — like a generalized mass for the whole arm.
        </p>
      </DerivationPanel>

      {/* 2. Jacobian */}
      <DerivationPanel id="jacobian" title="How does the Jacobian work?" icon="📐">
        <p>
          The Jacobian <InlineMath math="\mathbf{J}(\mathbf{q})" /> answers:
          "If I move joint <InlineMath math="i" /> by a tiny amount, how does the end-effector move?"
        </p>
        <BlockMath math={"\\dot{\\mathbf{x}} = \\mathbf{J}(\\mathbf{q})\\dot{\\mathbf{q}}"} />
        <p className="text-slate-400">For a 2-link planar arm example:</p>
        <BlockMath math={"\\mathbf{J} = \\begin{bmatrix} -l_1 s_1 - l_2 s_{12} & -l_2 s_{12} \\\\ l_1 c_1 + l_2 c_{12} & l_2 c_{12} \\end{bmatrix}"} />
        <p>
          When <InlineMath math="\det(\mathbf{J}) \to 0" />, the arm loses a degree of freedom — this is a
          <strong className="text-amber-400"> singularity</strong>. The robot can't move in some directions.
        </p>
      </DerivationPanel>

      {/* 3. SAC vs Q-learning */}
      <DerivationPanel id="sac-vs-qlearning" title="Why SAC instead of Q-learning?" icon="🧠">
        <p>
          Q-learning works for <strong className="text-blue-400">discrete</strong> actions (move left/right).
          But our robot has 6 joints with <strong className="text-green-400">continuous</strong> torque outputs.
        </p>
        <p className="text-slate-400">SAC maximizes both reward AND entropy:</p>
        <BlockMath math={"J(\\pi) = \\mathbb{E}\\left[\\sum_t r_t + \\alpha_{ent}\\mathcal{H}(\\pi(\\cdot|s_t))\\right]"} />
        <p>
          The entropy term <InlineMath math="\mathcal{H}" /> keeps the policy exploratory and prevents premature convergence.
          SAC is also <strong className="text-purple-400">off-policy</strong> — it learns efficiently from replayed experiences.
        </p>
      </DerivationPanel>

      {/* 4. Fuzzy logic */}
      <DerivationPanel id="fuzzy-logic" title="What is fuzzy logic really doing?" icon="🔀">
        <p>
          Classical logic says something is either TRUE or FALSE.
          Fuzzy logic says error can be "a little LOW" and "somewhat MEDIUM" at the same time.
        </p>
        <p className="text-slate-400">Membership functions turn numbers into linguistic degrees:</p>
        <div className="font-mono text-xs bg-black/30 rounded p-3 leading-relaxed">
          {`error = 0.35 →
  μ_low(0.35)    = 0.0
  μ_medium(0.35) = 0.75
  μ_high(0.35)   = 0.0`}
        </div>
        <p className="text-slate-400">Rules fire with these degrees:</p>
        <div className="font-mono text-xs bg-black/30 rounded p-3 leading-relaxed">
          {`IF error=MEDIUM AND ė=STABLE → α=MEDIUM  (0.75 strength)`}
        </div>
        <p>
          COG defuzzification combines all active rule outputs into a single
          crisp number via <InlineMath math="\alpha = \int \mu(\alpha)\cdot\alpha\,d\alpha \;/\; \int \mu(\alpha)\,d\alpha" />.
        </p>
      </DerivationPanel>
    </div>
  )
}
