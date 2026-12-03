/**
 * Avspillingen i mesh-editoren (§ 14.2, etappe 3): hvor langt forløpet har
 * kommet, i sekunder, og om det spilles. Klokken går bare mens det spilles og
 * fanen vises; et bilde som tar for lang tid (fanen var skjult, maskinen hang),
 * teller ikke som tid. Med «redusert bevegelse» i systemet begynner den på
 * pause.
 *
 * Tiden er flyktig: den lagres aldri, og «Frys» bruker den som vises.
 */

import { useCallback, useEffect, useState } from 'react'

/** Et bilde som tar lenger enn dette, teller ikke som tid. */
const MAX_STEP_SECONDS = 0.1

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export interface EditorPlayback {
  time: number
  playing: boolean
  setPlaying: (playing: boolean) => void
  /** Tilbake til begynnelsen (t = 0, stillbildet). */
  restart: () => void
}

export function useEditorPlayback(animated: boolean): EditorPlayback {
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(() => !prefersReducedMotion())
  const running = animated && playing

  useEffect(() => {
    if (!running) return
    let handle = 0
    let last: number | null = null
    const tick = (now: number) => {
      if (last !== null) {
        const step = Math.min(MAX_STEP_SECONDS, (now - last) / 1000)
        setTime((before) => before + step)
      }
      last = now
      handle = requestAnimationFrame(tick)
    }
    const start = () => {
      if (document.visibilityState === 'hidden' || handle) return
      last = null
      handle = requestAnimationFrame(tick)
    }
    const stop = () => {
      cancelAnimationFrame(handle)
      handle = 0
    }
    const visibility = () => (document.visibilityState === 'hidden' ? stop() : start())
    document.addEventListener('visibilitychange', visibility)
    start()
    return () => {
      stop()
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [running])

  const restart = useCallback(() => setTime(0), [])
  return { time: animated ? time : 0, playing, setPlaying, restart }
}
