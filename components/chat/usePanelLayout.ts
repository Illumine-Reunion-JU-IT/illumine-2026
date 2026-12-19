'use client'

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

/**
 * Position, size and fullscreen state for the chat panel.
 *
 * Docked (rect === null) means the default bottom-right placement from CSS.
 * The first drag or resize converts it to an explicit rect, which is clamped
 * to the viewport and remembered in localStorage. Dragging and resizing are
 * desktop-only (pointer: fine and ≥ 640px wide); fullscreen works everywhere.
 */

export type Rect = { x: number; y: number; w: number; h: number }
export type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

const STORAGE_KEY = 'illumine-chat-layout:v1'
const MIN_W = 320
const MIN_H = 380
const MARGIN = 8

function clampRect(r: Rect): Rect {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const w = Math.min(Math.max(r.w, MIN_W), vw - MARGIN * 2)
  const h = Math.min(Math.max(r.h, MIN_H), vh - MARGIN * 2)
  return {
    w,
    h,
    x: Math.min(Math.max(r.x, MARGIN), vw - w - MARGIN),
    y: Math.min(Math.max(r.y, MARGIN), vh - h - MARGIN),
  }
}

function resized(start: Rect, dir: ResizeDir, dx: number, dy: number): Rect {
  let { x, y, w, h } = start
  if (dir.includes('e')) w = start.w + dx
  if (dir.includes('s')) h = start.h + dy
  if (dir.includes('w')) {
    w = Math.max(start.w - dx, MIN_W)
    x = start.x + start.w - w // keep the right edge still
  }
  if (dir.includes('n')) {
    h = Math.max(start.h - dy, MIN_H)
    y = start.y + start.h - h // keep the bottom edge still
  }
  return { x, y, w, h }
}

export function usePanelLayout(panelRef: React.RefObject<HTMLElement | null>) {
  const [rect, setRect] = useState<Rect | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [canArrange, setCanArrange] = useState(false)
  const [interacting, setInteracting] = useState(false)
  const rectRef = useRef<Rect | null>(null)
  useEffect(() => {
    rectRef.current = rect
  }, [rect])

  // Restore the saved layout and track whether drag/resize make sense here.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Rect | null
      if (saved && [saved.x, saved.y, saved.w, saved.h].every(Number.isFinite)) {
        setRect(clampRect(saved))
      }
    } catch {}

    const query = window.matchMedia('(min-width: 640px) and (pointer: fine)')
    const update = () => setCanArrange(query.matches)
    update()
    query.addEventListener('change', update)

    const onResize = () => setRect((r) => (r ? clampRect(r) : r))
    window.addEventListener('resize', onResize)
    return () => {
      query.removeEventListener('change', update)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  const persist = (r: Rect | null) => {
    try {
      if (r) localStorage.setItem(STORAGE_KEY, JSON.stringify(r))
      else localStorage.removeItem(STORAGE_KEY)
    } catch {}
  }

  /** Runs a pointer gesture: `apply` maps the pointer delta to a new rect. */
  const track = useCallback(
    (e: ReactPointerEvent, apply: (start: Rect, dx: number, dy: number) => Rect) => {
      const panel = panelRef.current
      if (!panel || e.button !== 0) return
      e.preventDefault()
      const box = panel.getBoundingClientRect()
      const start: Rect = rectRef.current ?? { x: box.left, y: box.top, w: box.width, h: box.height }
      const originX = e.clientX
      const originY = e.clientY
      setInteracting(true)

      let latest = start
      const move = (ev: PointerEvent) => {
        latest = clampRect(apply(start, ev.clientX - originX, ev.clientY - originY))
        setRect(latest)
      }
      const end = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        setInteracting(false)
        persist(latest)
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    },
    [panelRef],
  )

  const startDrag = useCallback(
    (e: ReactPointerEvent) => {
      if (!canArrange || fullscreen) return
      // Let buttons in the header be buttons.
      if ((e.target as HTMLElement).closest('button')) return
      track(e, (start, dx, dy) => ({ ...start, x: start.x + dx, y: start.y + dy }))
    },
    [canArrange, fullscreen, track],
  )

  const startResize = useCallback(
    (dir: ResizeDir) => (e: ReactPointerEvent) => {
      if (!canArrange || fullscreen) return
      e.stopPropagation()
      track(e, (start, dx, dy) => resized(start, dir, dx, dy))
    },
    [canArrange, fullscreen, track],
  )

  const resetLayout = useCallback(() => {
    setRect(null)
    persist(null)
  }, [])

  return {
    /** Explicit geometry, or null for the docked default. Ignored in fullscreen. */
    rect: canArrange && !fullscreen ? rect : null,
    hasCustomLayout: canArrange && rect !== null,
    fullscreen,
    setFullscreen,
    canArrange: canArrange && !fullscreen,
    interacting,
    startDrag,
    startResize,
    resetLayout,
  }
}
