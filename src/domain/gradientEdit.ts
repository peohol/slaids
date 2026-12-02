/**
 * Redigering av en gradient som rene funksjoner (IMPLEMENTATION_PLAN.md § 14.1,
 * etappe 2).
 *
 * Gradienteditoren er bare et grensesnitt over disse: hvert håndtak, hvert
 * tallfelt og hver knapp regner ut den nye gradienten her, fra gradienten slik
 * den var da handlingen begynte. Det gjør hvert drag til én ren funksjon av
 * utgangspunktet og hvor langt pekeren er flyttet, og det gjør at agentene i
 * etappe 4 kan bruke nøyaktig de samme reglene.
 *
 * Felles for alle:
 *
 *  - **Resultatet er alltid normalisert** (`normalizeGradient`): én
 *    skrivemåte, to desimaler, første farge fra 0 og siste til 100.
 *  - **Ingenting krysser en nabo.** En farge, en kant eller en overgang som
 *    flyttes, stopper ved naboen; rekkefølgen langs aksen endres bare av
 *    `moveStopOrder`, som bytter farger mellom plassene.
 *  - **Det som ikke kan gjøres, gjør ingenting.** En handling som ikke gir
 *    mening (fjerne en av de to siste fargene, flytte et midtpunkt i en skarp
 *    overgang) gir samme objekt tilbake, så kalleren kan se at ingenting skjedde.
 */

import {
  DEFAULT_GRADIENT_ANGLE,
  DEFAULT_GRADIENT_CENTER,
  DEFAULT_TRANSITION_MIDPOINT,
  MAX_GRADIENT_ASPECT_RATIO,
  GRADIENT_POSITION_STEP,
  MAX_GRADIENT_STOPS,
  MIN_GRADIENT_ASPECT_RATIO,
  MIN_GRADIENT_STOPS,
  gradientColorAt,
  normalizeGradient,
  roundGradientPosition,
  rgbToHex,
  transitionPositionForWeight,
  transitionWeight,
  transitionWidth,
  type Gradient,
  type GradientStop,
  type GradientType,
} from './gradient'

/** Det minste et midtpunkt kan ligge fra kanten av overgangen. */
export const MIN_EDITABLE_MIDPOINT = GRADIENT_POSITION_STEP
export const MAX_EDITABLE_MIDPOINT = 100 - MIN_EDITABLE_MIDPOINT

/** Hvilken kant av en farges intervall. */
export type StopEdge = 'start' | 'end'

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/**
 * Den normaliserte formen av et redigert utkast. Utkastet bygges alltid av en
 * gyldig gradient med grensene respektert, så en avvisning her er en feil i
 * denne fila; da beholdes originalen heller enn å miste brukerens gradient.
 */
function settle<G extends Gradient>(original: G, draft: Gradient): G {
  const result = normalizeGradient(draft)
  return result.ok ? (result.value as G) : original
}

function withStops<G extends Gradient>(gradient: G, stops: GradientStop[], midpoints = gradient.midpoints): G {
  return settle(gradient, { ...gradient, stops, midpoints })
}

/** Hvor langt farge `index` kan strekke seg: fra den forriges slutt til den nestes start. */
export function stopRoom(gradient: Gradient, index: number): { min: number; max: number } {
  const { stops } = gradient
  return {
    min: index > 0 ? stops[index - 1].end : 0,
    max: index < stops.length - 1 ? stops[index + 1].start : 100,
  }
}

/**
 * Hvor en farges håndtak står på aksen: midt i intervallet – eller, for den
 * første og den siste fargen, som alltid strekker seg til kanten av aksen, ved
 * den kanten som kan flyttes. Der står håndtaket over det et drag flytter.
 */
export function stopHandlePosition(gradient: Gradient, index: number): number {
  const stop = gradient.stops[index]
  if (index === 0) return stop.end
  if (index === gradient.stops.length - 1) return stop.start
  return (stop.start + stop.end) / 2
}

/**
 * Flytt en farge `delta` prosentpoeng langs aksen med intervallet sitt. Den
 * første og den siste fargen strekker seg alltid til enden av aksen, så for
 * dem flyttes bare den andre kanten.
 */
