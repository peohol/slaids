/**
 * Fyll: en heldekkende farge eller en gradient (IMPLEMENTATION_PLAN.md § 14.1).
 *
 * Et fyll er det et brukerdefinert farge- eller bakgrunnsfelt i en presentasjon
 * kan inneholde. En hex-streng er det den alltid har vært, så hvert dokument
 * som finnes, er fortsatt gyldig og ser likt ut; en gradient er et objekt
 * (`gradient.ts`). `null` betyr fortsatt «ikke valgt – arv», og er ikke et fyll.
 *
 * Dette er den ene veien fra et fyll til noe synlig: CSS-verdien som maler det,
 * tekstfargen som står på det, og de avledede verdiene (skygge, skillelinje,
 * én representativ farge). Hver flate i Slaids – editoren, presentasjonen,
 * miniatyrene, delte presentasjoner, agentenes forhåndsvisninger og begge
 * PDF-eksportene – tegner fyll herfra, så de kan ikke gli fra hverandre.
 */

import { MIN_TEXT_CONTRAST, WHITE, bestTextColor, contrastRatio, hexToRgb, normalizeHex } from './color'
import { err, ok, type Result } from './result'
import {
  DEFAULT_TRANSITION_MIDPOINT,
  gradientAverageColor,
  gradientRefusal,
  normalizeGradient,
  gradientTextChoice,
  linearGradientLine,
  mixRgb,
  radialExtent,
  rgbToHex,
  transitionPositionForWeight,
  transitionWeight,
  transitionWidth,
  type Gradient,
  type GradientTextChoice,
  type Rgb,
} from './gradient'

export type Fill = string | Gradient

/**
 * Om lagrede dokumenter, temamaler og utklipp kan inneholde gradienter.
 *
 * Av til alle systemene som leser og skriver fyll håndterer dem: editoren,
 * fargevelgerne, agent-API-et og MCP. Domenet, rendringen og kontrasten
 * håndterer gradienter uansett; bryteren avgjør bare om skjemaet slipper dem
 * inn, så ingen gradient kan lagres i produksjon før alt er klart
 * (§ 14.1, «Innføring i etapper»). Når den slås på, økes skjemaversjonen.
 */
export const GRADIENT_FILLS_ENABLED = false

export function isGradientFill(fill: Fill): fill is Gradient {
  return typeof fill !== 'string'
}

/** Om en ukjent verdi er en gyldig, normalisert gradient. Kaster aldri. */
export function isGradient(value: unknown): value is Gradient {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<Gradient>
  if (!Array.isArray(candidate.stops) || !Array.isArray(candidate.midpoints)) return false
  if (!candidate.stops.every((stop) => typeof stop === 'object' && stop !== null)) return false
  if (candidate.type === 'radial' && (typeof candidate.center !== 'object' || candidate.center === null))
    return false
  if (candidate.aspectRatio === undefined) return false
  return gradientRefusal(candidate as Gradient) === null
}

/**
 * Et fyll lest fra et sted der formen ikke er garantert – en attributt i en
 * rik tekst, et innlimt utklipp. En streng godtas som før; et objekt bare når
 * det er en gyldig gradient. Alt annet er «ikke valgt».
 */
export function parseFill(value: unknown): Fill | null {
  if (typeof value === 'string') return value.length > 0 ? value : null
  return isGradient(value) ? value : null
}

export interface NormalizeFillOptions {
  /** Om en gradient godtas. Standard: `GRADIENT_FILLS_ENABLED`. */
  allowGradients?: boolean
}

/**
 * Et fyll fra et menneske eller en agent, i sin ene normaliserte form: en
 * hex-farge med små bokstaver og seks sifre, eller en normalisert gradient.
 * Den samme kontrollen for editoren, kommandoene og agent-API-et.
 *
 * `invalidColor` er meldingen for en ugyldig farge, så hver kommando beholder
 * sin egen; en ugyldig gradient får gradientens egen forklaring.
 */
