/**
 * Bakgrunnseffekter for kortflater (§ 14.3): opasitet, bakgrunnsuskarphet og
 * bakgrunnslysstyrke.
 *
 * En kortflate – et kort uten tittel, innholdet i et kort med tittel og
 * tittelplaten – kan få fyllet sitt tegnet med redusert dekkevne, og det som
 * synes bak den uskarpt og lysere eller mørkere. Lagene legges i fast
 * rekkefølge nedenfra: bakgrunnen, uskarpheten, lysstyrken, flatens fyll med
 * sin opasitet, og øverst innholdet. Effekten gjelder bare flaten: tekst, bilder,
 * skillelinjer, kantlinjer og skygger tegnes som før, og den endrer verken
 * plassbehov, sonegeometri eller hvor man kan klikke.
 *
 * Temaet har én effekt per type flate (`CardSurfaceEffects`). Hvert innhold kan
 * overstyre hver egenskap for hver flate det har, hver for seg
 * (`SurfaceEffectOverrides`). Den kanoniske formen for arv er at egenskapen
 * mangler: et innhold uten overstyring har ingen `surfaceEffects`, en flate
 * uten overstyring har ingen nøkkel, og et tomt objekt lagres aldri. Arv er
 * ikke en kopi – å endre temaet endrer alle flater uten overstyring.
 *
 * Alt som leser eller skriver effekter – lagring, kommandoer, editor og
 * agentverktøy – bruker grensene, valideringen og oppløsningen her.
 */

import { isGradientFill, type Fill } from './fill'
import { err, ok, type Result } from './result'
import type {
  PresentationTheme,
  TitledCardContent,
  TitledImageCardContent,
  UntitledCardContent,
  ZoneContent,
  ZoneContentKind,
} from './types'

/** Effekten på én kortflate. */
export interface SurfaceEffect {
  /** Fyllets dekkevne samlet, 0–1. */
  opacity: number
  /** Radiusen til bakgrunnsuskarpheten i slidens koordinater (1600 × 900), i px. */
  blur: number
  /**
   * Bakgrunnslysstyrken som faktor, 0–3 (0–300 %), der 1 er nøytral. Den
   * multipliserer fargekanalene i det som synes bak flaten (CSS
   * `backdrop-filter: brightness()`), med klipping ved full styrke – aldri en
   * innblanding av svart eller hvitt.
   */
  brightness: number
}

/** De to typene kortflater. */
export const SURFACE_KINDS = ['card', 'cardTitle'] as const
export type SurfaceKind = (typeof SURFACE_KINDS)[number]

/** Egenskapene en flate har, i fast rekkefølge. */
export const SURFACE_PROPERTIES = ['opacity', 'blur', 'brightness'] as const satisfies readonly (keyof SurfaceEffect)[]
export type SurfaceProperty = (typeof SURFACE_PROPERTIES)[number]

/**
 * Effektene på de to typene kortflater, slik temaet lagrer dem.
 *
 * `card`: kort uten tittel og innholdet i kort med tittel. `cardTitle`:
 * tittelplaten i kort med tittel og kort med tittel og bilde.
 */
export type CardSurfaceEffects = Record<SurfaceKind, SurfaceEffect>

/** Det et innhold har valgt selv for én flate. En manglende egenskap arves. */
export type SurfaceEffectOverride = Partial<SurfaceEffect>

/** Det et innhold har valgt selv. En manglende flate arver begge egenskapene. */
export type SurfaceEffectOverrides = Partial<Record<SurfaceKind, SurfaceEffectOverride>>

/**
 * En endring av én flates overstyring: et tall setter egen verdi, `null` går
 * tilbake til temaets, og en utelatt egenskap beholder det den har.
 */
export type SurfaceEffectPatch = Partial<Record<SurfaceProperty, number | null>>

/** Ingen effekt: heldekkende fyll, skarp bakgrunn med uendret lysstyrke. Temaets standard. */
export const NEUTRAL_SURFACE_EFFECT: SurfaceEffect = Object.freeze({ opacity: 1, blur: 0, brightness: 1 })

export const NEUTRAL_CARD_SURFACE_EFFECTS: CardSurfaceEffects = Object.freeze({
  card: NEUTRAL_SURFACE_EFFECT,
  cardTitle: NEUTRAL_SURFACE_EFFECT,
})

