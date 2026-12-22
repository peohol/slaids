/** Korte tekster om nøkkelbilder, skrevet likt i filmstripen og i arbeidsflaten. */

import type { Keyframe } from '../model/types'

const SECONDS = new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 2 })

export const seconds = (ms: number): string => `${SECONDS.format(ms / 1000)} s`

/** Hva som starter overgangen, og hvor lenge den varer. */
export function transitionSummary({ start, wait, duration }: Keyframe): string {
  const begins = start === 'click' ? 'Klikk' : wait > 0 ? `Etter ${seconds(wait)}` : 'Automatisk'
  return `${begins} · ${duration > 0 ? seconds(duration) : 'med en gang'}`
}

export const keyframeName = (index: number): string => `Nøkkelbilde ${index + 1}`
