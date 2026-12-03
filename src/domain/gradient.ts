/**
 * Fargegradienter (IMPLEMENTATION_PLAN.md § 14.1).
 *
 * En gradient er en strukturert definisjon – aldri en CSS-streng og aldri en
 * bildefil. Alt som handler om den, bor her: formen og grensene, kontrollen av
 * en lagret definisjon, normaliseringen av en løs definisjon fra et menneske
 * eller en agent, fargen i et punkt langs aksen, kontrasten mot tekst og
 * geometrien. Hvordan definisjonen blir et synlig fyll, står i `fill.ts`, som
 * leser alt herfra.
 *
 * Modellen, kort:
 *
 *  - **Aksen** går fra 0 til 100 %. For en lineær gradient er den
 *    gradientlinjen (CSS-konvensjonen), for en radiær er den strålen fra
 *    sentrum ut til ellipsen.
 *  - **Hver farge har et intervall** `start`–`end` på aksen der den er
 *    ensfarget. `start === end` er et vanlig fargepunkt.
 *  - **Mellom to naboer ligger en overgang**, fra den førstes `end` til den
 *    nestes `start`. Overgangens bredde og plassering er altså ikke egne felt,
 *    men følger av intervallene, så de kan ikke motsi dem. Bredde 0 er en skarp
 *    fargegrense.
 *  - **Overgangens midtpunkt** (`midpoints[i]`) er hvor i overgangen fargene er
 *    blandet 50:50, i prosent av overgangen. 50 er jevn blanding. Kurven er
 *    symmetrisk under speiling, så en reversert gradient er nøyaktig det
 *    speilvendte fargeforløpet (se `transitionWeight`).
 *  - **Fargene blandes i sRGB**, både når gradienten tegnes og når kontrasten
 *    regnes ut, så de to bygger på samme forutsetning.
 */

import { BLACK, MIN_TEXT_CONTRAST, WHITE, bestTextColor, hexToRgb, normalizeHex } from './color'

export const GRADIENT_TYPES = ['linear', 'radial'] as const
export type GradientType = (typeof GRADIENT_TYPES)[number]

/** Færre enn to farger er ikke en gradient. */
export const MIN_GRADIENT_STOPS = 2
/**
 * En grense mot misbruk av API-et, ikke en designregel: langt flere farger enn
 * noen presentasjon trenger, og få nok til at en definisjon forblir liten.
 */
export const MAX_GRADIENT_STOPS = 64
/** Jevn blanding: midt i overgangen. */
export const DEFAULT_TRANSITION_MIDPOINT = 50
/** CSS-standarden for en lineær gradient: ovenfra og ned. */
export const DEFAULT_GRADIENT_ANGLE = 180
export const DEFAULT_GRADIENT_CENTER = { x: 50, y: 50 } as const
/** Grensene for en egendefinert gradientflate (bredde/høyde). */
export const MIN_GRADIENT_ASPECT_RATIO = 0.01
export const MAX_GRADIENT_ASPECT_RATIO = 100
/** Antall desimaler som lagres for posisjoner, vinkler og sentrum. */
const POSITION_DECIMALS = 2
const ASPECT_DECIMALS = 4
/** Det minste et midtpunkt kan ligge fra kanten av overgangen etter avrunding. */
const MIDPOINT_MARGIN = 10 ** -POSITION_DECIMALS
/** Hvor mange hele enheter én prosent er ved den lagrede presisjonen. */
const POSITION_UNIT = 10 ** POSITION_DECIMALS

/** Én farge og intervallet der den er ensfarget, i prosent av aksen. */
export interface GradientStop {
  /** `#rrggbb`, små bokstaver. */
  color: string
  start: number
  end: number
}

interface GradientBase {
  /** Minst to, i rekkefølge langs aksen. */
  stops: GradientStop[]
  /**
   * Ett per nabopar: hvor i overgangen fargene er blandet 50:50, i prosent av
   * overgangens bredde (strengt mellom 0 og 100). En skarp overgang har 50.
   */
  midpoints: number[]
  /**
   * Gradientflatens bredde/høyde. `null` følger objektets egne proporsjoner;
   * `1` er kvadratisk. Flaten dekker alltid hele objektet og beskjæres.
   */
  aspectRatio: number | null
}

export interface LinearGradient extends GradientBase {
  type: 'linear'
  /** Grader, 0 ≤ vinkel < 360, CSS-konvensjonen: 0 peker opp, 90 til høyre. */
  angle: number
}

