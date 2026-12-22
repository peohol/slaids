/**
 * Skyggene på slidene (§ 15.6 C): skyggen kort, bilder, piller, miniapp-rammer
 * og øvrige bokser kaster.
 *
 * Temaet lagrer én skygge (`BoxShadow`) og en global bryter
 * (`PresentationTheme.boxShadows`). Å skru skyggene av beholder verdiene, så de
 * kommer tilbake som de var når de skrus på igjen.
 *
 * En skygge er maling utenfor boksen og faller i gapet rundt den: innholdet
 * klippes av `.zone-content`, ikke av sonen, så skyggen koster ingen
 * geometri, og kortet fyller fortsatt sonen sin nøyaktig.
 *
 * Alle mål er logiske slide-px (sliden er 1600 × 900), så skyggen skaleres med
 * sliden i editoren, filmstripen, fullskjerm og eksport. En skygge er bare
 * maling: den flytter ingenting, skjuler ingenting og påvirker verken geometri
 * eller innholdstilpasning.
 *
 * Skyggen tegnes i to lag: hovedskyggen slik temaet beskriver den, og under den
 * en kort, mørkere kontaktskygge avledet av den samme beskrivelsen
 * (`boxShadowCss`). Standardverdien gir nøyaktig skyggen alle dekk hadde før
 * skyggen kunne justeres, så gamle dekk og maler ser ut som før.
 *
 * Alt som leser eller skriver skyggen – lagring, migrering, kommandoer,
 * editor og agentverktøy – bruker grensene, valideringen og avledningen her.
 */

import { hexToRgb, normalizeHex } from './color'
import { err, ok, type Result } from './result'
import type { PresentationTheme } from './types'

/** Skyggen temaet lagrer. Mål i logiske slide-px. */
export interface BoxShadow {
  /** Vannrett forskyvning; positiv mot høyre. */
  offsetX: number
  /** Loddrett forskyvning; positiv nedover. */
  offsetY: number
  /** Uskarphetsradius; 0 er en skarp skygge. */
  blur: number
  /** Spredning; negativ krymper skyggen innenfor boksen. */
  spread: number
  /** Skyggens farge som `#rrggbb`. */
  color: string
  /** Hovedskyggens dekkevne, 0–1. */
  opacity: number
}

/** De tallene en skygge har, i den rekkefølgen editoren viser dem. */
export const BOX_SHADOW_NUMBERS = ['blur', 'spread', 'offsetX', 'offsetY', 'opacity'] as const satisfies readonly (keyof BoxShadow)[]
export type BoxShadowNumber = (typeof BOX_SHADOW_NUMBERS)[number]

export interface BoxShadowRange {
  min: number
  max: number
  /** Trinnet i editorens glidebrytere og tallfelt. Lagring og agent godtar alle tall i intervallet. */
  step: number
}

/**
 * Grensene for hvert tall, felles for alle innganger.
 *
 * Forskyvningen og uskarpheten går til 64 px – fire ganger dagens skygge og
 * omtrent et globalt gap ved største luft – og spredningen halvparten så langt
 * hver vei. Større verdier gir ikke lenger en skygge, bare en mørk flate over
 * nabokortene.
 */
export const BOX_SHADOW_RANGES: Readonly<Record<BoxShadowNumber, BoxShadowRange>> = Object.freeze({
  blur: Object.freeze({ min: 0, max: 64, step: 1 }),
  spread: Object.freeze({ min: -32, max: 32, step: 1 }),
  offsetX: Object.freeze({ min: -64, max: 64, step: 1 }),
  offsetY: Object.freeze({ min: -64, max: 64, step: 1 }),
  opacity: Object.freeze({ min: 0, max: 1, step: 0.01 }),
})

/**
 * Standardskyggen: skyggen alle dekk hadde før den kunne justeres
 * (`0 5px 16px rgba(0, 0, 0, 0.28), 0 1px 3px rgba(0, 0, 0, 0.20)`), og den
 * gamle dekk og maler migreres til.
 */
export const DEFAULT_BOX_SHADOW: Readonly<BoxShadow> = Object.freeze({
  offsetX: 0,
  offsetY: 5,
  blur: 16,
  spread: 0,
  color: '#000000',
  opacity: 0.28,
})

/**
 * Kontaktskyggen er hovedskyggen i mindre målestokk: kortere forskyvning og
 * spredning, mindre uskarphet og noe svakere. Forholdstallene er de to lagene
 * i standardskyggen (5 → 1, 16 → 3, 0,28 → 0,20).
 *
 * Kontaktskyggen tones inn med uskarpheten opp til standardskyggens radius:
 * en skarp skygge har ingen myk kant å forankre, og et ekstra skarpt lag
 * ville bare tegnet en mørkere stripe langs boksen.
 */
