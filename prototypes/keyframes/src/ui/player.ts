/** Kobler avspillingen til slidene slik de er tegnet på scenen eller i «Vis». */

import type { RefObject } from 'react'
import type { Keyframes } from '../model/keyframes'
import { Playback, type PlaybackHost, type Position } from '../model/playback'
import type { SlidePainter } from '../render/painter'
import { playTransition, reversed } from '../render/transition'

/** Pausen ved et klikk når alt spilles uten trykk. */
const UNATTENDED_PAUSE = 800

/** Et øyeblikk i utgangspunktet, så øyet rekker å se hva som endrer seg. */
const ONCE_PAUSE = 250

export interface PlayerOptions {
  painter: RefObject<SlidePainter | null>
  slides: () => readonly { id: string; keyframes: Keyframes }[]
  start: Position
  /** Spill også nøkkelbildene som ellers venter på et klikk. */
  unattended?: boolean
  /** Bare den første overgangen. */
  once?: boolean
  onPosition(position: Position): void
  onEnded?(): void
}

export function createPlayer({ painter, slides, start, unattended = false, once = false, onPosition, onEnded }: PlayerOptions): Playback {
  const frameAt = ({ slide, keyframe }: Position) => slides()[slide].keyframes[keyframe]
  /** Sliden kan være på vei inn: vent til den er tegnet. */
  const whenDrawn = (position: Position, run: (painter: SlidePainter) => ReturnType<PlaybackHost['play']>): ReturnType<PlaybackHost['play']> => {
    let running: ReturnType<PlaybackHost['play']> | null = null
    let frame = 0
    const attempt = (): void => {
      const current = painter.current
      if (current?.slideId === slides()[position.slide].id) running = run(current)
      else frame = requestAnimationFrame(attempt)
    }
    attempt()
    return {
      finish: () => running?.finish(),
      cancel: () => {
        cancelAnimationFrame(frame)
        running?.cancel()
      },
    }
  }
  const move = (position: Position, timing: 'forward' | 'back', done: () => void) =>
    whenDrawn(position, (current) => {
      const target = frameAt(position)
      const back = timing === 'back' ? frameAt({ ...position, keyframe: position.keyframe + 1 }) : null
      onPosition(position)
      return playTransition(current, current.visuals, current.resolve(target), back ? reversed(back) : target, done)
    })

  return new Playback(
    {
      slideCount: () => slides().length,
      stateCount: (slide) => Math.max(1, slides()[slide].keyframes.length),
      autoWait: (position) => {
        if (once) return position.keyframe === start.keyframe + 1 ? ONCE_PAUSE : null
        const keyframe = frameAt(position)
        if (keyframe.start === 'auto') return keyframe.wait
        return unattended ? UNATTENDED_PAUSE : null
      },
      show: (position) => {
        const current = painter.current
        if (current?.slideId === slides()[position.slide].id) current.paint(current.resolve(frameAt(position)))
        onPosition(position)
      },
      play: (position, done) => move(position, 'forward', done),
      playBack: (position, done) => move(position, 'back', done),
      rested: once || unattended ? onEnded : undefined,
      ended: onEnded,
    },
    start,
  )
}
