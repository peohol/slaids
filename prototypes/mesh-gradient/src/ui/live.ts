/**
 * Det som vises akkurat nå, delt mellom forhåndsvisningen (som eier
 * avspillingsløkken) og panelene (som fryser, eksporterer og går i
 * fullskjerm). Bevisst utenfor React-tilstanden: det endrer seg i hvert bilde.
 */

import type { MeshFrame } from '../../../../src/domain/mesh'

export const live: {
  frame: MeshFrame | null
  /** Sekunder avspilt siden klokken sist ble nullstilt. */
  time: number
  enterFullscreen: () => void
} = {
  frame: null,
  time: 0,
  enterFullscreen: () => {},
}
