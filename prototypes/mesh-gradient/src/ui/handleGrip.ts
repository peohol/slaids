/**
 * Hvor et håndtak gripes på skjermen. Et kort håndtak ligger nesten oppå
 * punktet sitt; da ville håndtakets treffsone dekket punktet (eller det
 * speilede håndtaket). Grepet flyttes derfor ut langs håndtakets retning til en
 * minsteavstand, og treffsonen er alltid mindre enn den avstanden. Dermed kan
 * punktet gripes i midten, og håndtakene hver for seg, uansett lengde.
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

export interface HandleGrip {
  /** Der grepet tegnes og gripes. */
  grip: Point
  /** Treffsonens radius rundt grepet. */
  radius: number
}

/**
 * Grepet for et håndtak fra `node` til `end` (skjermkoordinater). `fallback` er
 * retningen som brukes når håndtaket har lengde 0.
 */
export function handleGrip(node: Point, end: Point, fallback: Point): HandleGrip {
  const dx = end.x - node.x
  const dy = end.y - node.y
  const length = Math.hypot(dx, dy)
  const direction = length > 1e-6 ? { x: dx / length, y: dy / length } : fallback
  const distance = Math.max(length, MIN_GRIP_DISTANCE)
  return {
    grip: { x: node.x + direction.x * distance, y: node.y + direction.y * distance },
    radius: Math.min(HIT_RADIUS, distance * HIT_SHARE),
  }
}
