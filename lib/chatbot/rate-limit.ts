import 'server-only'

/**
 * Per-visitor rate limiting, in memory.
 *
 * Best effort only: each serverless instance keeps its own counters, so the
 * true ceiling is these numbers times the number of warm instances. That is
 * fine for its job, which is to stop one visitor (or one script) from burning
 * the whole Groq free-plan daily budget, which is shared by every visitor.
 * If abuse shows up, move these counters to the Postgres DB or a KV store.
 */

const WINDOWS = [
  { ms: 60_000, max: 6 }, // a burst of questions is fine; a loop is not
  { ms: 24 * 60 * 60_000, max: 40 },
] as const

const hits = new Map<string, number[]>()
let lastSweep = Date.now()

export type RateLimitResult = { ok: true } | { ok: false; retryAfter: number }

export function checkRateLimit(key: string, now = Date.now()): RateLimitResult {
  sweep(now)
  const longest = WINDOWS[WINDOWS.length - 1].ms
  const times = (hits.get(key) ?? []).filter((t) => now - t < longest)

  for (const { ms, max } of WINDOWS) {
    const inWindow = times.filter((t) => now - t < ms)
    if (inWindow.length >= max) {
      hits.set(key, times)
      return { ok: false, retryAfter: Math.ceil((inWindow[0] + ms - now) / 1000) }
    }
  }

  times.push(now)
  hits.set(key, times)
  return { ok: true }
}

/** Drop idle visitors so the map cannot grow without bound. */
function sweep(now: number) {
  if (now - lastSweep < 10 * 60_000) return
  lastSweep = now
  const longest = WINDOWS[WINDOWS.length - 1].ms
  for (const [key, times] of hits) {
    if (times.every((t) => now - t >= longest)) hits.delete(key)
  }
}

/** Client IP as Netlify (or another proxy) reports it. */
export function clientKey(headers: Headers): string {
  const netlify = headers.get('x-nf-client-connection-ip')
  if (netlify) return netlify
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || headers.get('x-real-ip') || 'unknown'
}