export interface RadialGradient extends GradientBase {
  type: 'radial'
  /** Sentrum i prosent av objektets synlige flate. */
  center: { x: number; y: number }
}

export type Gradient = LinearGradient | RadialGradient

/**
 * En gradient slik et menneske eller en agent beskriver den: bare fargene er
 * påkrevd. Det som mangler, får en entydig standardverdi i `normalizeGradient`.
 */
export interface GradientInput {
  type: GradientType
  stops: Array<{ color: string; start?: number; end?: number; position?: number }>
  midpoints?: number[]
  angle?: number
  center?: { x?: number; y?: number }
  aspectRatio?: number | null
}

export type GradientResult = { ok: true; value: Gradient } | { ok: false; message: string }

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

const roundPosition = (value: number) => round(value, POSITION_DECIMALS)

/** En posisjon (eller et midtpunkt) slik den lagres: med det antallet desimaler skjemaet tar. */
export const roundGradientPosition = roundPosition

/** Det minste steget mellom to lagrede posisjoner. */
export const GRADIENT_POSITION_STEP = 10 ** -POSITION_DECIMALS

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Et tall som allerede står med den faste presisjonen, så hver verdi har én skrivemåte. */
function canonical(value: number, decimals: number): boolean {
  return round(value, decimals) === value
}

function inPercent(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= 100
}

/**
 * Hva som er galt med en lagret gradient, eller `null`.
 *
 * Kravene er den normaliserte formen `normalizeGradient` alltid gir, så hver
 * gradient har én skrivemåte: første farge starter i 0, siste slutter i 100,
 * intervallene ligger i rekkefølge, en skarp overgang har midtpunkt 50, og
 * hvert tall står med den faste presisjonen (posisjoner, midtpunkter, vinkel
 * og sentrum med to desimaler, proporsjonene med fire).
 */
export function gradientRefusal(gradient: Gradient): string | null {
  const { stops, midpoints } = gradient
  if (!GRADIENT_TYPES.includes(gradient.type)) return 'Ukjent gradienttype.'
  if (!Array.isArray(stops) || stops.length < MIN_GRADIENT_STOPS)
    return `En gradient må ha minst ${MIN_GRADIENT_STOPS} farger.`
  if (stops.length > MAX_GRADIENT_STOPS) return `En gradient kan ha høyst ${MAX_GRADIENT_STOPS} farger.`
  for (const stop of stops) {
    if (typeof stop.color !== 'string' || normalizeHex(stop.color) !== stop.color)
      return 'En gradientfarge må være en hex-farge (#rrggbb).'
    if (!inPercent(stop.start) || !inPercent(stop.end)) return 'Fargeintervallene må ligge mellom 0 og 100 %.'
    if (stop.start > stop.end) return 'Et fargeintervall kan ikke slutte før det starter.'
  }
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].start < stops[i - 1].end) return 'Fargeintervallene må ligge i rekkefølge uten å overlappe.'
  }
  if (stops[0].start !== 0) return 'Første farge må starte i 0 %.'
  if (stops[stops.length - 1].end !== 100) return 'Siste farge må slutte i 100 %.'
  if (!Array.isArray(midpoints) || midpoints.length !== stops.length - 1)
    return 'En gradient må ha ett overgangsmidtpunkt per fargepar.'
  for (let i = 0; i < midpoints.length; i++) {
    const midpoint = midpoints[i]
    if (!isFiniteNumber(midpoint) || midpoint <= 0 || midpoint >= 100)
      return 'Et overgangsmidtpunkt må ligge mellom 0 og 100 %.'
    if (transitionWidth(gradient, i) === 0 && midpoint !== DEFAULT_TRANSITION_MIDPOINT)
      return 'En skarp overgang har midtpunkt 50 %.'
  }
  if (gradient.aspectRatio !== null && !validAspectRatio(gradient.aspectRatio)) return ASPECT_RATIO_MESSAGE
  if (gradient.type === 'linear') {
    if (!isFiniteNumber(gradient.angle) || gradient.angle < 0 || gradient.angle >= 360)
      return 'Vinkelen må ligge fra og med 0 til 360 grader.'
  } else if (!gradient.center || !inPercent(gradient.center.x) || !inPercent(gradient.center.y)) {
    return 'Sentrum må ligge mellom 0 og 100 % i begge retninger.'
  }
  const positions = [
    ...stops.flatMap((stop) => [stop.start, stop.end]),
    ...midpoints,
    ...(gradient.type === 'linear' ? [gradient.angle] : [gradient.center.x, gradient.center.y]),
  ]
  if (
    !positions.every((value) => canonical(value, POSITION_DECIMALS)) ||
    (gradient.aspectRatio !== null && !canonical(gradient.aspectRatio, ASPECT_DECIMALS))
  )
    return `Gradienttall står med ${POSITION_DECIMALS} desimaler, proporsjonene med ${ASPECT_DECIMALS}.`
  return null
}