export function moveStop<G extends Gradient>(gradient: G, index: number, delta: number): G {
  const stops = gradient.stops.map((stop) => ({ ...stop }))
  const stop = stops[index]
  const { min, max } = stopRoom(gradient, index)
  const last = stops.length - 1
  if (index === 0) stop.end = clamp(stop.end + delta, stop.start, max)
  else if (index === last) stop.start = clamp(stop.start + delta, min, stop.end)
  else {
    const shift = clamp(delta, min - stop.start, max - stop.end)
    stop.start += shift
    stop.end += shift
  }
  return withStops(gradient, stops)
}

/**
 * Flytt én kant av en farges intervall til `position`. Starten til den første
 * fargen og slutten til den siste ligger fast i aksens ender.
 */
export function moveStopEdge<G extends Gradient>(gradient: G, index: number, edge: StopEdge, position: number): G {
  const last = gradient.stops.length - 1
  if ((edge === 'start' && index === 0) || (edge === 'end' && index === last)) return gradient
  const stops = gradient.stops.map((stop) => ({ ...stop }))
  const stop = stops[index]
  const { min, max } = stopRoom(gradient, index)
  if (edge === 'start') stop.start = clamp(position, min, stop.end)
  else stop.end = clamp(position, stop.start, max)
  return withStops(gradient, stops)
}

/**
 * Flytt en hel overgang – begge kantene like mye – `delta` prosentpoeng. Den
 * stopper når en av de to fargene den ligger mellom, er krympet til et punkt.
 */
export function moveTransition<G extends Gradient>(gradient: G, index: number, delta: number): G {
  const stops = gradient.stops.map((stop) => ({ ...stop }))
  const before = stops[index]
  const after = stops[index + 1]
  const shift = clamp(delta, before.start - before.end, after.end - after.start)
  before.end += shift
  after.start += shift
  return withStops(gradient, stops)
}

/** Sett midtpunktet i overgang `index`. En skarp overgang har ingen å flytte. */
export function setMidpoint<G extends Gradient>(gradient: G, index: number, midpoint: number): G {
  if (transitionWidth(gradient, index) === 0) return gradient
  const midpoints = gradient.midpoints.map((value, i) =>
    i === index ? clamp(midpoint, MIN_EDITABLE_MIDPOINT, MAX_EDITABLE_MIDPOINT) : value,
  )
  return settle(gradient, { ...gradient, midpoints })
}

/** Gi farge `index` en ny farge. */
export function setStopColor<G extends Gradient>(gradient: G, index: number, color: string): G {
  const stops = gradient.stops.map((stop, i) => (i === index ? { ...stop, color } : stop))
  return withStops(gradient, stops)
}

/**
 * Legg til en farge i `position`, uten at gradienten endrer utseende: midt i
 * en farges intervall deles intervallet i to med samme farge; i en overgang
 * får den nye fargen blandingen som allerede er der, og de to nye overgangene
 * får midtpunktene som gir nøyaktig samme blandingskurve som før. (Kurven er
 * en projektiv avbildning, og en bit av den, strukket ut, er det også – så den
 * kan alltid deles uten at noe flytter seg.)
 *
 * Gir også hvor den nye fargen havnet, så editoren kan velge den – eller `-1`
 * når ingen farge kan legges til uten at gradienten endrer seg (eller det
 * alt er så mange farger som en gradient kan ha).
 */
