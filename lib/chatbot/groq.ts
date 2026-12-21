import 'server-only'

/**
 * Minimal Groq client (OpenAI-compatible chat completions). Plain fetch: no SDK.
 *
 * One call = one model. Choosing between models, and switching when one is
 * rate-limited, is the orchestrator's job (lib/chatbot/orchestrator.ts).
 *
 * The gpt-oss models are reasoning models. Reasoning is hidden
 * (`include_reasoning: false`) and kept short (`reasoning_effort: 'low'`);
 * reasoning tokens still count against `max_completion_tokens` and the
 * per-minute token limit.
 */

// Overridable for local testing against a mock server.
const ENDPOINT = `${process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1'}/chat/completions`

export const MAX_COMPLETION_TOKENS = 800
const CONNECT_TIMEOUT_MS = 15_000

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

/** Groq's rate-limit headers, as observed on the free plan (Dec 2026). */
export type RateLimitSnapshot = {
  /** Requests left today. `x-ratelimit-*-requests` always refers to RPD. */
  remainingRequests?: number
  resetRequestsMs?: number
  /** Tokens left this minute. `x-ratelimit-*-tokens` always refers to TPM. */
  remainingTokens?: number
  resetTokensMs?: number
}

export class GroqError extends Error {
  constructor(
    message: string,
    /** HTTP status Groq returned (or 504 for a timeout / network failure). */
    readonly upstreamStatus: number,
    /** Worth trying another model: rate limited or upstream trouble. */
    readonly retryable: boolean,
    /** Milliseconds until this model should be usable again, if known. */
    readonly cooldownMs?: number,
  ) {
    super(message)
  }
}

const RETRYABLE = new Set([408, 429, 498, 500, 502, 503, 504])

/** "14m24s", "1.027s", "2h3m", "250ms" → milliseconds. */
export function parseDuration(value: string | null): number | undefined {
  if (!value) return undefined
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value) * 1000 // plain seconds
  let ms = 0
  let matched = false
  for (const [, num, unit] of value.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) {
    matched = true
    ms += Number(num) * { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[unit as 'ms' | 's' | 'm' | 'h']
  }
  return matched ? Math.ceil(ms) : undefined
}

function readRateLimits(headers: Headers): RateLimitSnapshot {
  const num = (name: string) => {
    const v = headers.get(name)
    return v === null || v === '' || Number.isNaN(Number(v)) ? undefined : Number(v)
  }
  return {
    remainingRequests: num('x-ratelimit-remaining-requests'),
    resetRequestsMs: parseDuration(headers.get('x-ratelimit-reset-requests')),
    remainingTokens: num('x-ratelimit-remaining-tokens'),
    resetTokensMs: parseDuration(headers.get('x-ratelimit-reset-tokens')),
  }
}

/**
 * Opens a streamed completion on one model. Resolves once Groq has accepted
 * the request (headers received); the body is the answer as plain text.
 */
export async function openStream(
  model: string,
  messages: ChatMessage[],
  signal: AbortSignal,
): Promise<{ stream: ReadableStream<Uint8Array>; limits: RateLimitSnapshot }> {
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey) throw new GroqError('GROQ_API_KEY is not set', 401, false)

  const connect = new AbortController()
  const timer = setTimeout(() => connect.abort(), CONNECT_TIMEOUT_MS)
  const onAbort = () => connect.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  const cleanup = () => signal.removeEventListener('abort', onAbort)

  let res: Response
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        temperature: 0.2,
        max_completion_tokens: MAX_COMPLETION_TOKENS,
        reasoning_effort: 'low',
        include_reasoning: false,
      }),
      signal: connect.signal,
    })
  } catch (err) {
    cleanup()
    if (signal.aborted) throw err
    throw new GroqError(`${model}: request failed: ${String(err)}`, 504, true, 30_000)
  } finally {
    clearTimeout(timer)
  }

  const limits = readRateLimits(res.headers)

  if (!res.ok || !res.body) {
    cleanup()
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    let cooldownMs: number | undefined
    if (res.status === 429) {
      cooldownMs =
        parseDuration(res.headers.get('retry-after')) ??
        (limits.remainingRequests === 0 ? limits.resetRequestsMs : limits.resetTokensMs) ??
        60_000
    } else if (RETRYABLE.has(res.status)) {
      cooldownMs = 30_000 // upstream trouble: give the model a short rest
    }
    // 400 (bad request) and 401/403 (bad key) would fail on every model too.
    throw new GroqError(
      `${model}: HTTP ${res.status} ${detail}`,
      res.status,
      RETRYABLE.has(res.status),
      cooldownMs,
    )
  }

  // Past the connect phase, only the client hanging up cancels the stream.
  return { stream: toTextStream(res.body, cleanup), limits }
}

/**
 * gpt-oss likes typographic characters that look right but misbehave:
 *  - hyphens U+2010/U+2011, even inside domains ("illumine‑ju‑it.in"),
 *    which break when copied or linkified;
 *  - no-break spaces U+00A0/U+202F/U+2007 between words ("Bhaskar Sardar"),
 *    which break search, matching and copy-paste.
 * Plain ASCII equivalents are always safe in a chat bubble.
 */
export function normalize(text: string) {
  return text
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/\u00ad/g, '')
}

/** OpenAI-style SSE (`data: {...}` lines, `data: [DONE]`) → plain answer text. */
function toTextStream(body: ReadableStream<Uint8Array>, cleanup: () => void) {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buffer = ''

  const emit = (line: string, controller: TransformStreamDefaultController<Uint8Array>) => {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) return
    const data = trimmed.slice(5).trim()
    if (!data || data === '[DONE]') return
    let json
    try {
      json = JSON.parse(data)
    } catch {
      return // partial or non-JSON line; skip
    }
    if (json.error) {
      throw new GroqError(`stream error: ${json.error.message ?? 'unknown'}`, 503, true, 30_000)
    }
    const text: unknown = json.choices?.[0]?.delta?.content
    if (typeof text === 'string' && text) controller.enqueue(encoder.encode(normalize(text)))
  }

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) emit(line, controller)
      },
      flush(controller) {
        buffer += decoder.decode()
        if (buffer) emit(buffer, controller)
        cleanup()
      },
    }),
  )
}
