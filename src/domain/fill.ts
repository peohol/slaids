/**
 * Fyll: en heldekkende farge eller en gradient (IMPLEMENTATION_PLAN.md § 14.1,
 * mesh-gradienter i § 14.2).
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
import {
  isValidMeshFill,
  meshAverageColor,
  meshTextChoice,
  normalizeMeshFill,
  type MeshFill,
} from './meshFill'
import { meshImageUrl } from './meshRaster'

/**
 * Et fyll: en hex-farge, en lineær eller radiær gradient (`Gradient`, § 14.1)
 * eller en mesh-gradient (`MeshFill`, § 14.2).
 */
export type Fill = string | Gradient | MeshFill

/** En gradient av hvilken som helst type – alt et fyll kan være utenom en farge. */
export type GradientFill = Gradient | MeshFill

/** Om fyllet er en gradient av noen type (ikke en farge). */
export function isGradientFill(fill: Fill): fill is GradientFill {
  return typeof fill !== 'string'
}

/** Om fyllet er en lineær eller radiær gradient – en med fargestopp. */
export function isStopGradient(fill: Fill | null): fill is Gradient {
  return typeof fill === 'object' && fill !== null && fill.type !== 'mesh'
}

/** Om fyllet er en mesh-gradient. */
export function isMeshFill(fill: Fill | null): fill is MeshFill {
  return typeof fill === 'object' && fill !== null && fill.type === 'mesh'
}

/** Om fyllet er en animert mesh-gradient (§ 14.2): prøver og miniatyrer viser stillbildet, og merker det. */
export function isAnimatedFill(fill: Fill | null): boolean {
  return isMeshFill(fill) && fill.animation !== null
}