export function addStop<G extends Gradient>(gradient: G, position: number): { gradient: G; index: number } {
  const { stops, midpoints } = gradient
  if (stops.length >= MAX_GRADIENT_STOPS) return { gradient, index: -1 }
  // Først der fargen faktisk kan lagres – farge og kurve regnes ut derfra. En
  // overgang uten et lagringsbart punkt inni seg kan ikke deles; da havner
  // punktet på en av kantene og deler den fargens intervall i stedet, som
  // heller ikke endrer noe.
  const at = roundGradientPosition(clamp(position, 0, 100))
  const inside = stops.findIndex((stop) => stop.start <= at && at <= stop.end)
  if (inside >= 0) {
    const stop = stops[inside]
    const nextStops = [
      ...stops.slice(0, inside),
      { ...stop, end: at },
      { ...stop, start: at },
      ...stops.slice(inside + 1),
    ]
    const nextMidpoints = [...midpoints.slice(0, inside), DEFAULT_TRANSITION_MIDPOINT, ...midpoints.slice(inside)]
    return { gradient: withStops(gradient, nextStops, nextMidpoints), index: inside + 1 }
  }
  const transition = stops.findIndex((stop, i) => i < stops.length - 1 && stop.end < at && at < stops[i + 1].start)
  const from = stops[transition].end
  const width = transitionWidth(gradient, transition)
  const midpoint = midpoints[transition]
  const t = (at - from) / width
  const weight = transitionWeight(t, midpoint)
  // Der blandingen er halvveis mot den nye fargen, i hver av de to delene.
  const firstHalf = transitionPositionForWeight(weight / 2, midpoint) / t
  const secondHalf = (transitionPositionForWeight((1 + weight) / 2, midpoint) - t) / (1 - t)
  const color = rgbToHex(gradientColorAt(gradient, at))
  const nextStops = [
    ...stops.slice(0, transition + 1),
    { color, start: at, end: at },
    ...stops.slice(transition + 1),
  ]
  const nextMidpoints = [
    ...midpoints.slice(0, transition),
    clamp(firstHalf * 100, MIN_EDITABLE_MIDPOINT, MAX_EDITABLE_MIDPOINT),
    clamp(secondHalf * 100, MIN_EDITABLE_MIDPOINT, MAX_EDITABLE_MIDPOINT),
    ...midpoints.slice(transition + 1),
  ]
  const next = withStops(gradient, nextStops, nextMidpoints)
  // Midtpunktene lagres med to desimaler. Ved et svært skjevt midtpunkt er det
  // ikke nok til å treffe kurven; da legges ingen farge til.
  if (!sameAlong(gradient, next, from, width, midpoint)) return { gradient, index: -1 }
  return { gradient: next, index: transition + 1 }
}

/** Hvor mye en kanal (0–255) kan avvike når en overgang deles: litt over avrundingen til hex. */
const SPLIT_TOLERANCE = 1
const SPLIT_SAMPLES = 256

/**
 * Om to gradienter har de samme fargene i overgangen som begynner i `from`.
 * Prøvene står både jevnt langs overgangen og jevnt langs blandingen, så de
 * også treffer der et skjevt midtpunkt gjør kurven bratt.
 */
function sameAlong(a: Gradient, b: Gradient, from: number, width: number, midpoint: number): boolean {
  for (let i = 0; i <= SPLIT_SAMPLES; i++) {
    const share = i / SPLIT_SAMPLES
    for (const t of [share, transitionPositionForWeight(share, midpoint)]) {
      const x = gradientColorAt(a, from + width * t)
      const y = gradientColorAt(b, from + width * t)
      if (Math.max(Math.abs(x.r - y.r), Math.abs(x.g - y.g), Math.abs(x.b - y.b)) > SPLIT_TOLERANCE) return false
    }
  }
  return true
}

/**
 * Hvor «Legg til farge» legger den nye fargen: midt i den bredeste overgangen,
 * eller – når ingen overgang er bred nok til å deles – midt i det bredeste
 * intervallet.
 */
export function roomiestPosition(gradient: Gradient): number {
  const { stops } = gradient
  let best = { width: -1, position: 50 }
  for (let i = 0; i < stops.length - 1; i++) {
    const width = transitionWidth(gradient, i)
    if (width > best.width) best = { width, position: roundGradientPosition(stops[i].end + width / 2) }
  }
  // En overgang må ha et lagringsbart punkt inni seg for å kunne deles.
  if (best.width >= 2 * GRADIENT_POSITION_STEP) return best.position
  for (const stop of stops) {
    const width = stop.end - stop.start
    if (width > best.width) best = { width, position: roundGradientPosition(stop.start + width / 2) }
  }
  return best.position
}

