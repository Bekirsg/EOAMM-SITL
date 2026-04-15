/**
 * claudeApi.ts — Anthropic Claude API wrapper for EOAMM-SITL dashboard.
 *
 * Model: claude-sonnet-4-20250514 (as specified in Section 8.2)
 * All calls prepend the full context payload to every API request.
 * API key read from VITE_ANTHROPIC_API_KEY environment variable.
 * 5-second timeout with local fallback per spec Section 13.
 */

import Anthropic from '@anthropic-ai/sdk'
import { useRosStore } from '@/store/rosStore'

// ── System prompt (verbatim from Section 8.2) ──────────────────────────────

const SYSTEM_PROMPT = `You are an expert robotics and control engineering assistant integrated into the EOAMM-SITL educational dashboard. Your role is dual:
1. For engineers: Provide precise technical analysis of controller performance, suggest tuning improvements, and interpret statistical metrics.
2. For students: Explain physics and math concepts in intuitive, analogy-rich language. Never talk down to users.

You have access to live simulation telemetry provided in each message. Always ground your explanations in the actual current data values.
Keep responses under 150 words unless the user asks for detail.`

// ── Context payload type ──────────────────────────────────────────────────

interface ClaudeContextPayload {
  current_mode: string;
  reward_weights: {
    w1: number;
    w2: number;
    w3: number;
  };
  metrics: {
    tracking_error_norm: number;
    energy_joules: number;
    manipulability: number;
    rl_alpha: number;
    pid_beta: number;
    active_singularity_warning: boolean;
  };
  last_log_lines: string[];
  user_question: string;
}

// ── Client singleton ──────────────────────────────────────────────────────

let claudeClient: Anthropic | null = null

/**
 * Check if the Anthropic API key is configured.
 * Components can use this to show graceful fallback UI.
 */
export function isApiKeyConfigured(): boolean {
  const apiKey = (import.meta.env.VITE_ANTHROPIC_API_KEY as string) ?? ''
  return apiKey.length > 0
}

function getClient(): Anthropic {
  if (claudeClient !== null) return claudeClient

  const apiKey = (import.meta.env.VITE_ANTHROPIC_API_KEY as string) ?? ''

  if (!apiKey) {
    throw new Error(
      'API Key Required — Add VITE_ANTHROPIC_API_KEY to your .env file to enable Claude AI explanations.'
    )
  }

  claudeClient = new Anthropic({
    apiKey,
    dangerouslyAllowBrowser: true,  // Frontend-side calls as specified (no backend proxy)
    timeout: 5000,  // 5s timeout per spec Section 13
  })

  return claudeClient
}

// ── Context builder ───────────────────────────────────────────────────────

function buildContextPayload(userQuestion: string): ClaudeContextPayload {
  const state = useRosStore.getState()
  const { rewardWeights, controlMode, energyMetrics, jacobianMetrics,
          rlDiagnostics, trackingError, logLines } = state

  const pos = trackingError?.pose.position ?? { x: 0, y: 0, z: 0 }
  const trackingNorm = Math.sqrt(pos.x ** 2 + pos.y ** 2 + pos.z ** 2)

  return {
    current_mode: controlMode,
    reward_weights: {
      w1: rewardWeights.w1,
      w2: rewardWeights.w2,
      w3: rewardWeights.w3,
    },
    metrics: {
      tracking_error_norm: Number(trackingNorm.toFixed(4)),
      energy_joules: energyMetrics?.cumulative_joules ?? 0,
      manipulability: jacobianMetrics?.manipulability ?? 0,
      rl_alpha: rlDiagnostics?.alpha ?? 0,
      pid_beta: rlDiagnostics?.beta ?? 1,
      active_singularity_warning: jacobianMetrics?.singularity_warning ?? false,
    },
    last_log_lines: logLines.slice(-10),
    user_question: userQuestion,
  }
}

// ── API call with 5s timeout + fallback ───────────────────────────────────

const FALLBACK_MESSAGE =
  '[Claude offline] The AI assistant is temporarily unavailable. Please check your API key and network connection.'

async function callClaudeWithTimeout(
  userContent: string,
  timeoutMs: number = 5000
): Promise<string> {
  const client = getClient()

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await client.messages.create(
      {
        model: 'claude-sonnet-4-20250514',
        max_tokens: 512,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userContent }],
      },
      { signal: controller.signal },
    )

    const textBlock = response.content.find(
      (block): block is Anthropic.TextBlock => block.type === 'text'
    )
    return textBlock?.text ?? FALLBACK_MESSAGE
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      console.warn('[claudeApi] Request timed out after', timeoutMs, 'ms')
    } else {
      console.error('[claudeApi] Error:', error)
    }
    return FALLBACK_MESSAGE
  } finally {
    clearTimeout(timer)
  }
}

// ── Public API ───────────────────────────────────────────────────────────

/**
 * Manual Q&A: answer a user question with full telemetry context.
 */
export async function askClaude(question: string): Promise<string> {
  const payload = buildContextPayload(question)
  const userContent = `[TELEMETRY CONTEXT]\n${JSON.stringify(payload, null, 2)}\n\n[USER QUESTION]\n${question}`
  return callClaudeWithTimeout(userContent)
}

/**
 * Auto-Log Mode: summarize the last N log lines + current metrics.
 */
export async function summarizeLogs(): Promise<string> {
  const payload = buildContextPayload(
    'Please summarize what the robot is currently doing based on the latest logs and metrics. Be concise.'
  )
  const userContent = `[TELEMETRY CONTEXT]\n${JSON.stringify(payload, null, 2)}\n\n[TASK]\nPlease summarize what the robot is currently doing based on the latest logs and metrics. Be concise (2-3 sentences max).`
  return callClaudeWithTimeout(userContent)
}

/**
 * Formula Explainer: explain a mathematical symbol with current numerical value.
 */
export async function explainFormula(
  symbol: string,
  description: string,
  currentValue: number | string
): Promise<string> {
  const payload = buildContextPayload('')
  const question = `Explain the symbol '${symbol}' (${description}) in the context of robot control. Its current numerical value is: ${currentValue}. Use the telemetry context provided.`
  const userContent = `[TELEMETRY CONTEXT]\n${JSON.stringify(payload, null, 2)}\n\n[FORMULA EXPLANATION REQUEST]\n${question}`
  return callClaudeWithTimeout(userContent)
}