function validAspectRatio(value: unknown): value is number {
  return isFiniteNumber(value) && value >= MIN_GRADIENT_ASPECT_RATIO && value <= MAX_GRADIENT_ASPECT_RATIO
}

export const ASPECT_RATIO_MESSAGE = `Gradientflatens proporsjoner må ligge mellom ${MIN_GRADIENT_ASPECT_RATIO} og ${MAX_GRADIENT_ASPECT_RATIO}.`

/**
 * Gradientflatens proporsjoner slik de lagres – `null` (objektets) eller et
 * tall innenfor grensene med fire desimaler –, eller en melding. Felles for
 * alle gradienttyper, også mesh (§ 14.2). Et utelatt felt er `null`.
 */
export function normalizeAspectRatio(value: unknown): { ok: true; value: number | null } | { ok: false; message: string } {
  if (value === undefined || value === null) return { ok: true, value: null }
  if (!validAspectRatio(value)) return { ok: false, message: ASPECT_RATIO_MESSAGE }
  return { ok: true, value: round(value, ASPECT_DECIMALS) }
}

/** Om proporsjonene allerede står i sin ene lagrede form. */
export function isCanonicalAspectRatio(value: unknown): boolean {
  return value === null || (validAspectRatio(value) && canonical(value, ASPECT_DECIMALS))
}

/** Bredden på overgangen mellom farge `index` og den neste, i prosent av aksen. */
export function transitionWidth(gradient: Pick<Gradient, 'stops'>, index: number): number {
  return gradient.stops[index + 1].start - gradient.stops[index].end
}

/**
 * Plasser fargene som mangler posisjon: jevnt fordelt mellom naboene som har
 * en, med 0 og 100 i endene – samme regel som CSS, men skrevet ned, så den
 * lagrede gradienten sier det den betyr.
 */
function placeStops(stops: GradientInput['stops']): Array<{ start: number; end: number } | null> {
  const placed = stops.map((stop) => {
    if (stop.position !== undefined) return { start: stop.position, end: stop.position }
    if (stop.start === undefined && stop.end === undefined) return null
    const start = stop.start ?? stop.end!
    return { start, end: stop.end ?? start }
  })
  const last = placed.length - 1
  if (!placed[0]) placed[0] = { start: 0, end: 0 }
  if (!placed[last]) placed[last] = { start: 100, end: 100 }
  let previous = 0
  for (let i = 1; i <= last; i++) {
    if (placed[i]) {
      previous = i
      continue
    }
    let next = i + 1
    while (!placed[next]) next++
    const from = placed[previous]!.end
    const to = placed[next]!.start
    for (let k = i; k < next; k++) {
      const position = from + ((to - from) * (k - previous)) / (next - previous)
      placed[k] = { start: position, end: position }
    }
    i = next - 1
  }
  return placed
}

/**
 * En løs definisjon som den ene normaliserte formen, eller hvorfor den ikke kan
 * bli det. Ugyldige verdier avvises; de rettes aldri stilltiende til noe annet.
 * Bare et felt som er utelatt, får standardverdien – `null` eller en verdi av
 * feil type er ugyldig (unntatt `aspectRatio: null`, som betyr objektets
 * proporsjoner). Felt som ikke gjelder typen (sentrum for en lineær, vinkel for
 * en radiær), leses ikke.
 */
