import { AllModelsBusy, answer } from '@/lib/chatbot/orchestrator'
import { getKnowledgeContext } from '@/lib/chatbot/knowledge'
import { buildSystemPrompt } from '@/lib/chatbot/prompt'
import { checkRateLimit, clientKey } from '@/lib/chatbot/rate-limit'

/**
 * POST /api/chat
 *
 * Body: { messages: [{ role: 'user' | 'assistant', content: string }, ...] }
 * (the client keeps the conversation; the server is stateless).
 *
 * Success: 200, the answer streamed as plain text. `X-Chat-Model` names the
 * model that answered (see lib/chatbot/orchestrator.ts for the failover).
 * Failure: JSON { error } with 400 / 403 / 429 / 503, sent before any text.
 */

export const maxDuration = 60

/** Turns sent to the model, counting the new question. Older ones are dropped. */
const HISTORY_LIMIT = 6

type ChatTurn = { role: 'user' | 'assistant'; content: string }

/** Validates the request body; returns the cleaned turns, or null if invalid. */
function parseMessages(body: unknown): ChatTurn[] | null {
  const raw = (body as { messages?: unknown } | null)?.messages
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 50) return null
  const turns: ChatTurn[] = []
  for (const m of raw) {
    const role = (m as { role?: unknown })?.role
    const content = (m as { content?: unknown })?.content
    if (role !== 'user' && role !== 'assistant') return null
    if (typeof content !== 'string') return null
    const trimmed = content.trim()
    if (!trimmed || trimmed.length > 4000) return null
    turns.push({ role, content: trimmed })
  }
  return turns[turns.length - 1].role === 'user' ? turns : null
}

const MAX_QUESTION_CHARS = 500

function error(status: number, message: string, headers?: HeadersInit) {
  return Response.json({ error: message }, { status, headers })
}

/** Reject cross-site calls, so other sites cannot spend this site's Groq quota. */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return true // same-origin fetches and non-browser clients
  try {
    return new URL(origin).host === request.headers.get('host')
  } catch {
    return false
  }
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return error(403, 'Forbidden')

  const messages = parseMessages(await request.json().catch(() => null))
  if (!messages) return error(400, 'Invalid request')

  const question = messages[messages.length - 1].content
  if (question.length > MAX_QUESTION_CHARS) {
    return error(400, `Please keep questions under ${MAX_QUESTION_CHARS} characters.`)
  }

  const limit = checkRateLimit(clientKey(request.headers))
  if (!limit.ok) {
    return error(429, 'You are asking questions faster than we can answer. Please wait a moment.', {
      'Retry-After': String(limit.retryAfter),
    })
  }

  try {
    const knowledge = await getKnowledgeContext()
    const { stream, model } = await answer(
      [
        { role: 'system', content: buildSystemPrompt(knowledge) },
        ...messages.slice(-HISTORY_LIMIT),
      ],
      request.signal,
    )
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
        'X-Chat-Model': model,
      },
    })
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 })
    if (err instanceof AllModelsBusy) {
      return error(429, 'The assistant is busy right now. Please try again in a minute.', {
        'Retry-After': String(err.retryAfterSeconds),
      })
    }
    console.error('[chat]', err)
    return error(503, 'The assistant is unavailable right now. Please try again later.')
  }
}
