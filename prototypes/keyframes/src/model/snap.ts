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

export interface Magnet {
  /**
   * Forflytningen etter festet. `candidates` er forflytningene som setter et av
   * elementene på midten; den nærmeste innenfor `reach` vinner.
   */
  pull(travel: number, candidates: readonly number[], reach: number): number
}

/**
 * Festet langs én akse gjennom ett drag. Det virker først når draget har
 * beveget seg minst `start` langs aksen, så et drag på tvers ikke drar med seg
 * en liten forskyvning. Står elementet på midten fra før, holdes det der.
 */
export function createMagnet(start: number): Magnet {
  let awake = false
  return {
    pull(travel, candidates, reach) {
      awake ||= Math.abs(travel) >= start
      const near = candidates.filter((candidate) => Math.abs(candidate - travel) <= reach && (awake || candidate === 0))
      return near.length === 0 ? travel : near.reduce((best, candidate) => (Math.abs(candidate - travel) < Math.abs(best - travel) ? candidate : best))
    },
  }
}
