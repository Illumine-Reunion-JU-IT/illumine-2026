'use client'

import { useEffect, useRef, useState } from 'react'
import type { MascotScene, Mood } from './mascotScene'

export type { Mood }

type Props = {
  mood: Mood
  /** Rendered size in CSS pixels (square). */
  size: number
  className?: string
}

/**
 * The Ask Illumine mascot, rendered with three.js.
 *
 * - three.js is imported on demand once the browser is idle, so it never
 *   lands in the main bundle or slows the page's first load.
 * - Rendering pauses when the mascot is off-screen or the tab is hidden.
 * - With prefers-reduced-motion it draws a still frame per mood change.
 * - Without WebGL it renders nothing (the UI around it still works).
 */
export function Mascot({ mood, size, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef<MascotScene | null>(null)
  const moodRef = useRef(mood)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    moodRef.current = mood
    sceneRef.current?.setMood(mood)
  }, [mood])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let frame = 0
    let visible = true
    let last = performance.now()
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const loop = (now: number) => {
      const scene = sceneRef.current
      if (!scene || cancelled) return
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      scene.render(dt)
      if (!reducedMotion && visible && !document.hidden) frame = requestAnimationFrame(loop)
    }
    const start = () => {
      cancelAnimationFrame(frame)
      last = performance.now()
      frame = requestAnimationFrame(loop)
    }

    // Wait until the browser is idle, so the three.js chunk never competes
    // with the page's own loading.
    const whenIdle = new Promise<void>((resolve) => {
      if ('requestIdleCallback' in window) requestIdleCallback(() => resolve(), { timeout: 2500 })
      else setTimeout(resolve, 1200)
    })

    whenIdle
      .then(() => (cancelled ? Promise.reject(new Error('unmounted')) : import('./mascotScene')))
      .then(({ createMascot }) => {
        if (cancelled) return
        const scene = createMascot(canvas)
        scene.resize(size, size)
        scene.setMood(moodRef.current)
        sceneRef.current = scene
        // Settle into the pose before the first visible frame.
        scene.render(0.5)
        start()
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) start()
    })
    observer.observe(canvas)
    const onVisibility = () => {
      if (!document.hidden) start()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      sceneRef.current?.dispose()
      sceneRef.current = null
    }
  }, [size])

  // With reduced motion the loop stops after one frame; redraw on mood change.
  useEffect(() => {
    const scene = sceneRef.current
    if (scene && window.matchMedia('(prefers-reduced-motion: reduce)').matches) scene.render(0.5)
  }, [mood])

  if (failed) return null
  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
      style={{ width: size, height: size }}
    />
  )
}
