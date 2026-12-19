/**
 * Chat sessions, saved in the visitor's browser (localStorage).
 *
 * Nothing is sent to a server: history stays on the device it was made on.
 * The API is stateless, so a saved session is simply replayed as context the
 * next time the visitor asks a follow-up in it.
 */

export type Message = { role: 'user' | 'assistant'; content: string; error?: boolean }

export type Session = {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: Message[]
}

export type Store = { activeId: string | null; sessions: Session[] }

const STORAGE_KEY = 'illumine-chat-sessions:v1'
/** Pre-sidebar versions kept one chat per tab in sessionStorage. */
const LEGACY_KEY = 'illumine-chat'

const MAX_SESSIONS = 30
const MAX_MESSAGES_PER_SESSION = 100
const TITLE_LENGTH = 48

export const emptyStore: Store = { activeId: null, sessions: [] }

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function titleFrom(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  return oneLine.length > TITLE_LENGTH ? `${oneLine.slice(0, TITLE_LENGTH - 1)}…` : oneLine
}

function isMessage(m: unknown): m is Message {
  const x = m as Message
  return (
    !!x && (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string'
  )
}

function isSession(s: unknown): s is Session {
  const x = s as Session
  return (
    !!x &&
    typeof x.id === 'string' &&
    typeof x.title === 'string' &&
    typeof x.updatedAt === 'number' &&
    Array.isArray(x.messages) &&
    x.messages.every(isMessage)
  )
}

/** Reads saved sessions, tolerating missing, corrupt or legacy data. */
export function loadStore(): Store {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Store>
      const sessions = Array.isArray(parsed.sessions) ? parsed.sessions.filter(isSession) : []
      const activeId = sessions.some((s) => s.id === parsed.activeId)
        ? (parsed.activeId as string)
        : null
      return { activeId, sessions: sortSessions(sessions) }
    }

    // One-time migration of the old single-chat format.
    const legacy = sessionStorage.getItem(LEGACY_KEY)
    if (legacy) {
      sessionStorage.removeItem(LEGACY_KEY)
      const messages = (JSON.parse(legacy) as unknown[]).filter(isMessage)
      const firstQuestion = messages.find((m) => m.role === 'user')
      if (firstQuestion) {
        const now = Date.now()
        const session: Session = {
          id: newId(),
          title: titleFrom(firstQuestion.content),
          createdAt: now,
          updatedAt: now,
          messages,
        }
        return { activeId: session.id, sessions: [session] }
      }
    }
  } catch {
    // Corrupt or unavailable storage (private mode, quota): start fresh.
  }
  return emptyStore
}

export function saveStore(store: Store): void {
  try {
    const sessions = sortSessions(store.sessions)
      .map((s) => ({
        ...s,
        // Error bubbles are transient; don't keep them.
        messages: s.messages.filter((m) => !m.error).slice(-MAX_MESSAGES_PER_SESSION),
      }))
      .filter((s) => s.messages.length > 0)
      .slice(0, MAX_SESSIONS)
    const activeId = sessions.some((s) => s.id === store.activeId) ? store.activeId : null
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ activeId, sessions }))
  } catch {
    // Storage full or unavailable: history just won't persist.
  }
}

export function sortSessions(sessions: Session[]): Session[] {
  return [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)
}

export const STORAGE_EVENT_KEY = STORAGE_KEY

/** "Just now", "5m ago", "3h ago", "Yesterday", "12 Dec". */
export function relativeTime(timestamp: number, now = Date.now()): string {
  const diff = now - timestamp
  const minute = 60_000
  const hour = 60 * minute
  if (diff < minute) return 'Just now'
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`
  if (diff < 24 * hour) return `${Math.floor(diff / hour)}h ago`
  if (diff < 48 * hour) return 'Yesterday'
  return new Date(timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
