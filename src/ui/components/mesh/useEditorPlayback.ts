/**
 * Avspillingen i mesh-editoren (§ 14.2, etappe 3): hvor langt forløpet har
 * kommet, og om det spilles. Klokkene integreres med hastigheten som gjelder
 * i hvert bilde (`advancePlayback`), så en endret hastighet ikke får bildet
 * til å hoppe; i en sømløs løkke følger de tiden (`playbackClock`), som i
 * prototypen. Klokken går bare mens det spilles og fanen vises; et bilde som
 * tar for lang tid (fanen var skjult, maskinen hang), teller ikke som tid.
 * Med «redusert bevegelse» i systemet begynner den på pause.
 *
 * Avspillingen er flyktig: den lagres aldri, og «Frys» bruker bildet som vises.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { advancePlayback, PLAYBACK_START, playbackClock, type AnimationClock, type AnimationSettings, type PlaybackState } from '../../../domain/mesh'

/** Et bilde som tar lenger enn dette, teller ikke som tid. */
const MAX_STEP_SECONDS = 0.1

const STILL: AnimationClock = { motion: 0, color: 0 }

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export interface EditorPlayback {
  /** Medgått tid i sekunder, til visningen. */
  time: number
  /** Klokkene bildet som vises, tegnes med. */
  clock: AnimationClock
  playing: boolean
  setPlaying: (playing: boolean) => void
  /** Tilbake til begynnelsen (stillbildet). */
  restart: () => void
}

export function useEditorPlayback(animation: AnimationSettings | null): EditorPlayback {
  const [state, setState] = useState<PlaybackState>(PLAYBACK_START)
  const [playing, setPlaying] = useState(() => !prefersReducedMotion())
  // Hastigheten som gjelder nå, lest i hvert bilde uten å starte løkken på nytt.
  const current = useRef(animation)
  useEffect(() => {
    current.current = animation
  }, [animation])
  const running = animation !== null && playing

  useEffect(() => {
    if (!running) return
    let handle = 0
    let last: number | null = null
    const tick = (now: number) => {
      const settings = current.current
      if (last !== null && settings) {
        const step = Math.min(MAX_STEP_SECONDS, (now - last) / 1000)
        setState((before) => advancePlayback(before, settings, step))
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

  const restart = useCallback(() => setState(PLAYBACK_START), [])
  // Det samme bildet gir de samme klokkene, så bildet ikke regnes ut på nytt uten grunn.
  const clock = useMemo(() => (animation ? playbackClock(state, animation) : STILL), [state, animation])
  return {
    time: animation ? state.time : 0,
    clock,
    playing,
    setPlaying,
    restart,
  }
}
