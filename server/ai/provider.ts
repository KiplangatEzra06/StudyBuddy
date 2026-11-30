// Provider-independent model access. Any OpenAI-compatible
// /chat/completions endpoint works; swapping providers is configuration, not
// code, and no route or service talks to a vendor SDK directly.

import type { Env } from '../env'

export interface AiConfig {
  configured: boolean
  provider: string
  model: string
  baseUrl: string
  apiKey: string
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface Completion {
  text: string
  provider: string
  model: string
  promptTokens: number
  completionTokens: number
}

export function aiConfig(env: Env): AiConfig {
  const apiKey = env.AI_API_KEY ?? ''
  const baseUrl = (env.AI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/+$/, '')
  const model = env.AI_MODEL ?? 'gpt-4o-mini'
  const provider = env.AI_PROVIDER ?? (baseUrl.includes('openrouter') ? 'openrouter' : baseUrl.includes('groq') ? 'groq' : baseUrl.includes('anthropic') ? 'anthropic-compatible' : 'openai-compatible')
  return { configured: Boolean(apiKey), provider: apiKey ? provider : 'extractive', model: apiKey ? model : 'local-study-assistant', baseUrl, apiKey }
}

export class AiError extends Error {
  constructor(message: string, public retryable = true) {
    super(message)
  }
}

/** One completion. Callers own prompt construction and fallbacks. */
export async function complete(
  env: Env,
  input: { messages: ChatMessage[]; temperature?: number; maxTokens?: number; json?: boolean },
): Promise<Completion> {
  const config = aiConfig(env)
  if (!config.configured) throw new AiError('No AI provider is configured.', false)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 45_000)
  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: input.messages,
        temperature: input.temperature ?? 0.3,
        max_tokens: Math.min(2000, Math.max(128, input.maxTokens ?? 900)),
        ...(input.json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: controller.signal,
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new AiError(`Provider returned ${response.status}: ${detail.slice(0, 200)}`, response.status >= 500 || response.status === 429)
    }
    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[]
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    const text = payload.choices?.[0]?.message?.content?.trim() ?? ''
    if (!text) throw new AiError('The provider returned an empty response.')
    return {
      text,
      provider: config.provider,
      model: config.model,
      promptTokens: Number(payload.usage?.prompt_tokens ?? 0),
      completionTokens: Number(payload.usage?.completion_tokens ?? 0),
    }
  } catch (error) {
    if (error instanceof AiError) throw error
    if (error instanceof DOMException && error.name === 'AbortError') throw new AiError('The AI provider timed out.')
    throw new AiError(error instanceof Error ? error.message : 'AI request failed.')
  } finally {
    clearTimeout(timeout)
  }
}

/** Extracts a JSON object from a model response that may be fenced. */
export function parseJsonReply<T>(text: string): T | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const candidate = (fenced?.[1] ?? text).trim()
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as T
  } catch {
    return null
  }
}
