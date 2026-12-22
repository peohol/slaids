/**
 * Et drag på scenen i nøkkelbilderedigeringen (§ 24.2 J): når et trykk blir et
 * drag, hvor det fester seg, og hvilken forskyvning det gir langs én akse.
 */

import type { AxisLimits } from '../../../domain/keyframes/offsets'
import type { Rect } from '../../../domain/types'
import type { DragAxis } from './axisLock'

/** Så langt må pekeren gå før et trykk er et drag, i skjermpiksler. Kortere er et trykk, også med Shift. */
export const DRAG_THRESHOLD_PX = 4

export function isDrag(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_THRESHOLD_PX
}

/** Så nær en midtlinje fester draget seg, i skjermpiksler. */
export const SNAP_PX = 8

/**
 * Forskyvningene et drag fester seg til langs én akse: den ordinære plassen,
 * og der midten av elementet står på sonens midtlinje. For innhold som fyller
 * sonen, er de samme sted; en venstrestilt tittel har begge.
 *
 * `box` er elementets boks på ordinær plass uten skygge, `zone` sonen det
 * hører til.
 */
export function snapOffsets(axis: DragAxis, box: Rect, zone: Rect): number[] {
  const middle = (rect: Rect): number => (axis === 'x' ? rect.x + rect.width / 2 : rect.y + rect.height / 2)
  return [...new Set([0, Math.round(middle(zone) - middle(box))])]
}

/**
 * Bevegelsen langs aksen etter at magneten har virket, og forskyvningen den
 * festet seg til, eller `null`. `reach` er `SNAP_PX` i slidens enheter.
 *
 * Magneten endrer bare det som vises, aldri den oppsamlede bevegelsen, så
 * elementet slipper taket så snart hånden er langt nok unna. En akse draget
 * ikke rører, fester seg aldri.
 */
export function snappedDelta(
  fromPx: number,
  delta: number,
  offsets: readonly number[],
  reach: number,
): { delta: number; snappedTo: number | null } {
  if (delta === 0) return { delta, snappedTo: null }
  const distance = (offset: number): number => Math.abs(fromPx + delta - offset)
  const nearest = offsets.reduce<number | null>(
    (best, offset) => (distance(offset) <= reach && (best === null || distance(offset) < distance(best)) ? offset : best),
    null,
  )
  return nearest === null ? { delta, snappedTo: null } : { delta: nearest - fromPx, snappedTo: nearest }
}

/** Kantene et element kan være forankret rett utenfor: den nedre og den øvre grensen på aksen. */
const EDGES = { x: ['left', 'right'], y: ['top', 'bottom'] } as const

export type AxisOffset<A extends DragAxis> = number | (typeof EDGES)[A][number]

/**
 * Forskyvningen langs én akse etter et drag på `delta`.
 *
 * Når draget når grensen, blir svaret kantnavnet og ikke tallet. Da er scenen,
 * kommandoene og agentene enige om at elementet er helt utenfor, og det blir
 * stående der når sonen senere endrer størrelse. Er elementet ikke flyttet
 * langs aksen, består det som var lagret, også en kantforankring.
 */
export function draggedOffset<A extends DragAxis>(
  axis: A,
  /** Det nøkkelbildet sier fra før, og hvor mange piksler det tilsvarer. */
  from: { stored: AxisOffset<A>; px: number },
  delta: number,
  limits: AxisLimits,
): AxisOffset<A> {
  if (delta === 0) return from.stored
  const px = Math.round(from.px + delta)
  const [low, high] = EDGES[axis]
  // 0 er alltid den ordinære plassen, også når noe over elementet alt har flyttet det helt ut.
  if (px === 0) return 0
  if (px <= limits.min) return low
  if (px >= limits.max) return high
  return px
}