/**
 * Effekten på tittelpillene: pillene på inndelingssidene og slidetittelen når
 * den er en pille (`SLIDE_TITLE_STYLES`). Det ene stedet temaet bestemmer den,
 * så alle tittelpiller tegnes med samme flate.
 *
 * Foreløpig alltid nøytral – heldekkende fyll, skarp bakgrunn – slik
 * inndelingspillene alltid har sett ut. Temaet har ennå ingen innstilling for
 * den.
 */
export function titlePillEffect(_theme: Partial<PresentationTheme>): SurfaceEffect {
  return NEUTRAL_SURFACE_EFFECT
}

export const SURFACE_OPACITY_RANGE = Object.freeze({ min: 0, max: 1 })

/**
 * Uskarphetens grenser, felles for alle innganger.
 *
 * 24 px etter målingene i etappe 1 (`docs/CARD_SURFACE_EFFECTS_TRIAL.md`):
 * over en animert bakgrunn koster uskarpheten mer jo større radiusen er, og
 * over omtrent 24 px gir mer radius knapt synlig forskjell på en mesh-gradient.
 */
export const SURFACE_BLUR_RANGE = Object.freeze({ min: 0, max: 24 })

/**
 * Lysstyrkens grenser som faktor: 0 (svart) til 3 (300 %), med 1 som nøytral.
 * Redigeres i hele prosent.
 */
export const SURFACE_BRIGHTNESS_RANGE = Object.freeze({ min: 0, max: 3 })

/** Grensene for hver egenskap, felles for alle innganger. */
export const SURFACE_RANGES: Readonly<Record<SurfaceProperty, { min: number; max: number }>> = Object.freeze({
  opacity: SURFACE_OPACITY_RANGE,
  blur: SURFACE_BLUR_RANGE,
  brightness: SURFACE_BRIGHTNESS_RANGE,
})

/** Hva en egenskap kan være, slik en feilmelding sier det. */
const RANGE_TEXT: Record<SurfaceProperty, string> = {
  opacity: `opacity må være et tall fra ${SURFACE_OPACITY_RANGE.min} til ${SURFACE_OPACITY_RANGE.max}.`,
  blur: `blur må være et tall fra ${SURFACE_BLUR_RANGE.min} til ${SURFACE_BLUR_RANGE.max} px.`,
  brightness: `brightness må være et tall fra ${SURFACE_BRIGHTNESS_RANGE.min} til ${SURFACE_BRIGHTNESS_RANGE.max} (1 er nøytral).`,
}

