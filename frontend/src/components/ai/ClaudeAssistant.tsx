/**
 * ClaudeAssistant.tsx — Claude AI chat interface for EOAMM-SITL.
 *
 * Implements all three trigger modes from Section 8.2:
 *   - Auto-Log: behavior card updated every 30s (handled in useClaudeAssistant)
 *   - Manual Q&A: chat input
 *   - Formula Explainer: triggered by FormulaExplainer component
 *
 * Every message prepends the full telemetry context payload.
 *
 * FIX: Shows a persistent info banner when VITE_ANTHROPIC_API_KEY is empty,
 *      and disables the send input with a helpful tooltip.
 */

import React, { useState, useRef, useEffect } from 'react'
import { useClaudeAssistant } from '@/hooks/useClaudeAssistant'
import { isApiKeyConfigured } from '@/services/claudeApi'

export function ClaudeAssistant() {
  const { messages, isLoading, error, sendMessage } = useClaudeAssistant()
  const [inputValue, setInputValue] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef  = useRef<HTMLInputElement>(null)
  const apiKeyMissing = !isApiKeyConfigured()

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (apiKeyMissing) return
    const question = inputValue.trim()
    if (!question || isLoading) return
    setInputValue('')
    await sendMessage(question)
    inputRef.current?.focus()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSubmit(e as unknown as React.FormEvent)
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* ── API Key Warning Banner ─────────────────────────────────── */}
      {apiKeyMissing && (
        <div
          className="flex items-center gap-2 px-3 py-2 text-xs border-b"
          style={{
            background: 'rgba(245,158,11,0.06)',
            borderColor: 'rgba(245,158,11,0.25)',
            color: '#f59e0b',
          }}
        >
          <span className="text-sm">🔑</span>
          <span>
            Add <code className="mono text-[10px] px-1 py-0.5 rounded bg-black/20">VITE_ANTHROPIC_API_KEY</code> to
            your <code className="mono text-[10px]">.env</code> file to enable Claude AI.
          </span>
        </div>
      )}

      {/* ── Message history ─────────────────────────────────────────── */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-3 py-2 space-y-2"
        style={{ minHeight: 0 }}
      >
        {messages.length === 0 && (
          <div className="text-center text-slate-500 text-xs py-4">
            <div className="text-2xl mb-2">🤖</div>
            {apiKeyMissing ? (
              <>
                <div className="text-amber-500/70">Claude AI is not configured.</div>
                <div className="mt-1 text-slate-600">
                  Set <code className="mono text-[10px]">VITE_ANTHROPIC_API_KEY</code> in your .env to chat with the AI assistant.
                </div>
              </>
            ) : (
              <>
                <div>Ask anything about the robot's behavior, physics, or control theory.</div>
                <div className="mt-1 text-slate-600">
                  Tip: "Why is the manipulability low?" or "Explain the Jacobian"
                </div>
              </>
            )}
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex gap-2 animate-fade-in ${
              msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'
            }`}
          >
            {/* Avatar */}
            <div
              className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] flex-shrink-0 mt-0.5"
              style={{
                background: msg.role === 'user' ? '#3b82f6' : '#a855f7',
              }}
            >
              {msg.role === 'user' ? 'U' : '✦'}
            </div>

            {/* Bubble */}
            <div
              className="max-w-[85%] px-3 py-2 rounded-xl text-xs leading-relaxed"
              style={{
                background: msg.role === 'user'
                  ? 'rgba(59,130,246,0.15)'
                  : 'rgba(168,85,247,0.1)',
                border: `1px solid ${msg.role === 'user' ? 'rgba(59,130,246,0.3)' : 'rgba(168,85,247,0.3)'}`,
                color: 'var(--color-text-primary)',
              }}
            >
              {msg.content}
            </div>
          </div>
        ))}

        {/* Loading indicator */}
        {isLoading && (
          <div className="flex gap-2">
            <div className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] flex-shrink-0"
                 style={{ background: '#a855f7' }}>✦</div>
            <div className="px-3 py-2 rounded-xl border text-xs"
                 style={{ background: 'rgba(168,85,247,0.1)', borderColor: 'rgba(168,85,247,0.3)' }}>
              <div className="flex gap-1 items-center">
                <div className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                <div className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                <div className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                <span className="ml-1 text-purple-400">Claude is thinking...</span>
              </div>
            </div>
          </div>
        )}

        {/* Error */}
        {error !== null && (
          <div className="px-3 py-2 rounded-lg text-xs border"
               style={{ background: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.3)', color: '#ef4444' }}>
            ⚠ {error}
          </div>
        )}
      </div>

      {/* ── Input bar ───────────────────────────────────────────────── */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex items-center gap-2 px-3 py-2 border-t"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <input
          ref={inputRef}
          id="claude-input"
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={apiKeyMissing ? '🔑 API key required to chat…' : 'Ask about the robot, physics, or control theory…'}
          disabled={isLoading || apiKeyMissing}
          className="flex-1 bg-transparent text-xs outline-none placeholder:text-slate-600
                     disabled:opacity-50"
          style={{ color: 'var(--color-text-primary)' }}
        />
        <button
          id="claude-send-btn"
          type="submit"
          disabled={isLoading || !inputValue.trim() || apiKeyMissing}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all
                     disabled:opacity-40 disabled:cursor-not-allowed
                     hover:opacity-90 active:scale-95"
          style={{ background: 'linear-gradient(135deg, #a855f7, #3b82f6)', color: 'white' }}
        >
          Send
        </button>
      </form>
    </div>
  )
}
