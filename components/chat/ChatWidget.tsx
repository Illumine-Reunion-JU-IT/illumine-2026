'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChatSidebar } from './ChatSidebar'
import {
  emptyStore,
  loadStore,
  newId,
  saveStore,
  STORAGE_EVENT_KEY,
  sortSessions,
  titleFrom,
  type Message,
  type Session,
  type Store,
} from './chatStore'
import { Mascot, type Mood } from './mascot/Mascot'
import { renderAnswer } from './renderAnswer'
import { type ResizeDir, usePanelLayout } from './usePanelLayout'

/** Joins class names, skipping falsy values. */
const cn = (...classes: Array<string | false | null | undefined>) =>
  classes.filter(Boolean).join(' ')

const SUGGESTIONS = [
  'When is the reunion?',
  "What's on the schedule?",
  'Where is the venue?',
  'Who can I contact?',
]

/** Below this panel width the sidebar slides over the chat (matches @xl = 36rem). */
const SIDE_BY_SIDE_MIN_WIDTH = 576

export function ChatWidget() {
  const [open, setOpen] = useState(false)
  const [store, setStore] = useState<Store>(emptyStore)
  const [input, setInput] = useState('')
  const [pending, setPending] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [celebrating, setCelebrating] = useState(false)
  const [greeting, setGreeting] = useState(true)
  const [launcherHover, setLauncherHover] = useState(false)
  const celebrateTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const abortRef = useRef<AbortController | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const loadedRef = useRef(false)
  const panelId = useId()

  const layout = usePanelLayout(panelRef)
  const { fullscreen, setFullscreen } = layout

  const sessions = useMemo(() => sortSessions(store.sessions), [store.sessions])
  const active = store.sessions.find((s) => s.id === store.activeId) ?? null
  const messages = useMemo(() => active?.messages ?? [], [active])

  // Wink and wave on page load, and again each time the chat is opened.
  const greetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const greet = useCallback(() => {
    setGreeting(true)
    clearTimeout(greetTimer.current)
    greetTimer.current = setTimeout(() => setGreeting(false), 3000)
  }, [])

  useEffect(() => {
    greetTimer.current = setTimeout(() => setGreeting(false), 3500)
    return () => {
      clearTimeout(greetTimer.current)
      clearTimeout(celebrateTimer.current)
    }
  }, [])

  // --- Persistence --------------------------------------------------------

  useEffect(() => {
    setStore(loadStore())
    loadedRef.current = true
  }, [])

  // Save once an answer has finished, not on every streamed token.
  useEffect(() => {
    if (loadedRef.current && !pending) saveStore(store)
  }, [store, pending])

  // Keep several open tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_EVENT_KEY && !abortRef.current) setStore(loadStore())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // --- View effects -------------------------------------------------------

  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages, open, store.activeId])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open, store.activeId])

  // Fullscreen covers the page: stop the page behind it from scrolling.
  useEffect(() => {
    if (!open || !fullscreen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [open, fullscreen])

  const isNarrow = () => (panelRef.current?.offsetWidth ?? 0) < SIDE_BY_SIDE_MIN_WIDTH

  const close = useCallback(() => {
    setOpen(false)
    setFullscreen(false)
    launcherRef.current?.focus()
  }, [setFullscreen])

  const toggleFullscreen = () => {
    // Going big is a good moment to show history side by side.
    if (!fullscreen && store.sessions.length > 0) setSidebarOpen(true)
    setFullscreen(!fullscreen)
  }

  // --- Sessions -----------------------------------------------------------

  const updateSession = (id: string, update: (s: Session) => Session) =>
    setStore((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) => (s.id === id ? update(s) : s)),
    }))

  const stopStreaming = () => abortRef.current?.abort()

  const selectSession = (id: string) => {
    stopStreaming()
    setStore((prev) => ({ ...prev, activeId: id }))
    if (isNarrow()) setSidebarOpen(false)
  }

  const newChat = () => {
    stopStreaming()
    setStore((prev) => ({ ...prev, activeId: null }))
    setInput('')
    if (isNarrow()) setSidebarOpen(false)
    inputRef.current?.focus()
  }

  const deleteSession = (id: string) => {
    if (id === store.activeId) stopStreaming()
    setStore((prev) => ({
      activeId: prev.activeId === id ? null : prev.activeId,
      sessions: prev.sessions.filter((s) => s.id !== id),
    }))
  }

  const deleteAll = () => {
    stopStreaming()
    setStore(emptyStore)
  }

  // --- Asking -------------------------------------------------------------

  const send = async (text: string, base: Message[] = messages) => {
    const question = text.trim()
    if (!question || pending) return

    const history = base.filter((m) => !m.error)
    const outgoing: Message[] = [...history, { role: 'user', content: question }]
    const now = Date.now()
    const sessionId = store.activeId ?? newId()

    setStore((prev) => {
      const exists = prev.sessions.some((s) => s.id === sessionId)
      const thread: Message[] = [...outgoing, { role: 'assistant', content: '' }]
      return {
        activeId: sessionId,
        sessions: exists
          ? prev.sessions.map((s) =>
              s.id === sessionId ? { ...s, messages: thread, updatedAt: now } : s,
            )
          : [
              ...prev.sessions,
              {
                id: sessionId,
                title: titleFrom(question),
                createdAt: now,
                updatedAt: now,
                messages: thread,
              },
            ],
      }
    })
    setInput('')
    setPending(true)

    const controller = new AbortController()
    abortRef.current = controller

    // Always writes into the session the question was asked in, even if the
    // visitor has switched to another one since.
    const setLast = (update: (m: Message) => Message) =>
      updateSession(sessionId, (s) =>
        s.messages.length
          ? { ...s, messages: [...s.messages.slice(0, -1), update(s.messages[s.messages.length - 1])] }
          : s,
      )

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: outgoing.map(({ role, content }) => ({ role, content })),
        }),
        signal: controller.signal,
      })

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null)
        throw new Error(data?.error ?? 'Something went wrong. Please try again.')
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let answered = false
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = decoder.decode(value, { stream: true })
        if (chunk.trim()) answered = true
        if (chunk) setLast((m) => ({ ...m, content: m.content + chunk }))
      }
      if (answered) {
        setCelebrating(true)
        clearTimeout(celebrateTimer.current)
        celebrateTimer.current = setTimeout(() => setCelebrating(false), 2400)
      }

      setLast((m) =>
        m.content.trim() ? m : { ...m, error: true, content: 'No answer came back. Please try again.' },
      )
    } catch (err) {
      if (controller.signal.aborted) {
        setLast((m) => (m.content ? m : { ...m, error: true, content: 'Stopped.' }))
      } else {
        setLast((m) => ({
          ...m,
          error: true,
          content: err instanceof Error ? err.message : 'Something went wrong.',
        }))
      }
    } finally {
      updateSession(sessionId, (s) => ({ ...s, updatedAt: Date.now() }))
      abortRef.current = null
      setPending(false)
    }
  }

  /** Asks the last question again, replacing the failed answer. */
  const retry = () => {
    const lastUser = messages.findLastIndex((m) => m.role === 'user')
    if (lastUser === -1) return
    send(messages[lastUser].content, messages.slice(0, lastUser))
  }

  const [copiedIndex, setCopiedIndex] = useState<number | null>(null)
  const copy = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedIndex(index)
      setTimeout(() => setCopiedIndex((i) => (i === index ? null : i)), 1500)
    } catch {
      // Clipboard blocked (permissions, insecure context): nothing useful to do.
    }
  }

  // --- Render -------------------------------------------------------------

  const lastMessage = messages[messages.length - 1]
  const mood: Mood = pending
    ? 'thinking'
    : lastMessage?.error
      ? 'sad'
      : celebrating
        ? 'happy'
        : 'idle'
  const launcherMood: Mood = launcherHover ? 'star' : greeting ? 'wink' : 'idle'

  const { rect } = layout
  const panelStyle = rect
    ? { left: rect.x, top: rect.y, width: rect.w, height: rect.h }
    : undefined

  return (
    <>
      {!fullscreen && (
        <button
          ref={launcherRef}
          type="button"
          onClick={() => {
            if (open) return close()
            setOpen(true)
            greet()
          }}
          onPointerEnter={() => setLauncherHover(true)}
          onPointerLeave={() => setLauncherHover(false)}
          onFocus={() => setLauncherHover(true)}
          onBlur={() => setLauncherHover(false)}
          aria-expanded={open}
          aria-controls={panelId}
          className="group fixed right-4 bottom-4 z-[120] flex flex-col items-center sm:right-6 sm:bottom-6"
        >
          {!open && <Mascot mood={launcherMood} size={88} className="-mb-3 pointer-events-none" />}
          <span
            className={cn(
              '[clip-path:polygon(12px_0,100%_0,100%_calc(100%-12px),calc(100%-12px)_100%,0_100%,0_12px)]',
              'inline-flex items-center gap-2 bg-[#6265fe] px-5 py-3 text-xs font-medium tracking-[0.18em] text-white uppercase',
              'shadow-[0_0_24px_rgba(123,97,255,0.45)] transition-colors duration-200 group-hover:bg-[#7B61FF]',
            )}
          >
            {open && <CloseIcon />}
            <span>{open ? 'Close' : 'Ask Illumine'}</span>
          </span>
        </button>
      )}

      {open && (
        <section
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Illumine assistant"
          aria-modal={fullscreen || undefined}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              if (fullscreen) setFullscreen(false)
              else close()
            } else if (e.key === 'Tab' && fullscreen) {
              trapFocus(e, panelRef.current)
            }
          }}
          style={panelStyle}
          className={cn(
            'font-tt-lakes fixed z-[120] flex flex-col overflow-hidden text-white backdrop-blur',
            fullscreen
              ? 'inset-0 h-dvh w-screen bg-[#070707]/98'
              : 'border border-[#7B61FF]/30 bg-[#0c0f1d]/95 shadow-[0_20px_60px_rgba(0,0,0,0.6)]',
            !fullscreen &&
              !rect &&
              'right-4 bottom-20 h-[min(560px,calc(100dvh-7rem))] w-[min(400px,calc(100vw-2rem))] sm:right-6 sm:bottom-24',
            layout.interacting && 'select-none',
          )}
        >
          {!fullscreen && <CornerBrackets />}
          {layout.canArrange && <ResizeHandles onStart={layout.startResize} />}

          <header
            onPointerDown={layout.startDrag}
            onDoubleClick={(e) => {
              if (!(e.target as HTMLElement).closest('button')) toggleFullscreen()
            }}
            className={cn(
              'flex shrink-0 items-center gap-1 border-b border-white/10 px-2 py-2',
              layout.canArrange && 'cursor-move',
            )}
          >
            <IconButton
              label={sidebarOpen ? 'Hide chat history' : 'Show chat history'}
              pressed={sidebarOpen}
              onClick={() => setSidebarOpen((v) => !v)}
            >
              <HistoryIcon />
            </IconButton>

            {messages.length > 0 && <Mascot mood={mood} size={40} className="shrink-0" />}
            <div className="min-w-0 flex-1 px-1">
              <p className="font-mechsuit truncate text-sm tracking-[0.1em] text-[#BEF3DF] uppercase">
                Ask Illumine
              </p>
              <p className="truncate font-mono text-[11px] text-white/50">
                {active ? active.title : 'Reunion questions, answered'}
              </p>
            </div>

            <IconButton label="New chat" onClick={newChat}>
              <PlusIcon />
            </IconButton>
            {layout.hasCustomLayout && !fullscreen && (
              <IconButton label="Reset size and position" onClick={layout.resetLayout}>
                <DockIcon />
              </IconButton>
            )}
            <IconButton
              label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              pressed={fullscreen}
              onClick={toggleFullscreen}
            >
              {fullscreen ? <CollapseIcon /> : <ExpandIcon />}
            </IconButton>
            <IconButton label="Close assistant" onClick={close}>
              <CloseIcon />
            </IconButton>
          </header>

          <div className="@container relative flex min-h-0 flex-1">
            {sidebarOpen && (
              <ChatSidebar
                sessions={sessions}
                activeId={store.activeId}
                onSelect={selectSession}
                onNew={newChat}
                onDelete={deleteSession}
                onDeleteAll={deleteAll}
              />
            )}

            <div className="flex min-w-0 flex-1 flex-col">
              <div
                ref={listRef}
                className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 text-sm"
                aria-live="polite"
                aria-busy={pending}
              >
                <div className={cn('space-y-3', fullscreen && 'mx-auto max-w-3xl')}>
                  {messages.length === 0 ? (
                    <div className="space-y-3">
                      <div className="flex justify-center">
                        <Mascot mood={greeting ? 'wink' : 'idle'} size={136} />
                      </div>
                      <p className="text-white/75">
                        Hi! I can answer questions about the Illumine 2026 reunion: the
                        schedule, the venue, the committee and who to contact.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {SUGGESTIONS.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => send(s)}
                            className="border border-[#7B61FF]/30 px-3 py-1.5 text-left text-xs text-white/75 transition-colors hover:border-[#BEF3DF] hover:text-white"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    messages.map((m, i) => {
                      const isLast = i === messages.length - 1
                      const streaming = pending && isLast
                      return (
                        <div
                          key={i}
                          className={cn('group/msg max-w-[85%]', m.role === 'user' && 'ml-auto')}
                        >
                          <div
                            className={cn(
                              'border px-3 py-2 break-words whitespace-pre-wrap',
                              m.role === 'user'
                                ? 'border-[#6265fe]/40 bg-[#6265fe]/20'
                                : 'border-white/10 bg-white/[0.04]',
                              m.error && 'border-red-500/40 text-red-300',
                            )}
                          >
                            {m.role === 'assistant' && !m.content && streaming ? (
                              <span className="font-mono text-xs text-white/50">Thinking…</span>
                            ) : m.role === 'assistant' && !m.error ? (
                              renderAnswer(m.content)
                            ) : (
                              m.content
                            )}
                          </div>
                          {m.role === 'assistant' && !streaming && m.content && (
                            <div className="mt-1 flex gap-3 font-mono text-[10px] tracking-wider text-white/40 uppercase">
                              {m.error ? (
                                isLast && (
                                  <button type="button" onClick={retry} className="hover:text-[#BEF3DF]">
                                    Retry
                                  </button>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => copy(m.content, i)}
                                  className="opacity-100 transition-opacity hover:text-[#BEF3DF] focus-visible:opacity-100 sm:opacity-0 sm:group-hover/msg:opacity-100"
                                >
                                  {copiedIndex === i ? 'Copied' : 'Copy'}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  send(input)
                }}
                className="border-t border-white/10 p-3"
              >
                <div className={cn(fullscreen && 'mx-auto max-w-3xl')}>
                  <div className="flex items-end gap-2">
                    <label htmlFor={`${panelId}-input`} className="sr-only">
                      Your question
                    </label>
                    <textarea
                      id={`${panelId}-input`}
                      ref={inputRef}
                      rows={1}
                      value={input}
                      maxLength={500}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          send(input)
                        }
                      }}
                      placeholder="Ask about the reunion…"
                      className="max-h-28 min-h-10 flex-1 resize-none border border-[#7B61FF]/30 bg-black/60 px-3 py-2 text-sm outline-none placeholder:text-white/35 focus:border-[#7B61FF]"
                    />
                    {pending ? (
                      <button
                        type="button"
                        onClick={stopStreaming}
                        className="h-10 border border-white/70 px-4 text-xs tracking-[0.18em] uppercase [clip-path:polygon(8px_0,100%_0,100%_calc(100%-8px),calc(100%-8px)_100%,0_100%,0_8px)] hover:border-[#BEF3DF] hover:text-[#BEF3DF]"
                      >
                        Stop
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!input.trim()}
                        className="h-10 bg-[#6265fe] px-4 text-xs tracking-[0.18em] uppercase [clip-path:polygon(8px_0,100%_0,100%_calc(100%-8px),calc(100%-8px)_100%,0_100%,0_8px)] hover:bg-[#7B61FF] disabled:opacity-40"
                      >
                        Send
                      </button>
                    )}
                  </div>
                  <p className="mt-2 font-mono text-[10px] leading-snug text-white/35">
                    AI answers from the reunion website and notes. Confirm dates, fees and policies
                    with the organising committee.
                  </p>
                </div>
              </form>
            </div>
          </div>
        </section>
      )}
    </>
  )
}

