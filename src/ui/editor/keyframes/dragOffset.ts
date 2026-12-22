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
export const SNAP_PX = 10

/**
 * Bevegelsene et drag fester seg ved langs én akse: der elementet står på sin
 * ordinære plass, og der midten av det står på sonens midtlinje. For innhold
 * som fyller sonen, er de samme sted; en venstrestilt tittel har begge.
 *
 * `fromPx` er forskyvningen da draget startet, `box` elementets boks på
 * ordinær plass uten skygge, og `zone` sonen det hører til. Dras flere
 * samtidig, gjelder stoppene til alle.
 */
export function snapStops(axis: DragAxis, fromPx: number, box: Rect, zone: Rect): number[] {
  const middle = (rect: Rect): number => (axis === 'x' ? rect.x + rect.width / 2 : rect.y + rect.height / 2)
  return [...new Set([0, Math.round(middle(zone) - middle(box))])].map((offset) => offset - fromPx)
}

/**
 * Stoppet draget står fast i, eller `null`: det nærmeste innenfor `SNAP_PX`.
 * `scale` er skjermpiksler per enhet på sliden.
 *
 * `awake` sier om draget har beveget seg langs aksen (`wakes`). Før det drar
 * ikke magneten i den: ellers ville en liten forskyvning nedover hoppet til
 * midten når elementet dras bortover. Står elementet på et stopp fra før,
 * holdes det der.
 *
 * Magneten endrer bare det som vises og lagres, aldri den oppsamlede
 * bevegelsen (`AxisDrag`), så elementet tar igjen pekeren når den går videre.
 */
export function snapStop(delta: number, stops: readonly number[], scale: number, awake: boolean): number | null {
  const distance = (stop: number): number => Math.abs(delta - stop)
  return stops
    .filter((stop) => (awake || stop === 0) && distance(stop) * scale <= SNAP_PX)
    .reduce<number | null>((best, stop) => (best === null || distance(stop) < distance(best) ? stop : best), null)
}

/** Om en bevegelse på `delta` langs en akse er stor nok til å vekke magneten. Den er våken resten av draget. */
export function wakes(delta: number, scale: number): boolean {
  return Math.abs(delta) * scale >= DRAG_THRESHOLD_PX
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
