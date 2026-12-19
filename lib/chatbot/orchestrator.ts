import 'server-only'
import {
  type ChatMessage,
  GroqError,
  openStream,
  type RateLimitSnapshot,
} from './groq'

/**
 * Model orchestrator: one answer, two models, automatic failover.
 *
 * Models are tried in preference order (best grounding first). Each model has
 * its own Groq rate-limit buckets: on the free plan, 100 requests/day and
 * 8,000 tokens/minute per model. A question with the knowledge base attached
 * costs ~1.5–2.5k tokens, so the per-minute token budget is what runs out
 * first, after a handful of questions in one minute.
 *
 * The orchestrator remembers, per model, when it may be used again:
 *  - from Groq's rate-limit headers on every successful call (out of daily
 *    requests → resting until the daily reset; too few tokens left for another
 *    question → resting until the per-minute reset), so an exhausted model is
 *    skipped BEFORE it returns a 429;
 *  - from 429s (retry-after) and 5xx/timeouts (short rest) when it fails.
 *
 * It also waits for the first piece of answer text before committing to a
 * model, so a stream that dies before saying anything still fails over.
 * Once text has reached the visitor, a failure ends the answer there.
 *
 * State lives in memory per server instance. A fresh instance starts out
 * optimistic; the first 429 it sees puts it back in sync.
 */

type Agent = { model: string; label: string }

export const AGENTS: Agent[] = [
  { model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b', label: 'primary' },
  { model: process.env.GROQ_FALLBACK_MODEL || 'openai/gpt-oss-20b', label: 'fallback' },
].filter((a, i, all) => all.findIndex((b) => b.model === a.model) === i)

type Health = { restingUntil: number; reason?: string }
const health = new Map<string, Health>()

function rest(model: string, ms: number, reason: string) {
  const until = Date.now() + ms
  const current = health.get(model)
  if (!current || current.restingUntil < until) health.set(model, { restingUntil: until, reason })
  console.warn(`[chat] ${model} resting ${Math.round(ms / 1000)}s: ${reason}`)
}

function isAvailable(model: string, now = Date.now()) {
  return (health.get(model)?.restingUntil ?? 0) <= now
}

/** Rough token count: ~4 characters per token for English. */
export function estimateTokens(messages: ChatMessage[]) {
  return Math.ceil(messages.reduce((n, m) => n + m.content.length + 8, 0) / 4)
}

/** Use the headers of a successful call to predict the next one failing. */
function learn(model: string, limits: RateLimitSnapshot, nextCost: number) {
  if (limits.remainingRequests === 0) {
    rest(model, limits.resetRequestsMs ?? 3_600_000, 'daily request limit reached')
  } else if (limits.remainingTokens !== undefined && limits.remainingTokens < nextCost) {
    rest(model, limits.resetTokensMs ?? 60_000, 'per-minute token limit nearly used')
  }
}

/** Typical reasoning + answer for this bot; used only to predict limits. */
const EXPECTED_COMPLETION_TOKENS = 250

export class AllModelsBusy extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('All models are rate-limited')
  }
}

export type OrchestratedAnswer = { stream: ReadableStream<Uint8Array>; model: string }

/**
 * Groq's per-minute token budget refills within seconds, so when every model
 * will be free again shortly, waiting beats telling the visitor "busy".
 */
const MAX_WAIT_FOR_CAPACITY_MS = 8_000

export async function answer(
  messages: ChatMessage[],
  signal: AbortSignal,
): Promise<OrchestratedAnswer> {
  try {
    return await answerOnce(messages, signal)
  } catch (err) {
    if (!(err instanceof AllModelsBusy) || err.retryAfterSeconds * 1000 > MAX_WAIT_FOR_CAPACITY_MS) {
      throw err
    }
    await sleep(err.retryAfterSeconds * 1000 + 250, signal)
    return answerOnce(messages, signal)
  }
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })
}

async function answerOnce(
  messages: ChatMessage[],
  signal: AbortSignal,
): Promise<OrchestratedAnswer> {
  // What Groq reserves per request is the prompt plus a small allowance, not
  // max_completion_tokens (measured: "Requested 3175" for a 3,009-token
  // prompt), so predicting with the full cap would rest models too early.
  const cost = estimateTokens(messages) + EXPECTED_COMPLETION_TOKENS
  const now = Date.now()
  const candidates = AGENTS.filter((a) => isAvailable(a.model, now))

  if (candidates.length === 0) {
    const soonest = Math.min(...AGENTS.map((a) => health.get(a.model)!.restingUntil))
    throw new AllModelsBusy(Math.max(1, Math.ceil((soonest - now) / 1000)))
  }

  let lastError: unknown
  for (const { model } of candidates) {
    try {
      const { stream, limits } = await openStream(model, messages, signal)
      learn(model, limits, cost)
      return { stream: await primed(stream), model }
    } catch (err) {
      if (signal.aborted) throw err
      lastError = err
      if (err instanceof GroqError) {
        if (!err.retryable) throw err // bad key / bad request: same on every model
        rest(model, err.cooldownMs ?? 30_000, err.message)
      } else {
        rest(model, 30_000, String(err))
      }
    }
  }

  // Every candidate failed just now. If they are all resting, say for how long.
  if (AGENTS.every((a) => !isAvailable(a.model))) {
    const soonest = Math.min(...AGENTS.map((a) => health.get(a.model)!.restingUntil))
    throw new AllModelsBusy(Math.max(1, Math.ceil((soonest - Date.now()) / 1000)))
  }
  throw lastError
}

/**
 * Resolves once the stream has produced its first text, and returns a stream
 * that replays it. Rejects if the stream errors or ends before any text, so
 * the caller can still fail over to another model.
 */
async function primed(stream: ReadableStream<Uint8Array>): Promise<ReadableStream<Uint8Array>> {
  const reader = stream.getReader()
  let first: Uint8Array | undefined
  for (;;) {
    const { done, value } = await reader.read()
    if (done) throw new GroqError('stream ended without an answer', 503, true, 30_000)
    if (value?.byteLength) {
      first = value
      break
    }
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(first)
    },
    async pull(controller) {
      const { done, value } = await reader.read()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel(reason) {
      return reader.cancel(reason)
    },
  })
}

/** Current state, for logs and the eval script. */
export function status() {
  const now = Date.now()
  return AGENTS.map(({ model, label }) => {
    const h = health.get(model)
    const resting = h && h.restingUntil > now
    return {
      model,
      label,
      available: !resting,
      ...(resting && {
        retryInSeconds: Math.ceil((h.restingUntil - now) / 1000),
        reason: h.reason,
      }),
    }
  })
}
