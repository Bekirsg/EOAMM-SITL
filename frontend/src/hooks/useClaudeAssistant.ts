/**
 * useClaudeAssistant.ts — Custom hook managing Claude AI assistant interactions.
 *
 * Implements trigger modes from Section 8.2:
 *   1. Auto-Log: disabled (re-enable by uncommenting the useEffect body)
 *   2. Manual Q&A: user-triggered question
 *   3. Formula Explainer: per-symbol explanation
 */

import { useState, useEffect, useCallback, useRef } from 'react'
// FIX: "summarizeLogs" removed from import — it is no longer called (auto-log
// is disabled). Importing unused names fails with noUnusedLocals: true.
import { askClaude, explainFormula } from '@/services/claudeApi'

interface ClaudeMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

interface UseClaudeAssistantReturn {
  messages: ClaudeMessage[];
  behaviorCard: string;
  isLoading: boolean;
  error: string | null;
  sendMessage: (question: string) => Promise<void>;
  explainSymbol: (symbol: string, description: string, value: number | string) => Promise<string>;
  clearMessages: () => void;
}

// FIX: AUTO_LOG_INTERVAL_MS removed — it was declared but never referenced
// (the interval code is commented out). With noUnusedLocals: true this caused
// a compile error. Re-add it only when re-enabling auto-log.

export function useClaudeAssistant(): UseClaudeAssistantReturn {
  const [messages, setMessages]       = useState<ClaudeMessage[]>([])
  const [behaviorCard, setBehaviorCard] = useState<string>(
    'Waiting for simulation data...'
  )
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError]         = useState<string | null>(null)
  // Ref is kept so the cleanup function can safely call clearInterval if
  // auto-log is re-enabled later without further refactoring.
  const autoLogTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // ── Auto-Log Mode (disabled — uncomment body to re-enable) ───────────
  useEffect(() => {
    setBehaviorCard(
      'Auto-Log disabled to save API credits. System metrics are streaming normally.'
    )

    /*  ── Re-enable block ────────────────────────────────────────────────
    import { summarizeLogs } from '@/services/claudeApi'   // also re-add above
    const AUTO_LOG_INTERVAL_MS = 30_000

    const runAutoLog = async () => {
      try {
        const summary = await summarizeLogs()
        setBehaviorCard(summary)
      } catch {
        // Silently fail for auto-log; UI shows cached value
      }
    }

    void runAutoLog()
    autoLogTimerRef.current = setInterval(() => void runAutoLog(), AUTO_LOG_INTERVAL_MS)
    ──────────────────────────────────────────────────────────────────── */

    return () => {
      if (autoLogTimerRef.current !== null) {
        clearInterval(autoLogTimerRef.current)
      }
    }
  }, [])

  // ── Manual Q&A ────────────────────────────────────────────────────────
  const sendMessage = useCallback(async (question: string): Promise<void> => {
    if (!question.trim()) return

    const userMsg: ClaudeMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: question,
      timestamp: Date.now(),
    }

    setMessages((prev) => [...prev, userMsg])
    setIsLoading(true)
    setError(null)

    try {
      const response = await askClaude(question)
      const assistantMsg: ClaudeMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: response,
        timestamp: Date.now(),
      }
      setMessages((prev) => [...prev, assistantMsg])
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Unknown error'
      setError(errMsg)
    } finally {
      setIsLoading(false)
    }
  }, [])

  // ── Formula Explainer ─────────────────────────────────────────────────
  const explainSymbol = useCallback(
    async (symbol: string, description: string, value: number | string): Promise<string> => {
      try {
        return await explainFormula(symbol, description, value)
      } catch {
        return `[Explanation unavailable for ${symbol}]`
      }
    },
    []
  )

  const clearMessages = useCallback(() => setMessages([]), [])

  return {
    messages,
    behaviorCard,
    isLoading,
    error,
    sendMessage,
    explainSymbol,
    clearMessages,
  }
}
