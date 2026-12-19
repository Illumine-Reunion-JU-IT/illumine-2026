'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { renderAnswer } from './renderAnswer'

type Message = { role: 'user' | 'assistant'; content: string; error?: boolean }

/** Joins class names, skipping falsy values. */
const cn = (...classes: Array<string | false | null | undefined>) =>
  classes.filter(Boolean).join(' ')

const STORAGE_KEY = 'illumine-chat'

const SUGGESTIONS = [
  'How do I register?',
  'What happens on each day?',
  'Is there a registration fee?',
  'Who can I contact?',
]

export function ChatWidget() {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [pending, setPending] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  // Keep the conversation across page navigations within the tab.
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY)
      if (saved) setMessages(JSON.parse(saved))
    } catch {}
  }, [])

  useEffect(() => {
    if (pending) return
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.filter((m) => !m.error)))
    } catch {}
  }, [messages, pending])

  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages, open])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  const close = useCallback(() => {
    setOpen(false)
    launcherRef.current?.focus()
  }, [])

  const send = useCallback(
    async (text: string) => {
      const question = text.trim()
      if (!question || pending) return

      const history = messages.filter((m) => !m.error)
      const outgoing: Message[] = [...history, { role: 'user', content: question }]
      setMessages([...outgoing, { role: 'assistant', content: '' }])
      setInput('')
      setPending(true)

      const controller = new AbortController()
      abortRef.current = controller

      const setLast = (update: (m: Message) => Message) =>
        setMessages((prev) =>
          // Empty when the user cleared the chat mid-answer.
          prev.length ? [...prev.slice(0, -1), update(prev[prev.length - 1])] : prev,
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
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          const chunk = decoder.decode(value, { stream: true })
          if (chunk) setLast((m) => ({ ...m, content: m.content + chunk }))
        }

        setLast((m) =>
          m.content.trim()
            ? m
            : { ...m, error: true, content: 'No answer came back. Please try again.' },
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
        abortRef.current = null
        setPending(false)
      }
    },
    [messages, pending],
  )

  const reset = () => {
    abortRef.current?.abort()
    setMessages([])
    inputRef.current?.focus()
  }

  return (
    <>
      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-controls={panelId}
        className={cn(
          '[clip-path:polygon(12px_0,100%_0,100%_calc(100%-12px),calc(100%-12px)_100%,0_100%,0_12px)] bg-[#6265fe] text-white hover:bg-[#7B61FF] fixed right-4 bottom-4 z-50 inline-flex items-center gap-2',
          'px-5 py-3 text-xs font-medium tracking-[0.18em] uppercase shadow-[0_0_24px_rgba(123,97,255,0.45)]',
          'transition-colors duration-200 sm:right-6 sm:bottom-6',
        )}
      >
        {open ? <CloseIcon /> : <ChatIcon />}
        <span>{open ? 'Close' : 'Ask Illumine'}</span>
      </button>

      {open && (
        <section
          id={panelId}
          role="dialog"
          aria-label="Illumine assistant"
          onKeyDown={(e) => e.key === 'Escape' && close()}
          className={cn(
            '[clip-path:polygon(10px_0,calc(100%-10px)_0,100%_10px,100%_calc(100%-10px),calc(100%-10px)_100%,10px_100%,0_calc(100%-10px),0_10px)] bg-[#0c0f1d]/95 border-[#7B61FF]/30 font-tt-lakes fixed right-4 bottom-20 z-50 flex flex-col border text-white backdrop-blur',
            'h-[min(560px,calc(100dvh-7rem))] w-[min(400px,calc(100vw-2rem))] sm:right-6 sm:bottom-24',
          )}
        >
          <header className="border-white/10 flex items-center justify-between border-b px-4 py-3">
            <div>
              <p className="font-mechsuit text-sm text-[#BEF3DF] tracking-[0.18em] uppercase">Ask Illumine</p>
              <p className="text-white/50 font-mono text-[11px]">Reunion questions, answered</p>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={reset}
                  className="text-white/50 hover:text-white px-2 py-1 font-mono text-[11px] tracking-wider uppercase"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={close}
                aria-label="Close assistant"
                className="text-white/50 hover:text-white p-1"
              >
                <CloseIcon />
              </button>
            </div>
          </header>

          <div
            ref={listRef}
            className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm"
            aria-live="polite"
            aria-busy={pending}
          >
            {messages.length === 0 ? (
              <div className="space-y-3">
                <p className="text-white/75">
                  Hi! I can answer questions about the Illumine 2026 reunion: schedule, registration
                  and who to contact.
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      className="border-[#7B61FF]/30 text-white/75 hover:border-[#BEF3DF] hover:text-white border px-3 py-1.5 text-left text-xs transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, i) => (
                <div
                  key={i}
                  className={cn(
                    'max-w-[85%] px-3 py-2 break-words whitespace-pre-wrap',
                    m.role === 'user'
                      ? 'bg-[#6265fe]/20 border-[#6265fe]/40 ml-auto border'
                      : 'bg-white/[0.04] border-white/10 border',
                    m.error && 'border-red-500/40 text-red-300',
                  )}
                >
                  {m.role === 'assistant' && !m.content && pending ? (
                    <span className="text-white/50 font-mono text-xs">Thinking…</span>
                  ) : m.role === 'assistant' && !m.error ? (
                    renderAnswer(m.content)
                  ) : (
                    m.content
                  )}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              send(input)
            }}
            className="border-white/10 border-t p-3"
          >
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
                className="bg-black/60 border-[#7B61FF]/30 placeholder:text-white/35 focus:border-[#7B61FF] max-h-28 min-h-10 flex-1 resize-none border px-3 py-2 text-sm outline-none"
              />
              {pending ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="[clip-path:polygon(8px_0,100%_0,100%_calc(100%-8px),calc(100%-8px)_100%,0_100%,0_8px)] border-white/70 hover:border-[#BEF3DF] hover:text-[#BEF3DF] h-10 border px-4 text-xs tracking-[0.18em] uppercase"
                >
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="[clip-path:polygon(8px_0,100%_0,100%_calc(100%-8px),calc(100%-8px)_100%,0_100%,0_8px)] bg-[#6265fe] hover:bg-[#7B61FF] h-10 px-4 text-xs tracking-[0.18em] uppercase disabled:opacity-40"
                >
                  Send
                </button>
              )}
            </div>
            <p className="text-white/35 mt-2 font-mono text-[10px] leading-snug">
              AI answers from the reunion notes. Confirm dates, fees and policies with the
              organising committee.
            </p>
          </form>
        </section>
      )}
    </>
  )
}

function ChatIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 5h16v11H9l-5 4V5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 6l12 12M18 6 6 18"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  )
}