export function normalizeGradient(input: unknown): GradientResult {
  const refuse = (message: string): GradientResult => ({ ok: false, message })
  if (typeof input !== 'object' || input === null) return refuse('En gradient må være et objekt.')
  const raw = input as Partial<GradientInput>
  if (!GRADIENT_TYPES.includes(raw.type as GradientType))
    return refuse(`Gradienttypen må være ${GRADIENT_TYPES.join(' eller ')}.`)
  if (!Array.isArray(raw.stops) || raw.stops.length < MIN_GRADIENT_STOPS)
    return refuse(`En gradient må ha minst ${MIN_GRADIENT_STOPS} farger.`)
  if (raw.stops.length > MAX_GRADIENT_STOPS) return refuse(`En gradient kan ha høyst ${MAX_GRADIENT_STOPS} farger.`)

  const colors: string[] = []
  for (const stop of raw.stops) {
    if (typeof stop !== 'object' || stop === null) return refuse('Hver gradientfarge må være et objekt.')
    const color = typeof stop.color === 'string' ? normalizeHex(stop.color) : null
    if (!color) return refuse('En gradientfarge må være en hex-farge (#rrggbb).')
    for (const key of ['start', 'end', 'position'] as const) {
      if (stop[key] !== undefined && !inPercent(stop[key]))
        return refuse('Fargeintervallene må ligge mellom 0 og 100 %.')
    }
    if (
      stop.position !== undefined &&
      ((stop.start !== undefined && stop.start !== stop.position) ||
        (stop.end !== undefined && stop.end !== stop.position))
    )
      return refuse('En farge med «position» er et punkt; «start» og «end» kan da ikke si noe annet.')
    colors.push(color)
  }
  const placed = placeStops(raw.stops)
  const stops: GradientStop[] = placed.map((interval, i) => ({
    color: colors[i],
    start: roundPosition(interval!.start),
    end: roundPosition(interval!.end),
  }))
  for (let i = 0; i < stops.length; i++) {
    if (stops[i].start > stops[i].end) return refuse('Et fargeintervall kan ikke slutte før det starter.')
    if (i > 0 && stops[i].start < stops[i - 1].end)
      return refuse('Fargeintervallene må ligge i rekkefølge uten å overlappe.')
  }
  // Før første farge og etter siste er det bare den fargen: én skrivemåte.
  stops[0].start = 0
  stops[stops.length - 1].end = 100

  if (raw.midpoints !== undefined && (!Array.isArray(raw.midpoints) || raw.midpoints.length !== stops.length - 1))
    return refuse('Oppgi ett overgangsmidtpunkt per fargepar, eller ingen.')
  const midpoints: number[] = []
  for (let i = 0; i < stops.length - 1; i++) {
    const given = raw.midpoints === undefined ? DEFAULT_TRANSITION_MIDPOINT : raw.midpoints[i]
    if (!isFiniteNumber(given) || given <= 0 || given >= 100)
      return refuse('Et overgangsmidtpunkt må ligge mellom 0 og 100 %.')
    // Avrundingen skal ikke kunne gjøre et gyldig midtpunkt til et ugyldig.
    const midpoint = Math.min(100 - MIDPOINT_MARGIN, Math.max(MIDPOINT_MARGIN, roundPosition(given)))
    midpoints.push(transitionWidth({ stops }, i) === 0 ? DEFAULT_TRANSITION_MIDPOINT : midpoint)
  }

  const aspect = normalizeAspectRatio(raw.aspectRatio)
  if (!aspect.ok) return refuse(aspect.message)
  const aspectRatio = aspect.value

  const base = { stops, midpoints, aspectRatio }
  if (raw.type === 'linear') {
    const angle = raw.angle === undefined ? DEFAULT_GRADIENT_ANGLE : raw.angle
    if (!isFiniteNumber(angle)) return refuse('Vinkelen må være et tall.')
    const normalized = roundPosition(((angle % 360) + 360) % 360)
    return { ok: true, value: { type: 'linear', angle: normalized === 360 ? 0 : normalized, ...base } }
  }
  if (raw.center !== undefined && (typeof raw.center !== 'object' || raw.center === null || Array.isArray(raw.center)))
    return refuse('Sentrum må være et objekt med x og y i prosent.')
  const x = raw.center?.x === undefined ? DEFAULT_GRADIENT_CENTER.x : raw.center.x
  const y = raw.center?.y === undefined ? DEFAULT_GRADIENT_CENTER.y : raw.center.y
  if (!inPercent(x) || !inPercent(y)) return refuse('Sentrum må ligge mellom 0 og 100 % i begge retninger.')
  return { ok: true, value: { type: 'radial', center: { x: roundPosition(x), y: roundPosition(y) }, ...base } }
}

/* ------------------------------------------------------------------ *
 * Redigering som ren funksjon – det samme for editoren og agentene.
 * ------------------------------------------------------------------ */

