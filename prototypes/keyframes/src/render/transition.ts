/** Spiller én overgang: fra tilstanden som står, til et nøkkelbilde. */

import { fadeProgress, moveProgress, panelProgress } from '../model/easing'
import type { Visuals } from '../model/geometry'
import { stateOf } from '../model/keyframes'
import type { Easing, Keyframe } from '../model/types'
import type { PaintedVisual, PaintedVisuals, SlidePainter } from './painter'

interface Part {
  id: string
  /** Kan være midt i en overgang som ble avbrutt. */
  from: PaintedVisual
  to: PaintedVisual
  easing: Easing
  delay: number
  duration: number
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

function changed(a: PaintedVisual, b: PaintedVisual): boolean {
  return a.toward !== undefined || a.opacity !== b.opacity || a.x !== b.x || a.y !== b.y || a.align !== b.align || a.down !== b.down || a.written !== b.written
}

function alignAt(from: PaintedVisual, to: PaintedVisual, progress: number): PaintedVisual['toward'] {
  // En avbrutt justering går tilbake samme vei som den kom.
  if (from.toward && from.align === to.align) return { ...from.toward, progress: from.toward.progress * (1 - progress) }
  return from.align === to.align ? undefined : { align: to.align, progress }
}

/** Tilstanden til ett element `elapsed` ms inn i overgangen. */
export function visualAt(part: Part, elapsed: number, reduced: boolean): PaintedVisual {
  const { from, to, easing } = part
  const t = part.duration > 0 ? Math.min(1, Math.max(0, (elapsed - part.delay) / part.duration)) : elapsed >= part.delay ? 1 : 0
  if (t >= 1) return to
  const fade = fadeProgress(easing, t)
  // Redusert bevegelse: alt skifter på plass med en gang, og bare opasiteten tones.
  if (reduced) return { ...to, opacity: lerp(from.opacity, to.opacity, fade) }
  if (t <= 0) return from
  const move = moveProgress(easing, t)
  return {
    opacity: lerp(from.opacity, to.opacity, fade),
    x: lerp(from.x, to.x, move),
    y: lerp(from.y, to.y, move),
    align: from.align,
    toward: alignAt(from, to, fade),
    down: lerp(from.down, to.down, panelProgress(easing, t)),
    written: lerp(from.written, to.written, fade),
  }
}

/** Tilbake går det aldri saktere enn dette, uansett hvor lang overgangen er framover. */
const BACK_DURATION = 300

/** Overgangen inn til `leaving`, spilt baklengs: samlet, rask og uten forsinkelser. */
export function reversed(leaving: Keyframe): Keyframe {
  return { ...leaving, states: {}, duration: Math.min(BACK_DURATION, leaving.duration), easing: 'ease-in-out' }
}

export function playTransition(
  painter: SlidePainter,
  from: PaintedVisuals,
  to: Visuals,
  /** Varigheten og forløpet, med elementenes egne. */
  keyframe: Keyframe,
  done: () => void,
): { finish(): void; cancel(): void } {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const parts: Part[] = []
  for (const [id, target] of to) {
    const start = from.get(id) ?? target
    if (!changed(start, target)) continue
    const timing = stateOf(keyframe, id).timing
    parts.push({
      id,
      from: start,
      to: target,
      easing: timing?.easing ?? keyframe.easing,
      delay: timing?.delay ?? 0,
      duration: timing?.duration ?? keyframe.duration,
    })
  }
  const total = Math.max(0, ...parts.map((part) => part.delay + part.duration))
  let frame = 0
  const land = (): void => {
    cancelAnimationFrame(frame)
    painter.paint(to)
    done()
  }
  if (total === 0) {
    land()
    return { finish: () => undefined, cancel: () => undefined }
  }
  const visuals = new Map<string, PaintedVisual>(to)
  let start: number | null = null
  const step = (now: number): void => {
    start ??= now
    const elapsed = now - start
    if (elapsed >= total) {
      land()
      return
    }
    for (const part of parts) visuals.set(part.id, visualAt(part, elapsed, reduced))
    painter.paint(visuals, false)
    frame = requestAnimationFrame(step)
  }
  for (const part of parts) visuals.set(part.id, visualAt(part, 0, reduced))
  painter.paint(visuals, false)
  frame = requestAnimationFrame(step)
  return { finish: land, cancel: () => cancelAnimationFrame(frame) }
}
