/**
 * Hastighetsforløpene i en overgang mellom to nøkkelbilder
 * (IMPLEMENTATION_PLAN.md § 24.2 F).
 *
 * Hvert forløp er én kubisk Bézier-kurve, og tabellen under er det eneste
 * stedet den står. Både CSS-verdien nettleseren animerer med og funksjonen
 * koden sampler, leses derfra, så de to kan ikke komme i utakt.
 */

import type { KeyframeEasing, PropertyTrack } from './types'

type Bezier = readonly [x1: number, y1: number, x2: number, y2: number]

const CURVES: Readonly<Record<KeyframeEasing, Bezier>> = Object.freeze({
  linear: [0, 0, 1, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
  // Går omtrent 10 % over målet én gang og legger seg så til ro.
  spring: [0.34, 1.56, 0.64, 1],
})

/** Forløpet som CSS, for `animation-timing-function` og Web Animations. */
export function easingCss(easing: KeyframeEasing): string {
  return easing === 'linear' ? 'linear' : `cubic-bezier(${CURVES[easing].join(', ')})`
}

/** Én koordinat på kurven for parameteren `s`; endepunktene er 0 og 1. */
function coordinate(a: number, b: number, s: number): number {
  const rest = 1 - s
  return 3 * rest * rest * s * a + 3 * rest * s * s * b + s * s * s
}

/** Halveringer nok til at feilen er langt under én slide-px på et helt lerret. */
const BISECTIONS = 30

/**
 * Hvor langt bevegelsen er kommet når andelen `time` (0–1) av varigheten er
 * gått. 0 er utgangspunktet og 1 er målet; bare `spring` går over 1 underveis.
 */
export function easingProgress(easing: KeyframeEasing, time: number): number {
  if (!(time > 0)) return 0
  if (time >= 1) return 1
  if (easing === 'linear') return time
  const [x1, y1, x2, y2] = CURVES[easing]
  // x er strengt voksende i `s` for alle kurvene, så halvering finner alltid punktet.
  let low = 0
  let high = 1
  for (let i = 0; i < BISECTIONS; i += 1) {
    const middle = (low + high) / 2
    if (coordinate(x1, x2, middle) < time) low = middle
    else high = middle
  }
  return coordinate(y1, y2, (low + high) / 2)
}

type TrackEasing = Pick<PropertyTrack, 'property' | 'easing'>

/**
 * Et tittelpanel har innholdspanelet rett inntil endestillingen, og en justert
 * tittel har slidekanten eller kortkanten der. Ingen av dem kan gå forbi uten
 * at det åpner seg en glipe eller teksten kuttes. De spretter tilbake i stedet:
 * delen av kurven som går over målet, speiles.
 */
function bounces({ property, easing }: TrackEasing): boolean {
  return easing === 'spring' && (property === 'panel' || property === 'align')
}

/** Kurven for det som ville sprettet tilbake, i en nettleser som ikke kan tegne den speilede. */
const WITHOUT_BOUNCE: KeyframeEasing = 'ease-out'

/**
 * Fremdriften i et spor når andelen `time` av varigheten er gått, slik
 * `trackEasingCss` tegner det. `linearStops`: se der.
 */
export function trackProgress(track: TrackEasing, time: number, linearStops: boolean): number {
  if (!bounces(track)) return easingProgress(track.easing, time)
  return linearStops ? 1 - Math.abs(1 - easingProgress(track.easing, time)) : easingProgress(WITHOUT_BOUNCE, time)
}

/** Rette stykker en speilet kurve deles i; avviket fra kurven er under 1 % av bevegelsen. */
const BOUNCE_STEPS = 60

function bounceCss(track: TrackEasing): string {
  const stops = Array.from({ length: BOUNCE_STEPS + 1 }, (_, i) => trackProgress(track, i / BOUNCE_STEPS, true))
  return `linear(${stops.map((stop) => Number(stop.toFixed(4))).join(', ')})`
}

/**
 * Fremdriften i et spor som CSS. Den samme som `trackProgress`.
 *
 * Safari før 17.2 kjenner ikke `linear(…)`, og Web Animations avviser en
 * ukjent kurve. Uten `linearStops` lander det som ellers spretter tilbake,
 * derfor mykt. Den som spiller bevegelsen, må alltid si hva nettleseren kan.
 */
export function trackEasingCss(track: TrackEasing, linearStops: boolean): string {
  if (!bounces(track)) return easingCss(track.easing)
  return linearStops ? bounceCss(track) : easingCss(WITHOUT_BOUNCE)
}
