/**
 * Shift-låsen under et drag (§ 24.2 J): bevegelsen følger bare den aksen hånden
 * beveger seg langs nå.
 *
 * Forskyvningen bygges av hver enkelt bevegelse, aldri av avstanden til der
 * draget startet. Skifter låsen akse, eller trykkes eller slippes Shift midt i
 * draget, fortsetter objektet derfor alltid fra der det står.
 *
 * Retningen leses av den siste bevegelsen: de siste 110 ms, eller lenger
 * tilbake når hånden går så sakte at det ikke er blitt 5 px på den tiden. Uten
 * det siste ville et langsomt, nøyaktig drag aldri fått valgt akse.
 *
 * Alt er i slidens enheter. Tilstanden endres aldri; hvert pekerpunkt gir en ny.
 */

export type DragAxis = 'x' | 'y'

/** Hvor langt tilbake retningen leses når hånden beveger seg i vanlig fart. */
export const AXIS_WINDOW_MS = 110
/** Lengst tilbake retningen leses når hånden går sakte. Eldre bevegelse teller aldri. */
export const AXIS_SLOW_WINDOW_MS = 1000
/** Minste samlede bevegelse i vinduet før en akse velges eller skiftes. */
export const AXIS_MIN_TRAVEL = 5
/** Så mange ganger større må den andre aksen være før låsen skifter; nær 45 grader står den. */
export const AXIS_SWITCH_RATIO = 1.8

/** Et pekerpunkt i slidens enheter, med tidspunktet i ms. */
export interface DragPoint {
  x: number
  y: number
  at: number
}

interface Travel {
  dx: number
  dy: number
  at: number
}

export interface AxisDrag {
  /** Forskyvningen siden draget startet. */
  readonly dx: number
  readonly dy: number
  /** Aksen bevegelsen er låst til; `null` uten Shift og til hånden har vist en retning. */
  readonly axis: DragAxis | null
  readonly last: DragPoint
  /** Den siste bevegelsen, eldst først. */
  readonly recent: readonly Travel[]
}

export function startAxisDrag(point: DragPoint): AxisDrag {
  return { dx: 0, dy: 0, axis: null, last: point, recent: [] }
}

/** Neste tilstand når pekeren er kommet til `point`, med eller uten Shift nede. */
export function moveAxisDrag(drag: AxisDrag, point: DragPoint, locked: boolean): AxisDrag {
  const step: Travel = { dx: point.x - drag.last.x, dy: point.y - drag.last.y, at: point.at }
  const recent = [...drag.recent.filter((travel) => point.at - travel.at <= AXIS_SLOW_WINDOW_MS), step]
  const axis = locked ? axisOf(recent, point.at, drag.axis) : null
  return {
    dx: drag.dx + (axis === 'x' || !locked ? step.dx : 0),
    dy: drag.dy + (axis === 'y' || !locked ? step.dy : 0),
    axis,
    last: point,
    recent,
  }
}

function axisOf(recent: readonly Travel[], now: number, current: DragAxis | null): DragAxis | null {
  // Netto bevegelse, så små rykk fram og tilbake ikke teller.
  let x = 0
  let y = 0
  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const travel = recent[index]
    if (now - travel.at > AXIS_WINDOW_MS && Math.hypot(x, y) >= AXIS_MIN_TRAVEL) break
    x += travel.dx
    y += travel.dy
  }
  if (Math.hypot(x, y) < AXIS_MIN_TRAVEL) return current
  const horizontal = Math.abs(x)
  const vertical = Math.abs(y)
  if (current === 'x') return vertical >= horizontal * AXIS_SWITCH_RATIO ? 'y' : 'x'
  if (current === 'y') return horizontal >= vertical * AXIS_SWITCH_RATIO ? 'x' : 'y'
  return horizontal >= vertical ? 'x' : 'y'
}