/**
 * Hele gradienten speilet langs aksen: fargene i motsatt rekkefølge, hvert
 * intervall speilet, og hvert midtpunkt speilet i sin overgang. Fordi
 * overgangskurven er symmetrisk under speiling, har den reverserte gradienten
 * i hvert punkt `p` nøyaktig fargen originalen har i `100 − p`.
 */
export function reverseGradient<G extends Gradient>(gradient: G): G {
  const stops = [...gradient.stops]
    .reverse()
    .map((stop) => ({ color: stop.color, start: roundPosition(100 - stop.end), end: roundPosition(100 - stop.start) }))
  const midpoints = [...gradient.midpoints].reverse().map((m) => roundPosition(100 - m))
  return { ...gradient, stops, midpoints }
}

/**
 * Fargene fordelt jevnt: hvert intervall beholder bredden sin, og overgangene
 * mellom dem får lik bredde. Fyller intervallene aksen nøyaktig, blir alle
 * overgangene skarpe; er de til sammen bredere enn aksen, blir de punkter med
 * jevn avstand.
 */
export function distributeGradientStops<G extends Gradient>(gradient: G): G {
  // Regnet i hele enheter av den lagrede presisjonen, så avrunding i flyttall
  // aldri kan gjøre intervaller som akkurat fyller aksen, for brede.
  const axis = 100 * POSITION_UNIT
  const widths = gradient.stops.map((stop) => Math.round(stop.end * POSITION_UNIT) - Math.round(stop.start * POSITION_UNIT))
  const total = widths.reduce((sum, width) => sum + width, 0)
  const keep = total <= axis
  const room = keep ? axis - total : axis
  const transitions = gradient.stops.length - 1
  let cursor = 0
  const stops = gradient.stops.map((stop, i) => {
    const width = keep ? widths[i] : 0
    const placed = { color: stop.color, start: cursor / POSITION_UNIT, end: (cursor + width) / POSITION_UNIT }
    // Overgangene deler resten; der den ikke går opp, får de én enhet i forskjell.
    cursor += width + Math.round(((i + 1) * room) / transitions) - Math.round((i * room) / transitions)
    return placed
  })
  const midpoints = gradient.midpoints.map((midpoint, i) =>
    stops[i + 1].start - stops[i].end === 0 ? DEFAULT_TRANSITION_MIDPOINT : midpoint,
  )
  return { ...gradient, stops, midpoints }
}

/* ------------------------------------------------------------------ *
 * Fargen i et punkt – én formel for tegning og kontrast.
 * ------------------------------------------------------------------ */

export interface Rgb {
  r: number
  g: number
  b: number
}

function rgbOf(hex: string): Rgb {
  return hexToRgb(hex) ?? { r: 0, g: 0, b: 0 }
}

/**
 * Hvor langt mot neste farge en overgang har kommet, gitt hvor langt i den man
 * er (`t`, 0–1) og midtpunktet (0–100, `h` som brøk):
 *
 *     w(t) = (1 − h)·t / ((1 − h)·t + h·(1 − t))
 *
 * Kurven går gjennom (0, 0), (h, ½) og (1, 1), er glatt og stigende, og er
 * rett linje når h = ½. Den er valgt fordi den er symmetrisk under speiling:
 * 1 − w(1 − t; h) = w(t; 1 − h). En overgang lest baklengs er altså den samme
 * kurven med speilet midtpunkt, så «reverser» speiler hele fargeforløpet, ikke
 * bare 50:50-punktet. (CSS' interpolasjonsmidtpunkt, `t^(ln ½ / ln h)`, har
 * ikke den egenskapen; derfor skrives et forskjøvet midtpunkt som
 * mellomstopp langs denne kurven, i CSS som i SVG – se `fill.ts`.)
 */
export function transitionWeight(t: number, midpoint: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  const h = midpoint / 100
  return ((1 - h) * t) / ((1 - h) * t + h * (1 - t))
}

/** Den omvendte: hvor i overgangen blandingen har nådd vekten `weight` – den samme kurven med speilet midtpunkt. */
export function transitionPositionForWeight(weight: number, midpoint: number): number {
  return transitionWeight(weight, 100 - midpoint)
}

export function mixRgb(a: Rgb, b: Rgb, weight: number): Rgb {
  return {
    r: a.r + (b.r - a.r) * weight,
    g: a.g + (b.g - a.g) * weight,
    b: a.b + (b.b - a.b) * weight,
  }
}