export function normalizeFill(
  input: unknown,
  invalidColor = 'Ugyldig fargeverdi.',
  options: NormalizeFillOptions = {},
): Result<Fill> {
  if (typeof input === 'string') {
    const hex = normalizeHex(input)
    return hex ? ok(hex) : err('INVALID_ARGUMENT', invalidColor)
  }
  if (typeof input !== 'object' || input === null) return err('INVALID_ARGUMENT', invalidColor)
  if (!(options.allowGradients ?? GRADIENT_FILLS_ENABLED)) {
    return err('INVALID_ARGUMENT', 'Gradienter kan ikke brukes ennå. Velg en hex-farge.')
  }
  const gradient = normalizeGradient(input)
  return gradient.ok ? ok(gradient.value) : err('INVALID_ARGUMENT', gradient.message)
}

/**
 * Et fyll som tekst i en HTML-attributt (`data-color` på en overskrift, som
 * følger med når tekst kopieres mellom felt): en farge som seg selv, en
 * gradient som JSON.
 */
export function fillAttribute(fill: Fill): string {
  return isGradientFill(fill) ? JSON.stringify(fill) : fill
}

/**
 * Det omvendte av `fillAttribute`. Ugyldig JSON eller en ugyldig gradient er
 * «ikke valgt», og det er en gradient også før gradientene er slått på – så
 * innlimt HTML ikke kan bære en gradient inn i et dokument.
 */
export function parseFillAttribute(
  value: string | null,
  { allowGradients = GRADIENT_FILLS_ENABLED }: NormalizeFillOptions = {},
): Fill | null {
  if (!value) return null
  if (!value.startsWith('{')) return value
  if (!allowGradients) return null
  try {
    return parseFill(JSON.parse(value))
  } catch {
    return null
  }
}

/** Om to fyll er det samme fyllet. */
export function sameFill(a: Fill | null, b: Fill | null): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  if (typeof a === 'string' || typeof b === 'string') return false
  return JSON.stringify(a) === JSON.stringify(b)
}

/* ------------------------------------------------------------------ *
 * Tekst på et fyll
 * ------------------------------------------------------------------ */

const choices = new WeakMap<Gradient, GradientTextChoice>()

function cachedChoice(gradient: Gradient): GradientTextChoice {
  let choice = choices.get(gradient)
  if (!choice) {
    choice = gradientTextChoice(gradient)
    choices.set(gradient, choice)
  }
  return choice
}

/**
 * Svart eller hvit tekst på et fyll. En heldekkende farge følger nøyaktig den
 * samme regelen som før (`bestTextColor`); en gradient får den av de to som har
 * høyest laveste kontrast mot hele gradienten.
 */
export function fillTextColor(fill: Fill): string {
  return isGradientFill(fill) ? cachedChoice(fill).text : bestTextColor(fill)
}

export interface FillContrast {
  text: string
  /** Laveste kontrast teksten får mot fyllet. */
  minContrast: number
  /** Om den laveste kontrasten når Slaids' minstekrav. */
  sufficient: boolean
}

/**
 * Tekstfargen og hvor lesbar den er. Bare en gradient kan komme under kravet:
 * for en heldekkende farge velger `bestTextColor` alltid en som når det.
 */
export function fillContrast(fill: Fill): FillContrast {
  if (isGradientFill(fill)) return cachedChoice(fill)
  const text = bestTextColor(fill)
  const minContrast = contrastRatio(fill, text)
  return { text, minContrast, sufficient: minContrast >= MIN_TEXT_CONTRAST }
}

/** Dekorativ skygge under hvit tekst – lesbarheten avhenger aldri av den. */
export function fillTextShadow(fill: Fill): string | undefined {
  return fillTextColor(fill) === WHITE ? '0 1px 2px rgba(0,0,0,0.45)' : undefined
}

export function isDarkFill(fill: Fill): boolean {
  return fillTextColor(fill) === WHITE
}

/** En diskret skillelinje som syns på fyllet. */
export function fillDividerColor(fill: Fill): string {
  return isDarkFill(fill) ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.16)'
}

/**
 * Én farge for fyllet, der bare én farge kan brukes: fargen selv, eller
 * snittet av gradienten. Aldri det som tegnes på en flate som kan vise
 * gradienten – se `gradientAverageColor`.
 */