/** Om en ukjent verdi er en gyldig, normalisert gradient av noen type. Kaster aldri. */
export function isGradient(value: unknown): value is GradientFill {
  if (typeof value !== 'object' || value === null) return false
  if ((value as { type?: unknown }).type === 'mesh') return isValidMeshFill(value)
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

/**
 * Et fyll fra et menneske eller en agent, i sin ene normaliserte form: en
 * hex-farge med små bokstaver og seks sifre, eller en normalisert gradient.
 * Den samme kontrollen for editoren, kommandoene og agent-API-et.
 *
 * `invalidColor` er meldingen for en ugyldig farge, så hver kommando beholder
 * sin egen; en ugyldig gradient får gradientens egen forklaring.
 */
export function normalizeFill(input: unknown, invalidColor = 'Ugyldig fargeverdi.'): Result<Fill> {
  if (typeof input === 'string') {
    const hex = normalizeHex(input)
    return hex ? ok(hex) : err('INVALID_ARGUMENT', invalidColor)
  }
  if (typeof input !== 'object' || input === null) return err('INVALID_ARGUMENT', invalidColor)
  if ((input as { type?: unknown }).type === 'mesh') {
    const mesh = normalizeMeshFill(input)
    return mesh.ok ? ok(mesh.value) : err('INVALID_ARGUMENT', mesh.message)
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

/** Det omvendte av `fillAttribute`. Ugyldig JSON eller en ugyldig gradient er «ikke valgt». */
export function parseFillAttribute(value: string | null): Fill | null {
  if (!value) return null
  if (!value.startsWith('{')) return value
  try {
    return parseFill(JSON.parse(value))
  } catch {
    return null
  }
}

/**
 * Om to fyll er det samme fyllet. Rekkefølgen på nøklene teller ikke: en
 * gradient som har vært gjennom et lager (JSONB), kan komme tilbake med
 * nøklene i en annen rekkefølge, og er like fullt den samme.
 */
export function sameFill(a: Fill | null, b: Fill | null): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  if (typeof a === 'string' || typeof b === 'string') return false
  return sameJson(a, b)
}

/** Lik som JSON: nøkkelrekkefølge teller ikke, og et felt som er `undefined`, er det samme som et som mangler. */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    const other = b as unknown[]
    return a.length === other.length && a.every((entry, index) => sameJson(entry, other[index]))
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = (record: Record<string, unknown>) => Object.keys(record).filter((key) => record[key] !== undefined)
  const leftKeys = keys(left)
  return leftKeys.length === keys(right).length && leftKeys.every((key) => sameJson(left[key], right[key]))
}

/* ------------------------------------------------------------------ *
 * Tekst på et fyll
 * ------------------------------------------------------------------ */

const choices = new WeakMap<GradientFill, GradientTextChoice>()

function cachedChoice(gradient: GradientFill): GradientTextChoice {
  let choice = choices.get(gradient)
  if (!choice) {
    choice = gradient.type === 'mesh' ? meshTextChoice(gradient) : gradientTextChoice(gradient)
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
  /** Om teksten tegnes hvit med tynn svart kontur og skygge (se `GradientTextChoice`). */
  outline: boolean
}

/**
 * Tekstfargen og hvor lesbar den er. Bare en gradient kan komme under kravet:
 * for en heldekkende farge velger `bestTextColor` alltid en som når det.
 */
export function fillContrast(fill: Fill): FillContrast {
  if (isGradientFill(fill)) return cachedChoice(fill)
  const text = bestTextColor(fill)
  const minContrast = contrastRatio(fill, text)
  return { text, minContrast, sufficient: minContrast >= MIN_TEXT_CONTRAST, outline: false }
}

/** Dekorativ skygge under tekst i fargen `text` – bare hvit tekst får en. */
export function textShadowForText(text: string): string | undefined {
  return text === WHITE ? '0 1px 2px rgba(0,0,0,0.45)' : undefined
}

/**
 * Hvordan tekst tegnes på en flate (§ 14, «Tekst med kontur»): fargen, og om
 * den har tynn svart kontur. Skyggen følger av de to: konturtekst har en
 * skygge i forhold til skriftstørrelsen (`OUTLINE_TEXT`), hvit tekst ellers den
 * vanlige dekorative skyggen, svart tekst ingen.
 */
export interface TextLook {
  color: string
  outline: boolean
}

/**
 * Konturen og skyggen på tekst med kontur, i em – i forhold til
 * skriftstørrelsen der de tegnes, så en stor tittel og en liten brødtekst får
 * like tynn kontur i forhold til bokstavene. Konturen tegnes bak fyllet
 * (`paint-order: stroke fill`), så bare den ytre halvdelen synes og den hvite
 * delen av bokstavene er like bred som uten kontur.
 */
export const OUTLINE_TEXT = Object.freeze({
  /** Hele strekets bredde; halvparten ligger utenfor bokstavene. */
  stroke: '0.06em',
  strokeColor: '#000',
  shadow: '0 0.04em 0.09em rgba(0, 0, 0, 0.42)',
})

/**
 * Skyggen under tekst med dette utseendet, eller `undefined` når den ikke har
 * noen. Tekst på en pille har aldri hatt den dekorative skyggen, og får bare
 * konturens skygge (`pill`).
 */
export function textLookShadow(look: TextLook, { pill = false }: { pill?: boolean } = {}): string | undefined {
  if (look.outline) return OUTLINE_TEXT.shadow
  return pill ? undefined : textShadowForText(look.color)
}

/** Hvordan tekst på fyllet tegnes. */
export function fillTextLook(fill: Fill): TextLook {
  const { text, outline } = fillContrast(fill)
  return { color: text, outline }
}

/** En diskret skillelinje mellom tekst i fargen `text`. */
export function dividerColorForText(text: string): string {
  return text === WHITE ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.16)'
}

/** Dekorativ skygge under hvit tekst – lesbarheten avhenger aldri av den. */
export function fillTextShadow(fill: Fill): string | undefined {
  return textShadowForText(fillTextColor(fill))
}

export function isDarkFill(fill: Fill): boolean {
  return fillTextColor(fill) === WHITE
}

/** En diskret skillelinje som syns på fyllet. */
export function fillDividerColor(fill: Fill): string {
  return dividerColorForText(fillTextColor(fill))
}

/**
 * Én farge for fyllet, der bare én farge kan brukes: fargen selv, eller
 * snittet av gradienten. Aldri det som tegnes på en flate som kan vise
 * gradienten – se `gradientAverageColor`.
 */
export function fillBaseColor(fill: Fill): string {
  if (!isGradientFill(fill)) return fill
  return fill.type === 'mesh' ? meshAverageColor(fill) : gradientAverageColor(fill)
}

/* ------------------------------------------------------------------ *
 * CSS
 * ------------------------------------------------------------------ */

export interface FillCssOptions {
  /** Dekkevne 0–1, for fyll som skal være halvgjennomsiktige. */
  opacity?: number
  /**
   * Verdien settes i en CSS-variabel (`--slaids-heading-pill`) som bare det
   * som faktisk leser den, tegner. Betyr noe bare for mesh-gradienter: bildet
   * telles da ikke før nettleseren har vist at det brukes (`tallyMeshImages`).
   */
  variable?: boolean
}

/** Desimalene et tall i CSS skrives med: prosent av objektet, så langt under en piksel. */
const CSS_DECIMALS = 4
/**
 * Desimalene et tall i SVG-flaten skrives med. Flaten kan være mange ganger
 * større enn objektet (proporsjoner ned til 0,01 beskjæres til objektet), så
 * en hundredels prosent av aksen kan være flere titalls synlige piksler; med
 * åtte desimaler blir en smal overgang aldri en skarp kant av avrunding.
 */
const SVG_DECIMALS = 8

function fmt(value: number, decimals = CSS_DECIMALS): string {
  const factor = 10 ** decimals
  return String(Math.round(value * factor) / factor)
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
    steps.add(Math.round((i / MIDPOINT_STEPS) * 1e9) / 1e9)
    steps.add(Math.round(transitionPositionForWeight(i / MIDPOINT_STEPS, midpoint) * 1e9) / 1e9)
  }
  return [...steps].sort((a, b) => a - b)
}

