/**
 * Hva et trykk i forhåndsvisningen treffer. Treffsonene til punkter og håndtak
 * kan overlappe (tette rutenett, korte håndtak, sammenpressede punkter), så
 * valget gjøres samlet for alle mål i stedet for etter tegnerekkefølge:
 *
 * 1. Et trykk innenfor den synlige midten av et punkt (`NODE_CORE`) treffer
 *    alltid det nærmeste slike punktet – også når et håndtak ligger over.
 * 2. Ellers treffer det målet med nærmest midtpunkt blant dem som har trykket
 *    innenfor treffsonen sin. Overlappende soner deles dermed på midten.
 *
 * Ligger to synlige grep likevel oppå hverandre, kan punktet velges fra
 * panelet («Punkt»), og håndtaksgrepene legges unna andre punkter (se
 * `handleGrip`).
 */

import type { Point } from './handleGrip'

/** Radius for den synlige midten av et punkt (ringen rundt valgt punkt), i CSS-piksler. */
export const NODE_CORE = 10

export interface HitTarget<T> {
  kind: 'node' | 'handle'
  center: Point
  radius: number
  value: T
}

export function pickTarget<T>(pointer: Point, targets: readonly HitTarget<T>[]): HitTarget<T> | null {
  const distance = (t: HitTarget<T>) => Math.hypot(pointer.x - t.center.x, pointer.y - t.center.y)
  const nearest = (accept: (t: HitTarget<T>, d: number) => boolean) => {
    let best: HitTarget<T> | null = null
    let bestDistance = Infinity
    for (const t of targets) {
      const d = distance(t)
      if (accept(t, d) && d < bestDistance) {
        best = t
        bestDistance = d
      }
    }
    return best
  }
  return nearest((t, d) => t.kind === 'node' && d <= NODE_CORE) ?? nearest((t, d) => d <= t.radius)
}
