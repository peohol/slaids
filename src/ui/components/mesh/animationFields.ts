/**
 * Animasjonens innstillinger slik editoren viser dem (§ 14.2, etappe 3):
 * formatene og glidebryternes grenser, felles for innstillingene for hele
 * gradienten (`MeshAnimationPanel`) og ett punkts egne regler (`MeshNodeRules`).
 */

import { MAX_CHROMA_VARIATION, MAX_HUE_VARIATION, MAX_LIGHTNESS_VARIATION, type OverrideField } from '../../../domain/mesh'

export const percent = (v: number) => `${Math.round(v * 100)} %`
export const speed = (v: number) => (v === 0 ? 'står stille' : `${v.toFixed(2).replace('.', ',')}×`)

export interface VariationField {
  label: string
  max: number
  step: number
  format: (v: number) => string
}

/** Fargevariasjonen: fargetone, fargestyrke og lyshet. */
export const COLOR_VARIATION_FIELDS: Record<OverrideField, VariationField> = {
  hue: { label: 'Fargetone', max: MAX_HUE_VARIATION, step: 1, format: (v) => `±${Math.round(v)}°` },
  chroma: { label: 'Fargestyrke', max: MAX_CHROMA_VARIATION, step: 0.002, format: (v) => `±${v.toFixed(3).replace('.', ',')}` },
  lightness: { label: 'Lyshet', max: MAX_LIGHTNESS_VARIATION, step: 0.005, format: (v) => `±${Math.round(v * 100)} %` },
}