const CONTACT = Object.freeze({ offset: 1 / 5, spread: 1 / 5, blur: 3 / 16, opacity: 0.2 / 0.28 })

/** Tall i CSS uten flyttallsstøy (0.20000000000000004 → 0.2). */
function css(value: number): string {
  const rounded = Math.round(value * 1000) / 1000
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

function px(value: number): string {
  const text = css(value)
  return text === '0' ? '0' : `${text}px`
}

/** Ett lag i skyggen, i logiske px. */
interface ShadowLayer {
  offsetX: number
  offsetY: number
  blur: number
  spread: number
  alpha: number
}

/**
 * Lagene skyggen tegnes med: hovedskyggen og et avledet kontaktlag tett under
 * flaten. Ingen lag når skyggen ikke synes. Den ene kilden både for CSS-en og
 * for hvor langt skyggen når (`boxShadowReach`).
 */
function shadowLayers(style: BoxShadow): ShadowLayer[] {
  if (!(style.opacity > 0)) return []
  const main = { offsetX: style.offsetX, offsetY: style.offsetY, blur: style.blur, spread: style.spread, alpha: style.opacity }
  const contactAlpha = style.opacity * CONTACT.opacity * Math.min(1, style.blur / DEFAULT_BOX_SHADOW.blur)
  if (!(Math.round(contactAlpha * 1000) > 0)) return [main]
  return [
    main,
    {
      offsetX: style.offsetX * CONTACT.offset,
      offsetY: style.offsetY * CONTACT.offset,
      blur: style.blur * CONTACT.blur,
      spread: style.spread * CONTACT.spread,
      alpha: contactAlpha,
    },
  ]
}

function layerCss(layer: ShadowLayer, color: string): string {
  const rgb = hexToRgb(color) ?? { r: 0, g: 0, b: 0 }
  const parts = [px(layer.offsetX), px(layer.offsetY), px(layer.blur)]
  if (css(layer.spread) !== '0') parts.push(px(layer.spread))
  return `${parts.join(' ')} rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${css(layer.alpha)})`
}

/**
 * Skyggen som CSS `box-shadow`, eller `none` når den ikke synes. Den ene
 * avledningen: alle renderere leser den via `cardShadow` i `metrics.ts`.
 */
export function boxShadowCss(style: BoxShadow): string {
  const layers = shadowLayers(style)
  return layers.length === 0 ? 'none' : layers.map((layer) => layerCss(layer, style.color)).join(', ')
}

/**
 * Den samme skyggen, med dekkevnen ganget med presentasjonstrinnets faktor
 * (`--slaids-step-shadow-opacity`, § 24.1 E).
 *
 * En flate med filterlag kan ikke tones ned med opasitet på seg selv uten å
 * miste bakgrunnsuskarpheten, så trinnet toner i stedet lagene dens hver for
 * seg – og skyggen gjennom fargene sine. Uten variabelen er faktoren 1 og
 * skyggen nøyaktig som `boxShadowCss` tegner den.
 */
export function stepScaledShadow(shadow: string): string {
  return shadow.replace(
    /rgba\((\s*[\d.]+\s*),(\s*[\d.]+\s*),(\s*[\d.]+\s*),\s*([\d.]+)\s*\)/g,
    (_, r: string, g: string, b: string, alpha: string) =>
      `rgba(${r},${g},${b}, calc(${alpha} * var(--slaids-step-shadow-opacity, 1)))`,
  )
}

/**
 * Hvor langt utenfor flaten skyggen kan tegne, i logiske px: forskyvningen
 * langs den lengste aksen, pluss spredningen og uskarphetsradiusen. 0 når
 * skyggen ikke synes. Brukt der en forminsket sone klipper innholdet sitt, så
 * skyggen aldri skjæres av (`scaledZoneClipMargin` i `metrics.ts`).
 */
export function boxShadowReach(style: BoxShadow): number {
  return Math.max(
    0,
    ...shadowLayers(style).map(
      (layer) => Math.max(Math.abs(layer.offsetX), Math.abs(layer.offsetY)) + Math.max(0, layer.spread) + layer.blur,
    ),
  )
}

/** Hvor langt utenfor hver side av flaten skyggen kan tegne, i logiske px. */
export interface ShadowExtents {
  left: number
  right: number
  top: number
  bottom: number
}

/** Som `boxShadowReach`, per side: forskyvningen flytter skyggen bare én vei. */
export function boxShadowExtents(style: BoxShadow): ShadowExtents {
  const layers = shadowLayers(style)
  const reach = (offset: (layer: ShadowLayer) => number) =>
    Math.max(0, ...layers.map((layer) => offset(layer) + layer.spread + layer.blur))
  return {
    left: reach((layer) => -layer.offsetX),
    right: reach((layer) => layer.offsetX),
    top: reach((layer) => -layer.offsetY),
    bottom: reach((layer) => layer.offsetY),
  }
}

/** Skyggen et tema tegner: temaets egen, eller standardskyggen når temaet er fra før den kunne justeres. */
export function themeBoxShadow(theme?: Partial<Pick<PresentationTheme, 'boxShadow'>>): BoxShadow {
  return theme?.boxShadow ?? DEFAULT_BOX_SHADOW
}

/** Hva et tall kan være, slik en feilmelding sier det. */
const RANGE_TEXT: Record<BoxShadowNumber, string> = {
  blur: rangeText('blur', BOX_SHADOW_RANGES.blur, ' px'),
  spread: rangeText('spread', BOX_SHADOW_RANGES.spread, ' px'),
  offsetX: rangeText('offsetX', BOX_SHADOW_RANGES.offsetX, ' px'),
  offsetY: rangeText('offsetY', BOX_SHADOW_RANGES.offsetY, ' px'),
  opacity: rangeText('opacity', BOX_SHADOW_RANGES.opacity, ''),
}

function rangeText(name: string, range: BoxShadowRange, unit: string): string {
  return `${name} må være et tall fra ${range.min} til ${range.max}${unit}.`
}

const COLOR_TEXT = 'color må være en farge som #rrggbb.'

/** Om `value` er et gyldig tall for egenskapen. */
export function isBoxShadowValue(property: BoxShadowNumber, value: unknown): value is number {
  const range = BOX_SHADOW_RANGES[property]
  return typeof value === 'number' && Number.isFinite(value) && value >= range.min && value <= range.max
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Hvorfor en verdi ikke er en gyldig, fullstendig skygge, eller `null` når den er det. */
export function boxShadowRefusal(value: unknown): string | null {
  if (!isRecord(value)) return 'Skyggen må være et objekt med blur, spread, offsetX, offsetY, color og opacity.'
  for (const property of BOX_SHADOW_NUMBERS) {
    if (!isBoxShadowValue(property, value[property])) return RANGE_TEXT[property]
  }
  if (typeof value.color !== 'string' || normalizeHex(value.color) === null) return COLOR_TEXT
  return null
}

/** En endring av skyggen: en utelatt egenskap beholder det den har. */
export type BoxShadowPatch = Partial<BoxShadow>

/**
 * Skyggen med endringen lagt over, eller en avvisning som sier hva som er galt.
 * Ukjente nøkler avvises, så en skrivefeil fra en agent ikke forsvinner i
 * stillhet. Fargen lagres normalisert (`#rrggbb`, små bokstaver).
 */
export function applyBoxShadowPatch(current: BoxShadow, patch: unknown): Result<BoxShadow> {
  if (!isRecord(patch)) return err('INVALID_ARGUMENT', 'Skyggeendringen må være et objekt.')
  const known = new Set<string>([...BOX_SHADOW_NUMBERS, 'color'])
  const unknown = Object.keys(patch).find((key) => !known.has(key))
  if (unknown !== undefined) return err('INVALID_ARGUMENT', `Ukjent skyggeegenskap: ${unknown}.`)
  const next: BoxShadow = { ...current }
  for (const property of BOX_SHADOW_NUMBERS) {
    const value = patch[property]
    if (value === undefined) continue
    if (!isBoxShadowValue(property, value)) return err('INVALID_ARGUMENT', RANGE_TEXT[property])
    next[property] = value
  }
  if (patch.color !== undefined) {
    const color = typeof patch.color === 'string' ? normalizeHex(patch.color) : null
    if (color === null) return err('INVALID_ARGUMENT', COLOR_TEXT)
    next.color = color
  }
  return ok(next)
}

/**
 * Skyggen slik et lagret tema har den, reparert: en manglende eller ugyldig
 * skygge blir standardskyggen (slik alle dekk så ut før den kunne justeres),
 * og fargen normaliseres. Delt av migreringen, reparasjonen og lesingen av
 * temamaler, så de ikke kan være uenige.
 */
export function boxShadowOrDefault(value: unknown): BoxShadow {
  if (boxShadowRefusal(value) !== null) return { ...DEFAULT_BOX_SHADOW }
  const stored = value as BoxShadow
  return {
    offsetX: stored.offsetX,
    offsetY: stored.offsetY,
    blur: stored.blur,
    spread: stored.spread,
    color: normalizeHex(stored.color) ?? DEFAULT_BOX_SHADOW.color,
    opacity: stored.opacity,
  }
}

/** Om to skygger er like – for å la være å lagre en endring som ikke endrer noe. */
export function sameBoxShadow(a: BoxShadow, b: BoxShadow): boolean {
  return (
    BOX_SHADOW_NUMBERS.every((property) => a[property] === b[property]) &&
    normalizeHex(a.color) === normalizeHex(b.color)
  )
}