/**
 * Fjern farge `index`. Naboene møtes i én overgang med jevn blanding; fjernes
 * den første eller den siste, strekker den neste seg ut til enden av aksen.
 * Færre enn to farger er ikke en gradient, så de to siste kan ikke fjernes.
 */
export function removeStop<G extends Gradient>(gradient: G, index: number): G {
  const { stops, midpoints } = gradient
  if (stops.length <= MIN_GRADIENT_STOPS) return gradient
  const nextStops = stops.filter((_, i) => i !== index)
  const last = stops.length - 1
  const nextMidpoints =
    index === 0
      ? midpoints.slice(1)
      : index === last
        ? midpoints.slice(0, -1)
        : [...midpoints.slice(0, index - 1), DEFAULT_TRANSITION_MIDPOINT, ...midpoints.slice(index + 1)]
  return withStops(gradient, nextStops, nextMidpoints)
}

/**
 * Ordne fargene: flytt fargen på plass `from` til plass `to`. Plassene – hvert
 * intervall og hver overgang – blir liggende; det er fargene som bytter plass.
 */
export function moveStopOrder<G extends Gradient>(gradient: G, from: number, to: number): G {
  const last = gradient.stops.length - 1
  const target = clamp(to, 0, last)
  if (from === target || from < 0 || from > last) return gradient
  const colors = gradient.stops.map((stop) => stop.color)
  const [moved] = colors.splice(from, 1)
  colors.splice(target, 0, moved)
  const stops = gradient.stops.map((stop, i) => ({ ...stop, color: colors[i] }))
  return withStops(gradient, stops)
}

/** Det en gradient av den andre typen trenger, husket fra sist den var den typen. */
export interface RememberedShape {
  angle?: number
  center?: { x: number; y: number }
}

/** Bytt type, med fargene og overgangene uendret. */
export function setGradientType(gradient: Gradient, type: GradientType, remembered: RememberedShape = {}): Gradient {
  if (gradient.type === type) return gradient
  const { stops, midpoints, aspectRatio } = gradient
  const base = { stops, midpoints, aspectRatio }
  return settle(
    gradient,
    type === 'linear'
      ? { type, angle: remembered.angle ?? DEFAULT_GRADIENT_ANGLE, ...base }
      : { type, center: remembered.center ?? { ...DEFAULT_GRADIENT_CENTER }, ...base },
  )
}

/** Sett vinkelen; alt som ikke er mellom 0 og 360, gjøres om til det. */
export function setAngle(gradient: Gradient, angle: number): Gradient {
  if (gradient.type !== 'linear' || !Number.isFinite(angle)) return gradient
  return settle(gradient, { ...gradient, angle })
}

/** Sett sentrum, innenfor objektet. */
export function setCenter(gradient: Gradient, center: { x: number; y: number }): Gradient {
  if (gradient.type !== 'radial' || !Number.isFinite(center.x) || !Number.isFinite(center.y)) return gradient
  return settle(gradient, { ...gradient, center: { x: clamp(center.x, 0, 100), y: clamp(center.y, 0, 100) } })
}

/** Sett flatens proporsjoner: `null` følger objektet, ellers bredde/høyde innenfor grensene. */
export function setAspectRatio<G extends Gradient>(gradient: G, aspectRatio: number | null): G {
  if (aspectRatio !== null && !Number.isFinite(aspectRatio)) return gradient
  const ratio =
    aspectRatio === null ? null : clamp(aspectRatio, MIN_GRADIENT_ASPECT_RATIO, MAX_GRADIENT_ASPECT_RATIO)
  return settle(gradient, { ...gradient, aspectRatio: ratio })
}

/**
 * Vinkelen (CSS: 0 opp, 90 til høyre) fra et punkt mot et annet på skjermen –
 * det den visuelle vinkelkontrollen og et drag i forhåndsvisningen setter.
 */
export function angleTowards(from: { x: number; y: number }, to: { x: number; y: number }): number {
  const degrees = (Math.atan2(to.x - from.x, -(to.y - from.y)) * 180) / Math.PI
  return (degrees + 360) % 360
}
