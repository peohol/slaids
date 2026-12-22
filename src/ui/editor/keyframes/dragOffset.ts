/**
 * Et drag på scenen i nøkkelbilderedigeringen (§ 24.2 J): når et trykk blir et
 * drag, og hvilken forskyvning draget gir langs én akse.
 */

import type { DragAxis } from './axisLock'

/** Så langt må pekeren gå før et trykk er et drag, i skjermpiksler. Kortere er et trykk, også med Shift. */
export const DRAG_THRESHOLD_PX = 4

export function isDrag(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_THRESHOLD_PX
}

/** Kantene et element kan være forankret rett utenfor: den nedre og den øvre grensen på aksen. */
const EDGES = { x: ['left', 'right'], y: ['top', 'bottom'] } as const

export type AxisOffset<A extends DragAxis> = number | (typeof EDGES)[A][number]

/** Hvor langt elementet kan flyttes langs aksen. Ved hver grense er det akkurat helt utenfor sliden. */
export interface OffsetLimits {
  min: number
  max: number
}

/**
 * Forskyvningen langs én akse etter et drag på `delta`.
 *
 * Når draget grensen, blir svaret kantnavnet og ikke tallet. Da er scenen,
 * kommandoene og agentene enige om at elementet er helt utenfor, og det blir
 * stående der når sonen senere endrer størrelse. Er elementet ikke flyttet
 * langs aksen, består det som var lagret, også en kantforankring.
 */
export function draggedOffset<A extends DragAxis>(
  axis: A,
  /** Det nøkkelbildet sier fra før, og hvor mange piksler det tilsvarer. */
  from: { stored: AxisOffset<A>; px: number },
  delta: number,
  limits: OffsetLimits,
): AxisOffset<A> {
  if (delta === 0) return from.stored
  const exact = from.px + delta
  const px = Math.round(exact)
  const [low, high] = EDGES[axis]
  // 0 er alltid den ordinære plassen, også når noe over elementet alt har flyttet det helt ut.
  if (px === 0) return 0
  if (Math.min(exact, px) <= limits.min) return low
  if (Math.max(exact, px) >= limits.max) return high
  return px
}
