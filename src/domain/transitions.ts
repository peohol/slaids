/**
 * Overganger mellom slides (IMPLEMENTATION_PLAN.md § 24.1 A og B).
 *
 * Standarder og grenser, og hvordan én innstilling lagres: én skrivemåte, og
 * hva som ikke kan lagres. Delt av kommandoene, skjemaet og reparasjonen ved
 * innlasting, så de tre ikke kan være uenige. Arven – hvilken overgang en side
 * faktisk får – bygger på dette.
 */

import type { SlideTransition, SlideTransitionKind } from './types'

/** Overgangstypene, i den rekkefølgen de tilbys. */
export const TRANSITION_KINDS = ['none', 'crossfade', 'fade-through'] as const satisfies readonly SlideTransitionKind[]

/**
 * Standardvarigheten per animert overgangstype, i millisekunder. Toning via
 * nøytral bakgrunn er 400 ms til sammen: halvparten ut, halvparten inn.
 */
export const TRANSITION_DEFAULT_MS: Readonly<Record<Exclude<SlideTransitionKind, 'none'>, number>> = Object.freeze({
  crossfade: 250,
  'fade-through': 400,
})

/** Grensene en lagret overgangsvarighet holdes innenfor, i hele millisekunder. */
export const TRANSITION_MIN_MS = 100
export const TRANSITION_MAX_MS = 2000

/** Om en verdi er en av overgangstypene. */
export function isTransitionKind(value: unknown): value is SlideTransitionKind {
  return TRANSITION_KINDS.some((kind) => kind === value)
}

/**
 * Hvorfor en innstilling ikke kan lagres, eller `null` når den kan.
 *
 * En varighet er hele millisekunder innenfor grensene. `none` har ingen
 * varighet: et momentant skifte som «varer» noe, er en selvmotsigelse en
 * agent bør få høre om i stedet for at den stille forsvinner.
 */
export function transitionRefusal(transition: SlideTransition): string | null {
  if (!isTransitionKind(transition.kind)) return 'Ukjent overgangstype.'
  if (transition.durationMs === undefined) return null
  if (transition.kind === 'none') return 'En momentan overgang har ingen varighet.'
  const ms = transition.durationMs
  if (!Number.isInteger(ms) || ms < TRANSITION_MIN_MS || ms > TRANSITION_MAX_MS) {
    return `Varigheten må være hele millisekunder fra ${TRANSITION_MIN_MS} til ${TRANSITION_MAX_MS}.`
  }
  return null
}

/**
 * Innstillingen i lagret form: varigheten bare når den avviker fra typens
 * standard. Samme objekt når det allerede er på den formen.
 */
export function storedTransition(transition: SlideTransition): SlideTransition {
  const { kind, durationMs } = transition
  if (durationMs === undefined) return transition
  if (kind === 'none' || durationMs === TRANSITION_DEFAULT_MS[kind]) return { kind }
  return transition
}

/**
 * En lagret verdi lest leniently ved innlasting: gyldig gjøres til lagret
 * form, ugyldig blir `undefined` (arv). En innstilling er en pynt på
 * avspillingen, ikke innhold, så den er ikke verdt å gjøre et dokument
 * uåpnelig for; samme prinsipp som fargereparasjonen i `repairPresentation`.
 */
export function repairedTransition(value: unknown): SlideTransition | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as { kind?: unknown; durationMs?: unknown }
  if (!isTransitionKind(raw.kind)) return undefined
  if (raw.kind === 'none') return { kind: 'none' }
  const ms = raw.durationMs
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return { kind: raw.kind }
  const clamped = Math.round(Math.min(TRANSITION_MAX_MS, Math.max(TRANSITION_MIN_MS, ms)))
  return storedTransition({ kind: raw.kind, durationMs: clamped })
}