/** Et fargestopp i en overgang: `t` er 0 ved den førstes slutt og 1 ved den nestes start. */
interface TransitionStop {
  t: number
  color: string
}

/**
 * Overgangen etter farge `index` slik både CSS og SVG tegner den: fargene i
 * endene, og der midtpunktet er forskjøvet, mellomstopp langs overgangskurven
 * (`transitionWeight`). Verken CSS eller SVG kan tegne den kurven selv – CSS'
 * interpolasjonsmidtpunkt er en annen kurve, og SVG har ingen – så den skrives
 * ut her, ett sted, og blir lik i begge. Mellom to stopp blandes i sRGB, som i
 * resten av modellen.
 */
function transitionStops(gradient: Gradient, index: number): TransitionStop[] {
  const from = gradient.stops[index].color
  const to = gradient.stops[index + 1].color
  const midpoint = gradient.midpoints[index]
  const ends = [
    { t: 0, color: from },
    { t: 1, color: to },
  ]
  if (transitionWidth(gradient, index) === 0 || midpoint === DEFAULT_TRANSITION_MIDPOINT) return ends
  const a = hexToRgb(from) as Rgb
  const b = hexToRgb(to) as Rgb
  const inner = midpointSteps(midpoint).map((t) => ({ t, color: rgbToHex(mixRgb(a, b, transitionWeight(t, midpoint))) }))
  return [ends[0], ...inner, ends[1]]
}

/**
 * Fargestoppene som CSS: hver farges intervall med to posisjoner (ett punkt
 * med én), og mellomstoppene i overgangene mellom dem.
 */