export function fillBaseColor(fill: Fill): string {
  return isGradientFill(fill) ? gradientAverageColor(fill) : fill
}

/* ------------------------------------------------------------------ *
 * CSS
 * ------------------------------------------------------------------ */

export interface FillCssOptions {
  /** Dekkevne 0–1, for fyll som skal være halvgjennomsiktige (bildetekster). */
  opacity?: number
}

function fmt(value: number): string {
  return String(Math.round(value * 10000) / 10000)
}

function rgbaOf(hex: string, opacity: number): string {
  if (opacity >= 1) return hex
  const rgb = hexToRgb(hex) ?? { r: 0, g: 0, b: 0 }
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${fmt(opacity)})`
}

/** Hvor mange like steg i farge og i posisjon et forskjøvet midtpunkt tegnes med. */
const MIDPOINT_STEPS = 24

/**
 * Hvor i en overgang (0–1) mellomstoppene for et forskjøvet midtpunkt står:
 * både like store fargesteg og like store posisjonssteg, så den rette linjen
 * mellom to stopp aldri ligger langt fra kurven – heller ikke der den er bratt.
 */
function midpointSteps(midpoint: number): number[] {
  const steps = new Set<number>()
  for (let i = 1; i < MIDPOINT_STEPS; i++) {
    steps.add(Math.round((i / MIDPOINT_STEPS) * 1e6) / 1e6)
    steps.add(Math.round(transitionPositionForWeight(i / MIDPOINT_STEPS, midpoint) * 1e6) / 1e6)
  }
  return [...steps].sort((a, b) => a - b)
}

/** Ett tegnet fargestopp: en farge fra `start` til `end` (like for et punkt), i prosent av aksen. */
interface DrawnStop {
  color: string
  start: number
  end: number
}

/**
 * Stoppene slik både CSS og SVG tegner dem: hver farges intervall, og der en
 * overgang har et forskjøvet midtpunkt, mellomstopp langs overgangskurven
 * (`transitionWeight`). Verken CSS eller SVG kan tegne den kurven selv – CSS'
 * interpolasjonsmidtpunkt er en annen kurve, og SVG har ingen – så den skrives
 * ut her, ett sted, og blir lik i begge. Mellom to stopp blandes i sRGB, som i
 * resten av modellen.
 */
function drawnStops(gradient: Gradient): DrawnStop[] {
  const drawn: DrawnStop[] = []
  gradient.stops.forEach((current, i) => {
    drawn.push({ color: current.color, start: current.start, end: current.end })
    if (i === gradient.stops.length - 1) return
    const width = transitionWidth(gradient, i)
    const midpoint = gradient.midpoints[i]
    if (width === 0 || midpoint === DEFAULT_TRANSITION_MIDPOINT) return
    const from = hexToRgb(current.color) as Rgb
    const to = hexToRgb(gradient.stops[i + 1].color) as Rgb
    for (const t of midpointSteps(midpoint)) {
      const position = current.end + t * width
      drawn.push({ color: rgbToHex(mixRgb(from, to, transitionWeight(t, midpoint))), start: position, end: position })
    }
  })
  return drawn
}

/** Fargestoppene som CSS: et intervall med to posisjoner, et punkt med én. */
function cssStops(gradient: Gradient, opacity: number): string {
  return drawnStops(gradient)
    .map(({ color, start, end }) => {
      const paint = rgbaOf(color, opacity)
      return start === end ? `${paint} ${fmt(start)}%` : `${paint} ${fmt(start)}% ${fmt(end)}%`
    })
    .join(', ')
}

/**
 * Objektets egne proporsjoner: en ekte CSS-gradient. Den trenger ikke vite hvor
 * stort objektet er – CSS legger gradientlinjen og ellipsen på boksen selv.
 */
function cssGradient(gradient: Gradient, opacity: number): string {
  const stops = cssStops(gradient, opacity)
  if (gradient.type === 'linear') return `linear-gradient(${fmt(gradient.angle)}deg, ${stops})`
  const extent = fmt(radialExtent(gradient.center) * 100)
  return `radial-gradient(${extent}% ${extent}% at ${fmt(gradient.center.x)}% ${fmt(gradient.center.y)}%, ${stops})`
}

/** Stoppene som SVG, for gradientflater med egne proporsjoner: de samme som i CSS. */
function svgStops(gradient: Gradient): string {
  const stop = (offset: number, color: string) => `<stop offset="${fmt(offset / 100)}" stop-color="${color}"/>`
  return drawnStops(gradient)
    .map(({ color, start, end }) => (start === end ? stop(start, color) : stop(start, color) + stop(end, color)))
    .join('')
}

/** Den lengste siden i SVG-flatens koordinatsystem; bare presisjon, ikke størrelse. */
const SVG_UNIT = 1000

/**
 * En gradientflate med egne proporsjoner, som et SVG-bilde med de
 * proporsjonene. `background-size: cover` skalerer det proporsjonalt til det
 * dekker objektet og beskjærer resten – akkurat regelen for gradientflaten – og
 * gjør det uten å kjenne objektets størrelse. Det er det som lar en pille, en
 * bildetekst eller en overskrift (som er så store som teksten sin) og en side
 * som rendres uten skript få gradientflaten riktig.
 *
 * En CSS-gradient har ingen egne proporsjoner og kan ikke dekke på denne måten;
 * derfor SVG her og CSS for objektets egne proporsjoner. Begge leser den samme
 * definisjonen og den samme geometrien fra `gradient.ts`.
 */
function svgGradient(gradient: Gradient, aspectRatio: number, opacity: number): string {
  const width = SVG_UNIT * aspectRatio
  const height = SVG_UNIT
  let definition: string
  let position: string
  if (gradient.type === 'linear') {
    const line = linearGradientLine(gradient.angle, width, height)
    definition =
      `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${fmt(line.x1)}" y1="${fmt(line.y1)}" ` +
      `x2="${fmt(line.x2)}" y2="${fmt(line.y2)}">${svgStops(gradient)}</linearGradient>`
    position = '50% 50%'
  } else {
    const extent = radialExtent(gradient.center)
    const cx = (gradient.center.x / 100) * width
    const cy = (gradient.center.y / 100) * height
    definition =
      `<radialGradient id="g" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" ` +
      `gradientTransform="translate(${fmt(cx)} ${fmt(cy)}) scale(${fmt(extent * width)} ${fmt(extent * height)})">` +
      `${svgStops(gradient)}</radialGradient>`
    /*
     * `background-position: x% y%` legger punktet x % y % i bildet over
     * punktet x % y % i objektet. Sentrum står derfor på samme relative sted i
     * flaten og i objektet – det stedet brukeren valgte i objektets synlige
     * flate – uten at objektets størrelse trengs. Med sentrum i 50 % 50 % er
     * flaten sentrert.
     */
    position = `${fmt(gradient.center.x)}% ${fmt(gradient.center.y)}%`
  }
  const paint = opacity < 1 ? ` fill-opacity="${fmt(opacity)}"` : ''
  // Uten bredde og høyde, og uten `preserveAspectRatio="none"`: da har bildet
  // proporsjonene fra `viewBox` og ingen egen størrelse, og `cover` skalerer
  // det proporsjonalt. Med `none` ville nettleseren strukket det til boksen.
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(width)} ${fmt(height)}">` +
    `<defs>${definition}</defs><rect width="${fmt(width)}" height="${fmt(height)}" fill="url(#g)"${paint}/></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${position} / cover no-repeat`
}

/**
 * Verdien til CSS-egenskapen `background` for et fyll – også når den sendes
 * videre gjennom en egendefinert egenskap (`--slaids-heading-pill`) og leses
 * med `background: var(...)`.
 *
 * En heldekkende farge er nøyaktig strengen den er lagret som, så alt som fantes
 * før gradientene, tegnes byte for byte som før.
 */
export function fillCss(fill: Fill, options: FillCssOptions = {}): string {
  const opacity = options.opacity ?? 1
  if (!isGradientFill(fill)) {
    return opacity >= 1 ? fill : `color-mix(in srgb, ${fill} ${Math.round(opacity * 100)}%, transparent)`
  }
  return fill.aspectRatio === null ? cssGradient(fill, opacity) : svgGradient(fill, fill.aspectRatio, opacity)
}
