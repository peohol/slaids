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

import { NODE_CORE } from './hitTest'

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
 * Hvor nær et annet punkt et grep tillates før det flyttes langs håndtaket:
 * grepets midte skal ligge klart utenfor punktets synlige midte.
 */
const OBSTACLE_CLEARANCE = NODE_CORE + 2
/** Korteste avstand grepet kan trekkes inn mot punktet sitt for å gi plass til et nabopunkt. */
const MIN_SHIFTED_DISTANCE = NODE_CORE + 6
/** Hvor langt forbi håndtakets ende grepet kan flyttes. */
const MAX_SHIFT_BEYOND = 2 * HIT_RADIUS
/** Oppløsning for søket langs håndtaket, i CSS-piksler. */
const SEARCH_STEP = 0.5

/**
 * Grepet for et håndtak fra `node` til `end`, i skjermkoordinater der
 * fargeflaten er `width × height`. `fallback` er retningen som brukes når
 * håndtaket har lengde 0. `obstacles` er de andre synlige punktene: ligger
 * grepet oppå ett av dem, flyttes det langs håndtakets linje til nærmeste
 * ledige sted (eller stedet med mest plass), så både punktet og håndtaket kan
 * treffes (se `pickTarget`). Draget følger pekeren uansett hvor grepet ligger.
 */
export function handleGrip(node: Point, end: Point, fallback: Point, width: number, height: number, obstacles: readonly Point[] = []): HandleGrip {
  const dx = end.x - node.x
  const dy = end.y - node.y
  const length = Math.hypot(dx, dy)
  const direction = length > 1e-6 ? { x: dx / length, y: dy / length } : fallback
  const preferred = Math.max(length, MIN_GRIP_DISTANCE)

  const place = (distance: number) => {
    const radius = Math.min(HIT_RADIUS, distance * HIT_SHARE)
    // Innenfor betjeningsflaten (et langt håndtak kan peke langt utenfor den).
    const clampTo = (v: number, size: number) => Math.min(size + GRIP_MARGIN - radius, Math.max(radius - GRIP_MARGIN, v))
    const grip = { x: clampTo(node.x + direction.x * distance, width), y: clampTo(node.y + direction.y * distance, height) }
    const clearance = obstacles.reduce((min, o) => Math.min(min, Math.hypot(grip.x - o.x, grip.y - o.y)), Infinity)
    return { grip, radius, clearance, distance }
  }

  let best = place(preferred)
  if (best.clearance < OBSTACLE_CLEARANCE) {
    const lower = Math.min(MIN_SHIFTED_DISTANCE, preferred)
    let roomiest = best
    let nearestFree: typeof best | null = null
    for (let distance = lower; distance <= preferred + MAX_SHIFT_BEYOND; distance += SEARCH_STEP) {
      const candidate = place(distance)
      if (candidate.clearance > roomiest.clearance) roomiest = candidate
      const free = candidate.clearance >= OBSTACLE_CLEARANCE
      if (free && (!nearestFree || Math.abs(distance - preferred) < Math.abs(nearestFree.distance - preferred))) nearestFree = candidate
    }
    best = nearestFree ?? roomiest
  }

  const moved = Math.hypot(best.grip.x - node.x, best.grip.y - node.y)
  return { grip: best.grip, radius: Math.max(0, Math.min(best.radius, moved - NODE_CLEARANCE)) }
}
