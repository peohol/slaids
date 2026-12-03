/**
 * Gjennomsiktighet og bakgrunnsuskarphet for kortflater (§ 14.3).
 *
 * En kortflate – et kort uten tittel, innholdet i et kort med tittel og
 * tittelplaten – kan få fyllet sitt tegnet med redusert dekkevne og slidens
 * bakgrunn uskarp bak seg. Effekten gjelder bare flaten: tekst, bilder,
 * skillelinjer, kantlinjer og skygger tegnes som før, og den endrer verken
 * plassbehov, sonegeometri eller hvor man kan klikke.
 *
 * Etappe 1 (teknisk utprøving) har bare tegningen og grensene her. Temaets
 * fire innstillinger, overstyringer per kort, arv og lagring kommer i etappe
 * 2 og skal lese de samme grensene og den samme valideringen.
 */

/** Effekten på én kortflate. */
export interface SurfaceEffect {
  /** Fyllets dekkevne samlet, 0–1. */
  opacity: number
  /** Radiusen til bakgrunnsuskarpheten i slidens koordinater (1600 × 900), i px. */
  blur: number
}

/** Effektene på de to typene kortflater. */
export interface CardSurfaceEffects {
  /** Kort uten tittel og innholdet i kort med tittel. */
  card: SurfaceEffect
  /** Tittelplaten i kort med tittel og kort med tittel og bilde. */
  cardTitle: SurfaceEffect
}

/** Ingen effekt: heldekkende fyll, skarp bakgrunn. Temaets standard. */
export const NEUTRAL_SURFACE_EFFECT: SurfaceEffect = Object.freeze({ opacity: 1, blur: 0 })

export const NEUTRAL_CARD_SURFACE_EFFECTS: CardSurfaceEffects = Object.freeze({
  card: NEUTRAL_SURFACE_EFFECT,
  cardTitle: NEUTRAL_SURFACE_EFFECT,
})

export const SURFACE_OPACITY_RANGE = Object.freeze({ min: 0, max: 1 })

/**
 * Uskarphetens grenser, felles for alle innganger.
 *
 * Øvre grense er foreløpig 40 px; den fastsettes etter målingene i etappe 1
 * (se `docs/CARD_SURFACE_EFFECTS_TRIAL.md`).
 */
export const SURFACE_BLUR_RANGE = Object.freeze({ min: 0, max: 40 })

function inRange(value: unknown, range: { min: number; max: number }): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= range.min && value <= range.max
}

/** Hvorfor en verdi ikke er en gyldig effekt, eller `null` når den er det. */
export function surfaceEffectRefusal(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return 'Effekten må være et objekt med opacity og blur.'
  const { opacity, blur } = value as Record<string, unknown>
  if (!inRange(opacity, SURFACE_OPACITY_RANGE)) {
    return `opacity må være et tall fra ${SURFACE_OPACITY_RANGE.min} til ${SURFACE_OPACITY_RANGE.max}.`
  }
  if (!inRange(blur, SURFACE_BLUR_RANGE)) {
    return `blur må være et tall fra ${SURFACE_BLUR_RANGE.min} til ${SURFACE_BLUR_RANGE.max} px.`
  }
  return null
}

/**
 * Lagene en flate tegnes med, eller `null` når den tegnes nøyaktig som før.
 *
 * En heldekkende flate trenger verken eget fyllag eller filter: uskarpheten
 * bak den kan ikke ses og beregnes ikke. Ellers tegnes fyllet som et eget lag
 * med `fillOpacity` (0 = intet fyllag), og uskarpheten som et eget lag bak det
 * når `blur` er positiv. Innstillingene endres ikke av dette – de beholdes
 * også når den ene gjør den andre usynlig.
 */
export function surfaceLayers(effect: SurfaceEffect): { fillOpacity: number; blur: number } | null {
  if (effect.opacity >= SURFACE_OPACITY_RANGE.max) return null
  return { fillOpacity: Math.max(0, effect.opacity), blur: Math.max(0, effect.blur) }
}