/** Om `value` er en gyldig verdi for egenskapen. */
export function isSurfaceValue(property: SurfaceProperty, value: unknown): value is number {
  const range = SURFACE_RANGES[property]
  return typeof value === 'number' && Number.isFinite(value) && value >= range.min && value <= range.max
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Hvorfor en verdi ikke er en gyldig, fullstendig effekt, eller `null` når den er det. */
export function surfaceEffectRefusal(value: unknown): string | null {
  if (!isRecord(value)) return 'Effekten må være et objekt med opacity, blur og brightness.'
  for (const property of SURFACE_PROPERTIES) {
    if (!isSurfaceValue(property, value[property])) return RANGE_TEXT[property]
  }
  return null
}

/** Hvorfor temaets effekter ikke er gyldige, eller `null` når de er det. */
export function cardSurfaceEffectsRefusal(value: unknown): string | null {
  if (!isRecord(value)) return 'Kortflatenes effekter må være et objekt med card og cardTitle.'
  for (const surface of SURFACE_KINDS) {
    const refusal = surfaceEffectRefusal(value[surface])
    if (refusal) return `${surface}: ${refusal}`
  }
  return null
}

/** En gyldig effekt med bare de kjente egenskapene, i fast rekkefølge. */
export function pickSurfaceEffect(effect: SurfaceEffect): SurfaceEffect {
  return { opacity: effect.opacity, blur: effect.blur, brightness: effect.brightness }
}

/** Temaets gyldige effekter med bare de kjente flatene og egenskapene. */
export function pickCardSurfaceEffects(effects: CardSurfaceEffects): CardSurfaceEffects {
  return { card: pickSurfaceEffect(effects.card), cardTitle: pickSurfaceEffect(effects.cardTitle) }
}

/**
 * Lagrede effekter for én flate, med nøytral verdi for hver egenskap som
 * mangler eller er ugyldig – slik flater fra før egenskapen fantes, så ut.
 * Delt av migreringene og reparasjonen av lagrede dekk.
 */
export function surfaceEffectOrNeutral(value: unknown): SurfaceEffect {
  const stored = isRecord(value) ? value : {}
  const effect = { ...NEUTRAL_SURFACE_EFFECT }
  for (const property of SURFACE_PROPERTIES) {
    if (isSurfaceValue(property, stored[property])) effect[property] = stored[property]
  }
  return effect
}

/** Temaets effekter med én egenskap på én flate endret. */
export function withThemeSurfaceValue(
  effects: CardSurfaceEffects,
  surface: SurfaceKind,
  property: SurfaceProperty,
  value: number,
): CardSurfaceEffects {
  return { ...effects, [surface]: { ...effects[surface], [property]: value } }
}

/* ------------------------------------------------------------------ *
 * Hvilke flater et innhold har
 * ------------------------------------------------------------------ */

/**
 * Kortflatene hver innholdstype har. Beholdere, bilder, video og negativt rom
 * har ingen: de omfattes ikke (§ 14.3). Bildet i et bildekort er heldekkende;
 * bare tittelplaten over det har en flate.
 */
const SURFACES_BY_KIND: Record<ZoneContentKind, readonly SurfaceKind[]> = {
  'untitled-card': ['card'],
  'titled-card': ['card', 'cardTitle'],
  'titled-image-card': ['cardTitle'],
  container: [],
  image: [],
  video: [],
  'negative-space': [],
}

export function surfacesOfKind(kind: ZoneContentKind): readonly SurfaceKind[] {
  return SURFACES_BY_KIND[kind]
}

/** Innhold som kan ha egne effekter. */
export type SurfaceContent = UntitledCardContent | TitledCardContent | TitledImageCardContent

export function hasSurfaces(content: ZoneContent): content is SurfaceContent {
  return surfacesOfKind(content.kind).length > 0
}

/** Innholdets egne valg, eller et tomt sett når det ikke har noen. */
export function surfaceOverridesOf(content: ZoneContent): SurfaceEffectOverrides {
  return hasSurfaces(content) ? (content.surfaceEffects ?? {}) : {}
}

/* ------------------------------------------------------------------ *
 * Kanonisk form og validering av overstyringer
 * ------------------------------------------------------------------ */

/**
 * Hvorfor lagrede overstyringer ikke er gyldige for en innholdstype, eller
 * `null`. Den kanoniske formen er en del av regelen: et tomt objekt, en flate
 * typen ikke har, eller en ukjent egenskap er ikke en annen skrivemåte for arv,
 * men en feil.
 */
export function surfaceOverridesRefusal(kind: ZoneContentKind, value: unknown): string | null {
  if (!isRecord(value)) return 'surfaceEffects må være et objekt.'
  const surfaces = surfacesOfKind(kind)
  const keys = Object.keys(value)
  if (keys.length === 0) return 'surfaceEffects kan ikke være tomt; utelat det for å arve temaet.'
  for (const key of keys) {
    if (!surfaces.includes(key as SurfaceKind)) return `Denne innholdstypen har ingen flate «${key}».`
    const override = value[key]
    if (!isRecord(override)) return `${key} må være et objekt.`
    const properties = Object.keys(override)
    if (properties.length === 0) return `${key} kan ikke være tomt; utelat det for å arve temaet.`
    for (const property of properties) {
      if (!SURFACE_PROPERTIES.includes(property as SurfaceProperty)) return `Ukjent egenskap «${property}».`
      if (!isSurfaceValue(property as SurfaceProperty, override[property])) return RANGE_TEXT[property as SurfaceProperty]
    }
  }
  return null
}

/**
 * Overstyringene i kanonisk form: bare flater innholdstypen har, uten tomme
 * objekter. `undefined` når ingenting er igjen – da arves alt.
 */
function canonicalOverrides(
  kind: ZoneContentKind,
  overrides: SurfaceEffectOverrides,
): SurfaceEffectOverrides | undefined {
  const kept: SurfaceEffectOverrides = {}
  for (const surface of surfacesOfKind(kind)) {
    const override = overrides[surface]
    if (!override) continue
    const properties: SurfaceEffectOverride = {}
    for (const property of SURFACE_PROPERTIES) {
      if (override[property] !== undefined) properties[property] = override[property]
    }
    if (Object.keys(properties).length > 0) kept[surface] = properties
  }
  return Object.keys(kept).length > 0 ? kept : undefined
}

/** Innholdet med disse overstyringene, i kanonisk form. Det samme objektet når ingenting endres. */
export function withSurfaceOverrides<T extends ZoneContent>(content: T, overrides: SurfaceEffectOverrides): T {
  if (!hasSurfaces(content)) return content
  const next = canonicalOverrides(content.kind, overrides)
  if (sameOverrides(content.surfaceEffects, next)) return content
  const { surfaceEffects: _previous, ...rest } = content
  return (next ? { ...rest, surfaceEffects: next } : rest) as T
}

function sameOverrides(a: SurfaceEffectOverrides | undefined, b: SurfaceEffectOverrides | undefined): boolean {
  return SURFACE_KINDS.every((surface) =>
    SURFACE_PROPERTIES.every((property) => a?.[surface]?.[property] === b?.[surface]?.[property]),
  )
}

/**
 * Én flates overstyring endret: et tall settes, `null` arver, utelatt beholdes.
 * Avvist når innholdet ikke har flaten, eller et tall er utenfor grensene.
 */
export function patchSurfaceOverride<T extends ZoneContent>(
  content: T,
  surface: SurfaceKind,
  patch: SurfaceEffectPatch,
): Result<T> {
  if (!surfacesOfKind(content.kind).includes(surface)) {
    return err('INVALID_CONTENT', SURFACE_MISSING[surface])
  }
  const current = surfaceOverridesOf(content)[surface] ?? {}
  const next: SurfaceEffectOverride = { ...current }
  for (const property of SURFACE_PROPERTIES) {
    const value = patch[property]
    if (value === undefined) continue
    if (value === null) {
      delete next[property]
      continue
    }
    if (!isSurfaceValue(property, value)) return err('INVALID_ARGUMENT', RANGE_TEXT[property])
    next[property] = value
  }
  return ok(withSurfaceOverrides(content, { ...surfaceOverridesOf(content), [surface]: next }))
}

const SURFACE_MISSING: Record<SurfaceKind, string> = {
  card: 'Denne innholdstypen har ingen kortbakgrunn med gjennomsiktighet eller uskarphet.',
  cardTitle: 'Denne innholdstypen har ingen korttittel med gjennomsiktighet eller uskarphet.',
}

/**
 * Overstyringene en konvertering tar med til en ny innholdstype: de for
 * flatene begge typene har. Et kort med tittel som blir et kort uten tittel,
 * beholder innholdsflatens valg; tittelplatens har ingen flate å følge med.
 */
export function carriedSurfaceOverrides<T extends ZoneContent>(from: ZoneContent, to: T): T {
  return withSurfaceOverrides(to, surfaceOverridesOf(from))
}

/* ------------------------------------------------------------------ *
 * Oppløsning
 * ------------------------------------------------------------------ */

/** Effekten en flate tegnes med: innholdets eget valg per egenskap, ellers temaets. */
export function effectiveSurfaceEffect(
  theme: CardSurfaceEffects,
  content: ZoneContent,
  surface: SurfaceKind,
): SurfaceEffect {
  return withOverride(theme[surface], surfaceOverridesOf(content)[surface])
}

/** En arvet effekt med egne valg per egenskap lagt over. Det samme objektet når ingenting overstyres. */
export function withOverride(inherited: SurfaceEffect, own: SurfaceEffectOverride | undefined): SurfaceEffect {
  if (!own || SURFACE_PROPERTIES.every((property) => own[property] === undefined)) return inherited
  const effect = { ...inherited }
  for (const property of SURFACE_PROPERTIES) effect[property] = own[property] ?? inherited[property]
  return effect
}

/** Hvilke av flatens egenskaper innholdet arver fra temaet. */
export function inheritedSurfaceProperties(content: ZoneContent, surface: SurfaceKind): Record<SurfaceProperty, boolean> {
  const own = surfaceOverridesOf(content)[surface]
  return {
    opacity: own?.opacity === undefined,
    blur: own?.blur === undefined,
    brightness: own?.brightness === undefined,
  }
}

/** Effektene på begge typer flater for ett innhold. */
export function effectiveSurfaceEffects(theme: CardSurfaceEffects, content: ZoneContent): CardSurfaceEffects {
  return {
    card: effectiveSurfaceEffect(theme, content, 'card'),
    cardTitle: effectiveSurfaceEffect(theme, content, 'cardTitle'),
  }
}

/** Lagene en gjennomsiktig flate tegnes med (`surfaceLayers`). */
export interface SurfaceLayerPlan {
  /** Fyllagets dekkevne; 0 betyr intet fyllag. */
  fillOpacity: number
  /** Uskarphetens radius i slidens koordinater; 0 betyr ingen uskarphet. */
  blur: number
  /** Lysstyrkefaktoren bak flaten; 1 betyr uendret. */
  brightness: number
  /** Om flaten trenger et filterlag: uskarphet, lysstyrke eller begge. */
  filtered: boolean
}

/**
 * Lagene en flate tegnes med, eller `null` når den tegnes nøyaktig som før.
 *
 * En heldekkende flate trenger verken eget fyllag eller filter: det bak den
 * kan ikke ses og beregnes ikke. Ellers tegnes fyllet som et eget lag med
 * `fillOpacity` (0 = intet fyllag), og et filterlag bak det når uskarpheten er
 * positiv eller lysstyrken ikke er nøytral – lysstyrke virker også uten
 * uskarphet, og begge virker også når fyllet er helt gjennomsiktig.
 * Innstillingene endres ikke av dette – de beholdes også når den ene gjør den
 * andre usynlig.
 */
export function surfaceLayers(effect: SurfaceEffect): SurfaceLayerPlan | null {
  if (effect.opacity >= SURFACE_OPACITY_RANGE.max) return null
  const blur = Math.max(0, effect.blur)
  const brightness = Math.max(0, effect.brightness)
  return { fillOpacity: Math.max(0, effect.opacity), blur, brightness, filtered: blur > 0 || brightness !== 1 }
}

/**
 * Filterlagets `backdrop-filter`, i fast rekkefølge: først uskarpheten, så
 * lysstyrken. `blurRadius` er radiusen slik den skal skrives – en CSS-lengde
 * som kan være delt på sonens skala. `none` når planen ikke har filter.
 */
export function backdropFilterCss(plan: SurfaceLayerPlan, blurRadius = `${plan.blur}px`): string {
  const parts: string[] = []
  if (plan.blur > 0) parts.push(`blur(${blurRadius})`)
  if (plan.brightness !== 1) parts.push(`brightness(${formatFactor(plan.brightness)})`)
  return parts.length > 0 ? parts.join(' ') : 'none'
}

function formatFactor(value: number): string {
  return String(Math.round(value * 10_000) / 10_000)
}

/** Om flaten er gjennomsiktig, så det bak den synes og teksten må leses mot det. */
export function isTranslucent(effect: SurfaceEffect): boolean {
  return surfaceLayers(effect) !== null
}

/**
 * Effekten slik den tegnes over slidens bakgrunn `background`. Bak et kort
 * ligger bare bakgrunnen, og en ensfarget, heldekkende bakgrunn er den samme
 * uskarp som skarp – da brukes ingen uskarphet på den. Lysstyrken virker
 * like fullt og beholdes. Den lagrede innstillingen endres ikke.
 */
export function drawnSurfaceEffect(effect: SurfaceEffect, background: Fill): SurfaceEffect {
  return effect.blur > 0 && isOpaqueSolid(background) ? { ...effect, blur: 0 } : effect
}

/** En ensfarget, heldekkende bakgrunn: ingenting bak den kan synes gjennom og gjøres uskarpt. */
function isOpaqueSolid(fill: Fill): boolean {
  if (isGradientFill(fill)) return false
  const digits = fill.replace('#', '')
  if (digits.length === 3 || digits.length === 6) return true
  return (digits.length === 4 || digits.length === 8) && /f$/i.test(digits) && (digits.length === 4 || /ff$/i.test(digits))
}