// --- Pieces -----------------------------------------------------------------

/** Keeps Tab / Shift+Tab inside the panel while it is fullscreen (modal). */
function trapFocus(e: React.KeyboardEvent, container: HTMLElement | null) {
  if (!container) return
  const focusable = [
    ...container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((el) => el.offsetParent !== null)
  if (focusable.length === 0) return
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

function IconButton({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string
  onClick: () => void
  pressed?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={cn(
        'shrink-0 cursor-pointer p-1.5 transition-colors hover:text-white',
        pressed ? 'text-[#BEF3DF]' : 'text-white/50',
      )}
    >
      {children}
    </button>
  )
}

const HANDLES: Array<{ dir: ResizeDir; className: string }> = [
  { dir: 'n', className: 'top-0 left-3 right-3 h-1.5 cursor-ns-resize' },
  { dir: 's', className: 'bottom-0 left-3 right-3 h-1.5 cursor-ns-resize' },
  { dir: 'e', className: 'right-0 top-3 bottom-3 w-1.5 cursor-ew-resize' },
  { dir: 'w', className: 'left-0 top-3 bottom-3 w-1.5 cursor-ew-resize' },
  { dir: 'nw', className: 'top-0 left-0 size-3 cursor-nwse-resize' },
  { dir: 'se', className: 'bottom-0 right-0 size-3 cursor-nwse-resize' },
  { dir: 'ne', className: 'top-0 right-0 size-3 cursor-nesw-resize' },
  { dir: 'sw', className: 'bottom-0 left-0 size-3 cursor-nesw-resize' },
]

function ResizeHandles({
  onStart,
}: {
  onStart: (dir: ResizeDir) => (e: React.PointerEvent) => void
}) {
  return (
    <>
      {HANDLES.map(({ dir, className }) => (
        <div
          key={dir}
          aria-hidden="true"
          onPointerDown={onStart(dir)}
          className={cn('absolute z-20 touch-none', className)}
        />
      ))}
    </>
  )
}

/** HUD-style corner marks, matching the site's bracketed panels. */
function CornerBrackets() {
  const base = 'pointer-events-none absolute size-2.5 border-[#BEF3DF]/70'
  return (
    <>
      <span aria-hidden="true" className={cn(base, 'top-0 left-0 border-t border-l')} />
      <span aria-hidden="true" className={cn(base, 'top-0 right-0 border-t border-r')} />
      <span aria-hidden="true" className={cn(base, 'bottom-0 left-0 border-b border-l')} />
      <span aria-hidden="true" className={cn(base, 'right-0 bottom-0 border-r border-b')} />
    </>
  )
}

function Svg({ children }: { children: React.ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

function CloseIcon() {
  return (
    <Svg>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  )
}

function PlusIcon() {
  return (
    <Svg>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  )
}

function HistoryIcon() {
  return (
    <Svg>
      <path d="M4 6h16M4 12h10M4 18h7" />
    </Svg>
  )
}

function ExpandIcon() {
  return (
    <Svg>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </Svg>
  )
}

function CollapseIcon() {
  return (
    <Svg>
      <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
    </Svg>
  )
}

function DockIcon() {
  return (
    <Svg>
      <rect x="4" y="4" width="16" height="16" />
      <path d="M13 13h7v7h-7z" />
    </Svg>
  )
}
