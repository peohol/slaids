/**
 * Midtlinjene et drag fester seg til: en magnet, ikke en sperre. Festet endrer
 * bare det som vises og lagres. Bevegelsen under regnes videre, så elementet
 * tar igjen pekeren med en gang den er forbi.
 */

import type { Rect } from '../../../../src/domain/types'

/** Forskyvningene et element fester seg i, og sonen midtlinjene tegnes i. */
export interface SnapPoints {
  x: readonly number[]
  y: readonly number[]
  zone: Rect
}

/**
 * Forflytningen langs én akse etter festet. `candidates` er forflytningene som
 * setter et av elementene på midten; den nærmeste innenfor `reach` vinner.
 */
export function snapTravel(travel: number, candidates: readonly number[], reach: number): number {
  const near = candidates.filter((candidate) => Math.abs(candidate - travel) <= reach)
  return near.length === 0 ? travel : near.reduce((best, candidate) => (Math.abs(candidate - travel) < Math.abs(best - travel) ? candidate : best))
}