/** Fargen gradienten har i et punkt på aksen (0–100), blandet i sRGB. */
export function gradientColorAt(gradient: Gradient, position: number): Rgb {
  const { stops } = gradient
  if (position <= stops[0].end) return rgbOf(stops[0].color)
  for (let i = 0; i < stops.length - 1; i++) {
    const next = stops[i + 1]
    if (position < next.start) {
      const from = stops[i].end
      const t = (position - from) / (next.start - from)
      return mixRgb(rgbOf(stops[i].color), rgbOf(next.color), transitionWeight(t, gradient.midpoints[i]))
    }
    if (position <= next.end) return rgbOf(next.color)
  }
  return rgbOf(stops[stops.length - 1].color)
}

/* ------------------------------------------------------------------ *
 * Kontrast
 * ------------------------------------------------------------------ */

function linearChannel(channel: number): number {
  const c = Math.max(0, Math.min(255, channel)) / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** WCAG relativ luminans for en blandet farge (samme formel som `relativeLuminance`). */
export function rgbLuminance(rgb: Rgb): number {
  return 0.2126 * linearChannel(rgb.r) + 0.7152 * linearChannel(rgb.g) + 0.0722 * linearChannel(rgb.b)
}

/** Antall jevne prøver langs en overgang før minimumet finjusteres. */
const LUMINANCE_SAMPLES = 64
const GOLDEN = (Math.sqrt(5) - 1) / 2

/**
 * Laveste luminans på den rette linjen mellom to farger i sRGB.
 *
 * Luminansen er (så godt som) konveks langs linjen, så det laveste punktet kan
 * ligge inne i overgangen – en blanding av rødt og grønt er mørkere enn begge.
 * Jevne prøver finner riktig område, og et gyllent snitt finner bunnen i det.
 * Resultatet er deterministisk og aldri høyere enn den faktiske bunnen enn
 * avrundingen tillater, så minste kontrast mot svart blir ikke overvurdert.
 */
function segmentMinLuminance(a: Rgb, b: Rgb): number {
  const at = (w: number) => rgbLuminance(mixRgb(a, b, w))
  let best = 0
  let bestValue = at(0)
  for (let i = 1; i <= LUMINANCE_SAMPLES; i++) {
    const value = at(i / LUMINANCE_SAMPLES)
    if (value < bestValue) {
      bestValue = value
      best = i
    }
  }
  let lo = Math.max(0, (best - 1) / LUMINANCE_SAMPLES)
  let hi = Math.min(1, (best + 1) / LUMINANCE_SAMPLES)
  for (let i = 0; i < 40; i++) {
    const left = hi - GOLDEN * (hi - lo)
    const right = lo + GOLDEN * (hi - lo)
    if (at(left) <= at(right)) hi = right
    else lo = left
  }
  return Math.min(bestValue, at((lo + hi) / 2))
}

/**
 * Laveste og høyeste luminans i hele gradienten, interpolerte farger medregnet.
 *
 * Fargene i en overgang ligger på linjen mellom de to fargene uansett hvor
 * midtpunktet står – midtpunktet endrer bare hvor på aksen hver blanding havner
 * – så spennet avhenger bare av fargeparene. Høyeste luminans ligger i en av
 * fargene selv (konveks langs linjen); laveste kan ligge inne i en overgang.
 * En skarp overgang tegner ingen blandinger og regnes ikke med.
 */
export function gradientLuminanceRange(gradient: Gradient): { min: number; max: number } {
  const luminances = gradient.stops.map((stop) => rgbLuminance(rgbOf(stop.color)))
  let min = Math.min(...luminances)
  const max = Math.max(...luminances)
  for (let i = 0; i < gradient.stops.length - 1; i++) {
    if (transitionWidth(gradient, i) === 0) continue
    min = Math.min(min, segmentMinLuminance(rgbOf(gradient.stops[i].color), rgbOf(gradient.stops[i + 1].color)))
  }
  return { min, max }
}

export interface GradientTextChoice {
  /** Svart eller hvit. */
  text: string
  /** Laveste kontrast den valgte tekstfargen får noe sted i gradienten. */
  minContrast: number
  /** Om den laveste kontrasten når Slaids' minstekrav (`MIN_TEXT_CONTRAST`). */
  sufficient: boolean
  /**
   * Om teksten tegnes med tynn svart kontur og skygge (§ 14, «Tekst med
   * kontur»): når verken svart eller hvit når kravet, er teksten hvit med
   * kontur. Konturen er ikke en garanti for lesbarhet – `sufficient` er
   * fortsatt `false`, og kontrastmerket vises.
   */
  outline: boolean
}

/**
 * Valget mellom svart og hvit tekst, med regelen for tekst med kontur: når
 * ingen av dem når `MIN_TEXT_CONTRAST`, blir teksten hvit med kontur, og
 * `minContrast` er den hvite tekstens.
 */
function choiceWithOutline(blackMin: number, whiteMin: number, preferred: string): GradientTextChoice {
  const minContrast = preferred === WHITE ? whiteMin : blackMin
  if (minContrast >= MIN_TEXT_CONTRAST) return { text: preferred, minContrast, sufficient: true, outline: false }
  const other = preferred === WHITE ? blackMin : whiteMin
  if (other >= MIN_TEXT_CONTRAST) {
    return { text: preferred === WHITE ? BLACK : WHITE, minContrast: other, sufficient: true, outline: false }
  }
  return { text: WHITE, minContrast: whiteMin, sufficient: false, outline: true }
}

/** Om alle fargene i gradienten er den samme – da er den i praksis ensfarget. */
export function isUniformGradient(gradient: Gradient): boolean {
  return gradient.stops.every((stop) => stop.color === gradient.stops[0].color)
}

/**
 * Svart eller hvit tekst på en gradient: den som har høyest *laveste* kontrast
 * mot hele gradienten. Konservativt – hele aksen regnes med, også deler som er
 * beskåret bort på et gitt objekt. En gradient med bare én farge følger regelen
 * for ensfargede bakgrunner, så den ser ut og oppfører seg som den fargen.
 */
export function gradientTextChoice(gradient: Gradient): GradientTextChoice {
  if (isUniformGradient(gradient)) return solidTextChoice(gradient.stops[0].color)
  return textChoiceForLuminance(gradientLuminanceRange(gradient))
}

/**
 * En gradient med bare én farge ser ut og oppfører seg som den fargen: regelen
 * for ensfargede bakgrunner (`bestTextColor`), med kontrasten den gir.
 */
export function solidTextChoice(color: string): GradientTextChoice {
  const luminance = rgbLuminance(rgbOf(color))
  return choiceWithOutline((luminance + 0.05) / 0.05, 1.05 / (luminance + 0.05), bestTextColor(color))
}

/**
 * Svart eller hvit tekst på en flate med luminans fra `min` til `max`: den som
 * har høyest *laveste* kontrast. Felles regel for alle gradienttyper; hver type
 * finner bare sitt eget spenn.
 */
export function textChoiceForLuminance({ min, max }: { min: number; max: number }): GradientTextChoice {
  const blackMin = (min + 0.05) / 0.05
  const whiteMin = 1.05 / (max + 0.05)
  return choiceWithOutline(blackMin, whiteMin, whiteMin > blackMin ? WHITE : BLACK)
}

/**
 * Én farge som står for hele gradienten, der et fyll må være én farge: snittet
 * langs aksen, i sRGB. Brukes bare der en ensfarget verdi er det eneste som
 * kan sendes videre (miniappenes publiserte fargevariabler, grunnfargen under
 * et rasterbilde) – aldri som erstatning for selve gradienten på en flate.
 */
export function gradientAverageColor(gradient: Gradient): string {
  const samples = 200
  let r = 0
  let g = 0
  let b = 0
  for (let i = 0; i <= samples; i++) {
    const rgb = gradientColorAt(gradient, (i / samples) * 100)
    r += rgb.r
    g += rgb.g
    b += rgb.b
  }
  const n = samples + 1
  return rgbToHex({ r: r / n, g: g / n, b: b / n })
}

export function rgbToHex(rgb: Rgb): string {
  const part = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, '0')
  return `#${part(rgb.r)}${part(rgb.g)}${part(rgb.b)}`
}

