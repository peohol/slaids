/**
 * Hvor et håndtak gripes på skjermen. Et kort håndtak ligger nesten oppå
 * punktet sitt; da ville håndtakets treffsone dekket punktet (eller det
 * speilede håndtaket). Grepet flyttes derfor ut langs håndtakets retning til en
 * minsteavstand, og treffsonen er alltid mindre enn den avstanden. Dermed kan
 * punktet gripes i midten, og håndtakene hver for seg, uansett lengde.
 *
 * Grepet kan da havne litt utenfor fargeflaten (et punkt nær kanten med
 * håndtaket mot kanten). Betjeningsflaten er derfor `GRIP_MARGIN` større enn
 * fargeflaten på alle kanter, og grepet holdes alltid innenfor den.
 */

export interface Point {
  x: number
  y: number
}

/** Største treffsone for punkter og håndtak, i CSS-piksler (god for fingre). */
export const HIT_RADIUS = 18
/** Minste avstand fra punktet til håndtakets grep, i CSS-piksler. */
export const MIN_GRIP_DISTANCE = 24
/** Andelen av avstanden til punktet som håndtakets treffsone får bruke. */
const HIT_SHARE = 0.6
/**
 * Hvor langt betjeningsflaten går utenfor fargeflaten. Så stor at grepet til et
 * kort håndtak, med hele treffsonen, alltid får plass.
 */
export const GRIP_MARGIN = Math.ceil(MIN_GRIP_DISTANCE * (1 + HIT_SHARE))
/** Fri avstand mellom punktet og kanten av en håndtakssone, også når grepet er holdt innenfor flaten. */
const NODE_CLEARANCE = MIN_GRIP_DISTANCE * (1 - HIT_SHARE)

export interface HandleGrip {
  /** Der grepet tegnes og gripes. */
  grip: Point
  /** Treffsonens radius rundt grepet. */
  radius: number
}

/**
 * Grepet for et håndtak fra `node` til `end`, i skjermkoordinater der
 * fargeflaten er `width × height`. `fallback` er retningen som brukes når
 * håndtaket har lengde 0.
 */
export function handleGrip(node: Point, end: Point, fallback: Point, width: number, height: number): HandleGrip {
  const dx = end.x - node.x
  const dy = end.y - node.y
  const length = Math.hypot(dx, dy)
  const direction = length > 1e-6 ? { x: dx / length, y: dy / length } : fallback
  const distance = Math.max(length, MIN_GRIP_DISTANCE)
  const radius = Math.min(HIT_RADIUS, distance * HIT_SHARE)
  // Innenfor betjeningsflaten (et langt håndtak kan peke langt utenfor den).
  const clampTo = (v: number, size: number) => Math.min(size + GRIP_MARGIN - radius, Math.max(radius - GRIP_MARGIN, v))
  const grip = {
    x: clampTo(node.x + direction.x * distance, width),
    y: clampTo(node.y + direction.y * distance, height),
  }
  const moved = Math.hypot(grip.x - node.x, grip.y - node.y)
  return { grip, radius: Math.max(0, Math.min(radius, moved - NODE_CLEARANCE)) }
}
