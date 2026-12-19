import 'server-only'

/**
 * Minimal Groq client (OpenAI-compatible chat completions). Plain fetch: no SDK.
 *
 * Model choice (Dec 2026): the gpt-oss models are the only general-purpose
 * production chat models on Groq that are not Enterprise-only. 120B is the
 * default because grounding ("say you don't know") is what this bot is judged
 * on, and the OKF benchmarks showed small models inventing policies. 20B is
 * the fallback: each model has its own rate-limit bucket, so falling back also
 * roughly doubles the daily request budget on the free plan.
 *
 * Both are reasoning models. Reasoning is hidden (`include_reasoning: false`)
 * and kept short (`reasoning_effort: 'low'`); note that reasoning tokens still
 * count against `max_completion_tokens`.
 */

// Overridable for local testing against a mock server.
const ENDPOINT = `${process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1'}/chat/completions`

export const MODELS = [
  process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  process.env.GROQ_FALLBACK_MODEL || 'openai/gpt-oss-20b',
].filter((m, i, all) => m && all.indexOf(m) === i)

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

export class GroqError extends Error {
  constructor(
    message: string,
    /** HTTP status to return to the browser. */
    readonly status: number,
    /** Seconds the client should wait, when Groq said so. */
    readonly retryAfter?: number,
  ) {
    super(message)
  }
}

/** Groq statuses worth retrying on the next model: rate limited or upstream trouble. */
const RETRYABLE = new Set([408, 429, 498, 500, 502, 503, 504])

const CONNECT_TIMEOUT_MS = 15_000

/**
 * Starts a streamed completion and returns the answer as a stream of text.
 *
 * Falls through MODELS until one accepts the request. Fallback only happens
 * before the first byte: once text is flowing, a failure ends the stream.
 */
export async function streamChat(
  messages: ChatMessage[],
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey) throw new GroqError('GROQ_API_KEY is not set', 503)

  let last: GroqError | null = null

  for (const model of MODELS) {
    const connect = new AbortController()
    const timer = setTimeout(() => connect.abort(), CONNECT_TIMEOUT_MS)
    const onAbort = () => connect.abort()
    signal.addEventListener('abort', onAbort, { once: true })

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
          max_completion_tokens: 1024,
          reasoning_effort: 'low',
          include_reasoning: false,
        }),
        signal: connect.signal,
      })
    } catch (err) {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      if (signal.aborted) throw err
      last = new GroqError(`Groq request failed for ${model}: ${String(err)}`, 504)
      continue
    }
    clearTimeout(timer)

    if (!res.ok || !res.body) {
      signal.removeEventListener('abort', onAbort)
      const detail = await res.text().catch(() => '')
      const retryAfter = Number(res.headers.get('retry-after')) || undefined
      // 401/403 (bad key) and 400 (bad request) will fail on every model too.
      const status = res.status === 429 ? 429 : RETRYABLE.has(res.status) ? 503 : 502
      last = new GroqError(
        `Groq ${res.status} from ${model}: ${detail.slice(0, 300)}`,
        status,
        retryAfter,
      )
      if (RETRYABLE.has(res.status)) continue
      throw last
    }

    // Past the connect phase, only the client hanging up should cancel.
    return toTextStream(res.body, () => signal.removeEventListener('abort', onAbort))
  }

  throw last ?? new GroqError('No Groq model configured', 503)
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
    try {
      const json = JSON.parse(data)
      if (json.error) throw new Error(json.error.message ?? 'stream error')
      const text: unknown = json.choices?.[0]?.delta?.content
      if (typeof text === 'string' && text) controller.enqueue(encoder.encode(text))
    } catch (err) {
      if (err instanceof SyntaxError) return // partial or non-JSON line; skip
      throw err
    }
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