/* ------------------------------------------------------------------ *
 * Geometri
 * ------------------------------------------------------------------ */

/**
 * Gradientflaten over et objekt på `width` × `height`: proporsjonene
 * `aspectRatio`, så stor at den dekker hele objektet (som `object-fit:
 * cover`). Med `aspectRatio === null` er flaten objektet selv.
 */
export function gradientSurface(
  aspectRatio: number | null,
  width: number,
  height: number,
): { width: number; height: number } {
  if (aspectRatio === null || width <= 0 || height <= 0) return { width, height }
  return width / height >= aspectRatio
    ? { width, height: width / aspectRatio }
    : { width: height * aspectRatio, height }
}

/**
 * Delen av gradientflaten som synes på objektet, som brøker av flaten (0–1):
 * hele flaten når den følger objektet, ellers det sentrerte utsnittet
 * `cover` lar stå igjen (`gradientSurface`). Det er utsnittet en editor viser
 * for å vise hva fyllet faktisk blir.
 */
export function visibleSurfaceRegion(
  aspectRatio: number | null,
  objectAspect: number,
): { x: number; y: number; width: number; height: number } {
  if (!(objectAspect > 0)) return { x: 0, y: 0, width: 1, height: 1 }
  const surface = gradientSurface(aspectRatio, objectAspect, 1)
  const width = Math.min(1, objectAspect / surface.width)
  const height = Math.min(1, 1 / surface.height)
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height }
}

