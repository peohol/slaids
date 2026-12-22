/**
 * Navn og korte tekster for nøkkelbilder, skrevet likt i arbeidsflaten, på
 * scenen og i filmstripen (§ 24.2 J).
 */

import { KEYFRAME_DEFAULT_MS } from '../../../domain/keyframes/model'
import type { KeyframeEasing, KeyframeEntry } from '../../../domain/keyframes/types'
import { formatNumber } from '../../components/gradient/format'

export const keyframeName = (index: number): string => `Nøkkelbilde ${index + 1}`

/** «0,3 s». */
export const seconds = (ms: number): string => `${formatNumber(ms / 1000)} s`

/** Hva som starter overgangen inn til et nøkkelbilde, og hvor lenge den varer: «Klikk · 0,3 s». */
export function transitionSummary({ start, waitMs = 0, durationMs = KEYFRAME_DEFAULT_MS }: KeyframeEntry = {}): string {
  const begins = start !== 'auto' ? 'Klikk' : waitMs > 0 ? `Etter ${seconds(waitMs)}` : 'Automatisk'
  return `${begins} · ${durationMs > 0 ? seconds(durationMs) : 'med en gang'}`
}

export const EASING_LABELS: Readonly<Record<KeyframeEasing, string>> = {
  linear: 'Jevn',
  'ease-in': 'Myk start',
  'ease-out': 'Myk avslutning',
  'ease-in-out': 'Myk start og avslutning',
  spring: 'Sprett',
}