function cssStops(gradient: Gradient, opacity: number): string {
  const parts: string[] = []
  gradient.stops.forEach((stop, i) => {
    const paint = rgbaOf(stop.color, opacity)
    parts.push(
      stop.start === stop.end ? `${paint} ${fmt(stop.start)}%` : `${paint} ${fmt(stop.start)}% ${fmt(stop.end)}%`,
    )
    if (i === gradient.stops.length - 1) return
    const width = transitionWidth(gradient, i)
    for (const inner of transitionStops(gradient, i).slice(1, -1)) {
      parts.push(`${rgbaOf(inner.color, opacity)} ${fmt(stop.end + inner.t * width)}%`)
    }
  })
  return parts.join(', ')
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

const svgFmt = (value: number) => fmt(value, SVG_DECIMALS)

/** Stoppene i én overgang som SVG; endene fylles ut med endefargene (`pad`). */
function svgTransitionStops(gradient: Gradient, index: number): string {
  return transitionStops(gradient, index)
    .map(({ t, color }) => `<stop offset="${svgFmt(t)}" stop-color="${color}"/>`)
    .join('')
}

/** Den lengste siden i SVG-flatens koordinatsystem; bare presisjon, ikke størrelse. */
const SVG_UNIT = 1000

/**
 * Gradienten i SVG-flaten som lag, én overgang per lag, hver med en gradient
 * som bare strekker seg over sin egen overgang.
 *
 * Hvorfor ikke én gradient over hele aksen: nettleseren (Skia) regner to stopp
 * som ligger nærmere enn 1/4096 av gradientens lengde, som én skarp kant. En
 * flate med proporsjoner ned til 0,01 kan være hundre ganger større enn
 * objektet den dekker, og da ville en smal, synlig overgang blitt en kant. Med
 * én gradient per overgang er det overgangens egen bredde som teller.
 *
 * Lineær: i et koordinatsystem langs gradientlinjen (x langs aksen) dekker
 * hvert lag alt fra overgangens start og utover; foran sin overgang har det
 * den første fargen, bak den den neste (`pad`), og neste lag legges over fra
 * sin overgang. Radiær: i ellipsens koordinatsystem (en sirkel er 100 %)
 * dekker hvert lag alt innenfor der den neste fargen slutter, fra den ytterste
 * overgangen og innover; innenfor overgangen har det den første fargen (`fr`),
 * utenfor den den neste, og et innenforliggende lag legges over. Begge deler gir i hvert punkt fargen
 * `gradientColorAt` gir.
 */
function svgLayers(gradient: Gradient, width: number, height: number): { definitions: string; shapes: string } {
  const definitions: string[] = []
  const shapes: string[] = []
  const { stops } = gradient
  const last = stops.length - 1
  if (gradient.type === 'linear') {
    const line = linearGradientLine(gradient.angle, width, height)
    const dx = line.x2 - line.x1
    const dy = line.y2 - line.y1
    const length = Math.hypot(dx, dy)
    // Langt nok på tvers og forbi endene til å dekke hele flaten uansett vinkel.
    const reach = Math.hypot(width, height)
    const band = (from: number, fill: string) =>
      `<rect x="${svgFmt(from)}" y="${svgFmt(-reach)}" width="${svgFmt(length + reach - from)}" ` +
      `height="${svgFmt(2 * reach)}" fill="${fill}"/>`
    shapes.push(band(-reach, stops[0].color))
    for (let i = 0; i < last; i++) {
      const from = (stops[i].end / 100) * length
      const to = (stops[i + 1].start / 100) * length
      if (to === from) {
        shapes.push(band(from, stops[i + 1].color))
        continue
      }
      definitions.push(
        `<linearGradient id="g${i}" gradientUnits="userSpaceOnUse" x1="${svgFmt(from)}" y1="0" ` +
          `x2="${svgFmt(to)}" y2="0">${svgTransitionStops(gradient, i)}</linearGradient>`,
      )
      shapes.push(band(from, `url(#g${i})`))
    }
    const frame = `translate(${svgFmt(line.x1)} ${svgFmt(line.y1)}) rotate(${svgFmt((Math.atan2(dy, dx) * 180) / Math.PI)})`
    return { definitions: definitions.join(''), shapes: `<g transform="${frame}">${shapes.join('')}</g>` }
  }
  const extent = radialExtent(gradient.center)
  const cx = (gradient.center.x / 100) * width
  const cy = (gradient.center.y / 100) * height
  const base = `<rect width="${svgFmt(width)}" height="${svgFmt(height)}" fill="${stops[last].color}"/>`
  // Ellipsen (100 %) har radius SVG_UNIT i lagenes koordinatsystem, så radiene
  // aldri blir så små at nettleseren regner med avrundede småtall.
  for (let i = last - 1; i >= 0; i--) {
    const inner = (stops[i].end / 100) * SVG_UNIT
    const outer = (stops[i + 1].start / 100) * SVG_UNIT
    // Laget kan gå ut til der neste farge slutter, for der har det den fargen
    // uansett. Da ligger kanten (som nettleseren tegner som en mangekant, unøyaktig
    // i spissen av en svært smal ellipse) der fargen ikke skifter.
    const edge = (stops[i + 1].end / 100) * SVG_UNIT
    if (edge === 0) continue
    if (outer === inner) {
      shapes.push(`<circle r="${svgFmt(outer)}" fill="${stops[i].color}"/>`)
      continue
    }
    definitions.push(
      `<radialGradient id="g${i}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${svgFmt(outer)}" ` +
        `fr="${svgFmt(inner)}">${svgTransitionStops(gradient, i)}</radialGradient>`,
    )
    shapes.push(`<circle r="${svgFmt(edge)}" fill="url(#g${i})"/>`)
  }
  const frame =
    `translate(${svgFmt(cx)} ${svgFmt(cy)}) ` +
    `scale(${svgFmt((extent * width) / SVG_UNIT)} ${svgFmt((extent * height) / SVG_UNIT)})`
  return { definitions: definitions.join(''), shapes: `${base}<g transform="${frame}">${shapes.join('')}</g>` }
}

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
  const { definitions, shapes } = svgLayers(gradient, width, height)
  /*
   * For en radiær legger `background-position: x% y%` punktet x % y % i bildet
   * over punktet x % y % i objektet. Sentrum står derfor på samme relative sted
   * i flaten og i objektet – det stedet brukeren valgte i objektets synlige
   * flate – uten at objektets størrelse trengs. Med sentrum i 50 % 50 % er
   * flaten sentrert, som den lineære alltid er.
   */
  const position =
    gradient.type === 'radial' ? `${svgFmt(gradient.center.x)}% ${svgFmt(gradient.center.y)}%` : '50% 50%'
  // Lagene dekker hverandre, så gjennomsiktighet gjelder dem samlet.
  const group = opacity < 1 ? ` opacity="${svgFmt(opacity)}"` : ''
  // Uten bredde og høyde, og uten `preserveAspectRatio="none"`: da har bildet
  // proporsjonene fra `viewBox` og ingen egen størrelse, og `cover` skalerer
  // det proporsjonalt. Med `none` ville nettleseren strukket det til boksen.
  // Alt utenfor flaten klippes av `viewBox`.
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgFmt(width)} ${svgFmt(height)}">` +
    `<defs>${definitions}</defs><g${group}>${shapes}</g></svg>`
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
  if (!isGradientFill(fill)) return solidCss(fill, opacity)
  if (fill.type === 'mesh') return meshCss(fill, opacity, options.variable ?? false)
  return fill.aspectRatio === null ? cssGradient(fill, opacity) : svgGradient(fill, fill.aspectRatio, opacity)
}

function solidCss(color: string, opacity: number): string {
  return opacity >= 1 ? color : `color-mix(in srgb, ${color} ${Math.round(opacity * 100)}%, transparent)`
}

/**
 * En mesh-gradient: stillbildet (§ 14.2) som bakgrunnsbilde. Med objektets
 * proporsjoner strekkes det kvadratiske bildet til objektet – posisjonene i
 * definisjonen er normaliserte, så det er nøyaktig gradientflaten –, med egne
 * proporsjoner dekker det objektet (`cover`), sentrert, og overskuddet
 * beskjæres, som for de andre gradientene. Lar bildet seg ikke tegne, tegnes
 * fyllets representative farge, så sliden aldri står tom.
 */
function meshCss(fill: MeshFill, opacity: number, variable: boolean): string {
  const url = meshImageUrl(fill, { opacity, variable })
  if (!url) return solidCss(fillBaseColor(fill), opacity)
  const size = fill.aspectRatio === null ? '100% 100%' : 'cover'
  return `url("${url}") 50% 50% / ${size} no-repeat`
}