/**
 * Den lineære gradientlinjen på en flate, etter CSS-konvensjonen: gjennom
 * midten, i retning `angle` (0 opp, 90 til høyre), og akkurat så lang at
 * hjørnene på flaten får 0 og 100 %. Koordinater med y nedover.
 */
export function linearGradientLine(
  angle: number,
  width: number,
  height: number,
): { x1: number; y1: number; x2: number; y2: number; length: number } {
  const radians = (angle * Math.PI) / 180
  const dx = Math.sin(radians)
  const dy = -Math.cos(radians)
  const length = Math.abs(width * dx) + Math.abs(height * dy)
  const cx = width / 2
  const cy = height / 2
  return {
    x1: cx - (dx * length) / 2,
    y1: cy - (dy * length) / 2,
    x2: cx + (dx * length) / 2,
    y2: cy + (dy * length) / 2,
    length,
  }
}

/**
 * Hvor stor den radiære ellipsen er, som andel av flatens bredde og høyde.
 *
 * Ellipsen har alltid flatens proporsjoner (en kvadratisk flate gir en
 * sirkel), også når sentrum er flyttet – CSS' `farthest-corner` ville endret
 * proporsjonene. Størrelsen er akkurat nok til at 100 % når det hjørnet av
 * flaten som ligger lengst unna sentrum, målt i flatens egne andeler. Sentrum
 * står på samme relative sted i flaten som i objektet (se `fill.ts`), så tallet
 * avhenger bare av sentrum: radiene er `k · bredde` og `k · høyde`.
 */
export function radialExtent(center: { x: number; y: number }): number {
  const cx = center.x / 100
  const cy = center.y / 100
  return Math.max(Math.hypot(cx, cy), Math.hypot(1 - cx, cy), Math.hypot(cx, 1 - cy), Math.hypot(1 - cx, 1 - cy))
}

/**
 * Hvor på gradientens akse (0–100, kan gå utenfor) et punkt i objektet ligger.
 *
 * Dette er den fullstendige geometriske definisjonen, med objektets størrelse
 * kjent: gradientflaten dekker objektet (`gradientSurface`); en lineær flate er
 * sentrert over objektet, mens en radiær flate ligger slik at sentrum står på
 * samme relative sted i flaten som i objektet. Rendringen i `fill.ts` gir det
 * samme uten å kjenne størrelsen, og en nettlesertest holder de to sammen.
 */
export function gradientPositionAt(gradient: Gradient, width: number, height: number, x: number, y: number): number {
  const surface = gradientSurface(gradient.aspectRatio, width, height)
  if (gradient.type === 'linear') {
    const sx = x + (surface.width - width) / 2
    const sy = y + (surface.height - height) / 2
    const line = linearGradientLine(gradient.angle, surface.width, surface.height)
    if (line.length === 0) return 0
    const dx = (line.x2 - line.x1) / line.length
    const dy = (line.y2 - line.y1) / line.length
    return (((sx - line.x1) * dx + (sy - line.y1) * dy) / line.length) * 100
  }
  const cx = gradient.center.x / 100
  const cy = gradient.center.y / 100
  const sx = x + cx * (surface.width - width)
  const sy = y + cy * (surface.height - height)
  const extent = radialExtent(gradient.center)
  const rx = extent * surface.width
  const ry = extent * surface.height
  return Math.hypot((sx - cx * surface.width) / rx, (sy - cy * surface.height) / ry) * 100
}
