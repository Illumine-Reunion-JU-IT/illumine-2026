'use client'

import { useState } from 'react'
import { relativeTime, type Session } from './chatStore'

type Props = {
  sessions: Session[]
  activeId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onDeleteAll: () => void
}

/**
 * Saved chats. Slides over the conversation when the panel is narrow, and
 * sits beside it once the panel is at least 36rem wide (container query).
 */
export function ChatSidebar({ sessions, activeId, onSelect, onNew, onDelete, onDeleteAll }: Props) {
  const [confirmingClear, setConfirmingClear] = useState(false)

  return (
    <nav
      aria-label="Saved chats"
      className="absolute inset-0 z-10 flex flex-col border-white/10 bg-[#0c0f1d] @xl:static @xl:w-56 @xl:shrink-0 @xl:border-r @xl:bg-black/20"
    >
      <div className="p-3">
        <button
          type="button"
          onClick={onNew}
          className="flex w-full items-center justify-center gap-2 border border-[#7B61FF]/40 px-3 py-2 text-xs tracking-[0.18em] text-[#BEF3DF] uppercase transition-colors hover:border-[#BEF3DF] hover:bg-[#BEF3DF]/5"
        >
          <PlusIcon />
          New chat
        </button>
      </div>

      <p className="px-4 pb-2 font-mono text-[10px] tracking-[0.25em] text-[#7B61FF] uppercase">
        History
      </p>

      {sessions.length === 0 ? (
        <p className="px-4 text-xs text-white/40">Your chats will be saved here.</p>
      ) : (
        <ul className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
          {sessions.map((s) => {
            const active = s.id === activeId
            return (
              <li key={s.id} className="group relative">
                <button
                  type="button"
                  onClick={() => onSelect(s.id)}
                  aria-current={active ? 'true' : undefined}
                  className={
                    'w-full border-l-2 py-2 pr-8 pl-3 text-left transition-colors ' +
                    (active
                      ? 'border-[#BEF3DF] bg-white/[0.06] text-white'
                      : 'border-transparent text-white/70 hover:bg-white/[0.04] hover:text-white')
                  }
                >
                  <span className="block truncate text-[13px]">{s.title}</span>
                  <span className="block font-mono text-[10px] text-white/35">
                    {relativeTime(s.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(s.id)}
                  aria-label={`Delete chat: ${s.title}`}
                  className="absolute top-1/2 right-1 -translate-y-1/2 p-1.5 text-white/40 transition-opacity hover:text-red-300 focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <TrashIcon />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <div className="mt-auto border-t border-white/10 px-4 py-3">
        {sessions.length > 0 &&
          (confirmingClear ? (
            <div className="mb-2 flex items-center gap-2 text-[11px]">
              <span className="text-white/60">Delete all chats?</span>
              <button
                type="button"
                onClick={() => {
                  onDeleteAll()
                  setConfirmingClear(false)
                }}
                className="text-red-300 hover:text-red-200"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmingClear(false)}
                className="text-white/50 hover:text-white"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingClear(true)}
              className="mb-2 font-mono text-[10px] tracking-wider text-white/40 uppercase hover:text-red-300"
            >
              Clear history
            </button>
          ))}
        <p className="font-mono text-[10px] leading-snug text-white/30">
          Saved in this browser only.
        </p>
      </div>
    </nav>
  )
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
