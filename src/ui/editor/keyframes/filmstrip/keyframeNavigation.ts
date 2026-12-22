/**
 * Veien gjennom nøkkelbildene med pil opp og ned, og videre til nabosliden når
 * de tar slutt (§ 24.2 J).
 */

import { slideKeyframes } from '../../../../domain/keyframes/pose'
import type { Slide } from '../../../../domain/types'

/** Nøkkelbildet `delta` steg fra det valgte, eller `null` når steget går ut av sliden. */
export function neighbouringKeyframe(slide: Slide, keyframeId: string | null, delta: number): string | null {
  const keyframes = slideKeyframes(slide)
  // Uten et gyldig valg står flaten på det første.
  const at = Math.max(0, keyframes.findIndex(({ id }) => id === keyframeId))
  return keyframes[at + delta]?.id ?? null
}

/** Nøkkelbildet en slide åpnes på når man kommer til den med `delta`: forfra det første, bakfra det siste. */
export function arrivalKeyframe(slide: Slide, delta: number): string | null {
  return slideKeyframes(slide).at(delta < 0 ? -1 : 0)?.id ?? null
}
