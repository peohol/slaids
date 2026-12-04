/**
 * The presentation's theme: what the whole deck is drawn in.
 *
 * A theme is a handful of values and one command. `setTheme` already owns all of
 * them — it normalises the colour, refuses an empty font, bounds the two scales
 * and re-measures the deck against the *prospective* theme — so this file
 * translates names and does nothing else. There is no validation here, no
 * clamping, and no second idea of what a legal theme is.
 *
 * Four things about the contract are decisions rather than plumbing:
 *
 *  - **Reading is part of `get_presentation`, not a `get_theme`.** The theme is
 *    global, small, and needed by anything that plans a slide. An agent that has
 *    read the presentation has read its theme, and a second read-only operation
 *    would be one more call for something already in hand.
 *  - **Skrifter er katalog-id-er, ikke CSS-stabler**, og bare de garanterte.
 *    `domain/fonts.ts` er den ene katalogen. Med hele Google Fonts i den
 *    (§ 15.6 B) finnes valgene med `list_fonts` og kontrolleres mot katalogen
 *    når inndataene leses (`operations/fonts.ts`), i stedet for å stå som en
 *    enum med tusenvis av verdier i hvert skjema. Garantert betyr en *nettfont*
 *    – en Slaids henter selv, så også en hodeløs rendrer kan få den; se «Web
 *    fonts» under – med målt bredde. Den lagrede verdien er fortsatt stabelen;
 *    id-en er navnet den går under.
 *  - **The scales are the domain's interval, not the chooser's four buttons.**
 *    `SPACING_RANGE` and `FONT_SCALE_RANGE` are the real limits, and the fit
 *    guard decides what is usable inside them: an agent that wants 1.12 has
 *    asked for something legal, and refusing it here would be a rule the domain
 *    does not have. The four named settings are quoted in the description —
 *    from `SPACING_PRESETS` and `FONT_SCALE_PRESETS`, so the vocabulary an agent
 *    is told is the vocabulary the editor shows — as a way to say "normal",
 *    never as the only values accepted.
 *  - **A colour is any hex value**, exactly like `set_section_colors`. The
 *    editor's swatch grid is a way to click a colour, not a restriction the
 *    domain has.
 *
 * ### Web fonts, headless measurement, and what a preview can promise
 *
 * A font decides how much text fits, so "which font was this approved against?"
 * has to have one answer — and the picture an agent then looks at has to be in
 * that same font. Three mechanisms, and they only agree because the input is
 * restricted:
 *
 *  - **In the browser** the fit gate measures the real DOM, so the answer is
 *    whichever face is loaded at that moment. Derfor venter skriftvelgeren
 *    (`useFontCommit`) på `ensureWebFonts` før den kaller `setTheme`: målt midt
 *    i nedlastingen ville et tema blitt godkjent mot reservefonten og så tegnet
 *    i noe annet.
 *  - **Headless — which is every agent call** — nothing is measured. The
 *    estimator reads `advanceRatioFor(stack)`, a number the catalogue states for
 *    *that* font, and it is the same number whether the font's bytes ever arrive
 *    or not. So a fit answer always describes the font that was named.
 *  - **A rendered preview** is drawn by a headless Chromium, which has the faces
 *    Slaids handed it and nothing else. A local font — Calibri, Segoe UI, Times
 *    New Roman — is one Slaids cannot hand anybody: there is nothing to fetch,
 *    so the fetch trivially succeeds, the rasterizer has no family to wait for,
 *    and the container silently substitutes. The fit answer would then describe
 *    Calibri while the picture showed something else, and `fontsReady` would say
 *    the picture was fine.
 *
 * Det siste tilfellet er grunnen til at `set_theme` bare tar garanterte fonter,
 * ikke hele katalogen: en agent kan ikke velge en font der previewet stille
 * ville brukt en annen. Et dekk kan likevel *ha* en slik font, fordi en person
 * kan velge den i editoren, så begge de andre endene er ærlige om det: lesingen
 * merker den `guaranteed: false`, og `render_slide_preview` melder
 * `fontsReady: false` med en advarsel som nevner den, i stedet for et bilde som
 * gir seg ut for å være dekkets egen skrift.
 */

import { z } from 'zod'
import { removeThemeLogo, setTheme, setThemeLogo, updateThemeLogo } from '../../domain/commands'
import {
  THEME_FONT_ROLES,
  findFontByStack,
  fontStackFor,
  isGuaranteedFont,
  type FontId,
  type ThemeFontRole,
  type ThemeFonts,
  themeFont,
  withChosenFont,
} from '../../domain/fonts'
import { applyBoxShadowPatch, BOX_SHADOW_RANGES, DEFAULT_BOX_SHADOW, type BoxShadow, type BoxShadowPatch } from '../../domain/boxShadow'
import {
  FONT_SCALE_PRESETS,
  FONT_SCALE_RANGE,
  geometryForTheme,
  showsProgressIndicator,
  SPACING_PRESETS,
  SPACING_RANGE,
  type ThemeScalePreset,
} from '../../domain/metrics'
import {
  LOGO_MIN_HEIGHT,
  LOGO_SECTION_PLACEMENTS,
  LOGO_SECTION_VISIBILITIES,
  LOGO_SLIDE_POSITIONS,
  PROGRESS_BAR_HEIGHT,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  SLIDE_TITLE_STYLES,
  TITLED_CARD_STYLES,
  type LogoSectionPlacement,
  type LogoSectionVisibility,
  type LogoSlidePosition,
  type SlideTitleStyle,
  type TitledCardStyle,
} from '../../domain/constants'
import type { LogoReservation } from '../../domain/geometry'
import { deckLogoLayout, type LogoDeck, type ThemeLogoPatch } from '../../domain/logo'
import { err, ok, type Result } from '../../domain/result'
import {
  SURFACE_OPACITY_RANGE,
  SURFACE_PROPERTIES,
  SURFACE_RANGES,
  surfaceStepList,
  THEME_SURFACE_GROUPS,
  themeGroupEffect,
  withSharedSurfaceValue,
  withThemeSurfaceValue,
  type SurfaceEffect,
  type SurfaceEffectPatch,
  type SurfaceProperty,
  type ThemeSurfaceEffects,
  type ThemeSurfaceGroup,
} from '../../domain/surfaceEffect'
import type { Presentation, PresentationTheme } from '../../domain/types'
import { assetIdSchema, defineOperation, expectedRevisionSchema, presentationIdSchema } from '../operation'
import { mutatePresentation, structuralOptions } from '../presentation'
import { agentFontIdSchema, FONT_ID_HINT } from './fonts'
import type { AgentResult } from '../types'

/* ------------------------------------------------------------------ *
 * The theme, as an agent reads it
 * ------------------------------------------------------------------ */

/**
 * One of the two font choices.
 *
 * `fontId` is what `set_theme` takes back; `stack` is what the document stores.
 * A deck whose stack is not in the catalogue — an older document, or one
 * imported from a Slaids that offered a font this one does not — reports
 * `fontId: null` rather than the nearest guess: the agent can then see that it
 * cannot reproduce the current font, only replace it.
 *
 * `guaranteed` is the same distinction one step further out, and it is reported
 * rather than hidden because a deck an agent did not create can be set in a
 * font it cannot choose: a person picked Calibri in the editor, where it is a
 * perfectly good choice. The agent then knows two things it would otherwise
 * find out the hard way — that `set_theme` will not take this font back, and
 * that a preview of this deck is not drawn in it.
 */
export interface ThemeFontView {
  fontId: FontId | null
  label: string
  /** The CSS font stack the presentation stores, fallbacks included. */
  stack: string
  /** Whether Slaids can draw this font anywhere, so a preview really shows it. */
  guaranteed: boolean
}

/** Skriften én rolle tegnes i, og om den følger den felles skriften (`base`). */
export interface ThemeRoleFontView extends ThemeFontView {
  followsBase: boolean
}

/** Temaets skrifter (§ 15.6 B): den felles, og det hver rolle faktisk tegnes i. */
export interface ThemeFontsView {
  base: ThemeFontView
  titles: ThemeRoleFontView
  cardTitles: ThemeRoleFontView
  body: ThemeRoleFontView
}

/**
 * Temaets bakgrunnseffekter (§ 15.6 D): den lagrede formen – fellesverdien og
 * det hver gruppe har frikoblet – og det hver gruppe faktisk tegnes med.
 */
export interface ThemeEffectsView extends ThemeSurfaceEffects {
  effective: Record<ThemeSurfaceGroup, SurfaceEffect>
}

export interface ThemeView {
  fonts: ThemeFontsView
  /**
   * Utgått, beholdt for klienter fra før `fonts` (§ 15.6 B): skriften
   * slidetitlene tegnes i (`fonts.titles`). Fjernes i en senere versjon.
   */
  headingFont: ThemeFontView
  /** Utgått, beholdt for klienter fra før `fonts`: skriften brødteksten tegnes i (`fonts.body`). */
  bodyFont: ThemeFontView
  /** Luft: one multiplier on every distance in the deck. */
  spacing: number
  /** Skriftstørrelse: one multiplier on every type size in the deck. */
  fontScale: number
  /** Om kort, bilder, inndelingspiller og miniapp-rammer kaster skygge. */
  boxShadows: boolean
  /** Skyggen som kastes når `boxShadows` er på, i logiske px (§ 15.6 C). */
  boxShadow: BoxShadow
  /** Hvordan et kort med tittel tegner tittelen. */
  titledCardStyle: TitledCardStyle
  /** Hvordan slidetittelen på vanlige slides tegnes: ren tekst, tittelpille eller kantforankret tittelpille. */
  slideTitleStyle: SlideTitleStyle
  /**
   * Bakgrunnseffektene – opasitet (opacity 0–1), bakgrunnsuskarphet (blur i
   * px) og bakgrunnslysstyrke (brightness 0–3, 1 nøytral) – på kortene
   * (`card`) og korttitlene (`cardTitle`), for alle flater som ikke har valgt
   * noe selv (§ 14.3).
   */
  cardEffects: ThemeEffectsView
  /**
   * Om ordinære sider (forsiden og inndelinger med) viser fremdriftsindikatoren
   * nederst (§ 15.6 F). Den tar en stripe på PROGRESS_BAR_HEIGHT fra hovedsonen
   * når den er på; referanseslides og QR-siden har den aldri og telles ikke.
   */
  progressIndicator: boolean
  /**
   * Logoen i temaet, eller `null` uten logo. Den settes med `set_theme_logo`,
   * eller i editorens temaeditor; her leses den, så det er tydelig hvorfor
   * sonene har mindre plass.
   */
  logo: ThemeLogoView | null
}

/**
 * Logoen slik dekket tegner den. `height` er ønsket som er lagret;
 * `drawnHeight` er det som faktisk tegnes – aldri mer enn det alle sidene i
 * gruppen har plass til, og `null` når logoen ikke står i gruppen i det hele
 * tatt (slått av, eller ikke plass til minstemålet).
 */
export interface ThemeLogoView {
  assetId: string
  /** Bredde delt på høyde, fra filen. */
  aspect: number
  sections: {
    visibility: LogoSectionVisibility
    placement: LogoSectionPlacement
    height: number
    drawnHeight: number | null
  }
  slides: {
    visible: boolean
    position: LogoSlidePosition
    height: number
    /** Logoen i et øvre hjørne står på tittelens rad der det går (§ 15.6 E). */
    titleRow: boolean
    drawnHeight: number | null
    /**
     * Stripen logoen tar langs én kant av innholdsområdet på hver vanlig
     * slide, inkludert gapet til tittel og hovedsone. Rektanglene
     * `inspect_slide` gir, er allerede regnet uten den. Med `titleRow` står
     * logoen i stedet på tittelens rad på slides som har tittel, og stripen
     * gjelder bare de andre (`logoSharesTitleRow` i `inspect_slide`).
     */
    reservedEdge: LogoReservation['edge'] | null
    reservedSize: number | null
  }
}

function logoView(deck: LogoDeck): ThemeLogoView | null {
  const logo = deck.theme.logo
  if (!logo) return null
  const layout = deckLogoLayout(deck)
  const reservation = layout?.slides?.reservation ?? null
  return {
    assetId: logo.assetId,
    aspect: logo.aspect,
    sections: { ...logo.sections, drawnHeight: layout?.sections?.height ?? null },
    slides: {
      ...logo.slides,
      drawnHeight: layout?.slides?.height ?? null,
      reservedEdge: reservation?.edge ?? null,
      reservedSize: reservation ? reservation.size + geometryForTheme(deck.theme).gap : null,
    },
  }
}

function fontView(stack: string): ThemeFontView {
  const font = findFontByStack(stack)
  return {
    fontId: font?.id ?? null,
    label: font?.label ?? stack,
    stack,
    guaranteed: font !== undefined && isGuaranteedFont(font),
  }
}

function roleFontView(fonts: ThemeFonts, role: ThemeFontRole): ThemeRoleFontView {
  const own = fonts[role]
  return { ...fontView(own ?? fonts.base), followsBase: own === undefined }
}

function fontsView(fonts: ThemeFonts): ThemeFontsView {
  return {
    base: fontView(fonts.base),
    titles: roleFontView(fonts, 'titles'),
    cardTitles: roleFontView(fonts, 'cardTitles'),
    body: roleFontView(fonts, 'body'),
  }
}

function effectsView(effects: ThemeSurfaceEffects): ThemeEffectsView {
  const groups = Object.fromEntries(THEME_SURFACE_GROUPS.map((group) => [group, { ...effects[group] }])) as Record<
    ThemeSurfaceGroup,
    Partial<SurfaceEffect>
  >
  const effective = Object.fromEntries(
    THEME_SURFACE_GROUPS.map((group) => [group, themeGroupEffect(effects, group)]),
  ) as Record<ThemeSurfaceGroup, SurfaceEffect>
  return { shared: { ...effects.shared }, ...groups, effective }
}

/** Temaet til et dekk. Hele dekket, fordi logoens størrelse avhenger av slidene. */
export function themeView(deck: LogoDeck): ThemeView {
  const { theme } = deck
  return {
    fonts: fontsView(theme.fonts),
    headingFont: fontView(themeFont(theme, 'titles')),
    bodyFont: fontView(themeFont(theme, 'body')),
    spacing: theme.spacing,
    fontScale: theme.fontScale,
    boxShadows: theme.boxShadows,
    boxShadow: { ...theme.boxShadow },
    titledCardStyle: theme.titledCardStyle,
    slideTitleStyle: theme.slideTitleStyle,
    cardEffects: effectsView(theme.cardEffects),
    progressIndicator: showsProgressIndicator(theme),
    logo: logoView(deck),
  }
}

/* ------------------------------------------------------------------ *
 * set_theme
 * ------------------------------------------------------------------ */

/** En skygges tall slik beskrivelsene skriver dem: «blur 16, spread 0, …». */
function shadowText(shadow: BoxShadow): string {
  return `blur ${shadow.blur}, spread ${shadow.spread}, offsetX ${shadow.offsetX}, offsetY ${shadow.offsetY}, color ${shadow.color}, opacity ${shadow.opacity}`
}

/** Ett av skyggens tall, med grensene fra domenet. */
function shadowNumber(property: keyof typeof BOX_SHADOW_RANGES, text: string) {
  const range = BOX_SHADOW_RANGES[property]
  return z.number().min(range.min).max(range.max).optional().describe(`${text} ${range.min}–${range.max}.`)
}

/** Det et kall kan sende for skyggen: hver egenskap for seg, utelatte beholdes. */
const boxShadowInputSchema = z.strictObject({
  blur: shadowNumber('blur', 'Uskarphetsradius i px; 0 er en skarp skygge.'),
  spread: shadowNumber('spread', 'Spredning i px; negativ krymper skyggen innenfor boksen.'),
  offsetX: shadowNumber('offsetX', 'Vannrett forskyvning i px; positiv mot høyre.'),
  offsetY: shadowNumber('offsetY', 'Loddrett forskyvning i px; positiv nedover.'),
  color: z
    .string()
    .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
    .optional()
    .describe('Skyggens farge som #rrggbb.'),
  opacity: shadowNumber('opacity', 'Hovedskyggens dekkevne;'),
})

/** «tett 0.75, normal 1, …» — the chooser's own vocabulary, from its own list. */
function presetHint(presets: readonly ThemeScalePreset[]): string {
  return presets.map((preset) => `${preset.label.toLowerCase()} ${preset.value}`).join(', ')
}

/** En rolles egen skrift: en id setter den, `null` lar rollen følge den felles skriften. */
const roleFontSchema = agentFontIdSchema.nullable().optional()

/** Det samme om effektene der det står: i set_theme og set_zone_card. */
export const SURFACE_EFFECTS_HINT =
  'Bakgrunnseffektene på kortflatene – opasitet (opacity), bakgrunnsuskarphet (blur) og bakgrunnslysstyrke (brightness) på bakgrunnen til kortet (card) og til korttittelen (cardTitle), som stilles hver for seg: slidens bakgrunn (farge, gradient eller mesh-gradient) synes gjennom, kan gjøres uskarp og kan gjøres lysere. Lagene legges i fast rekkefølge: bakgrunnen, uskarpheten, lysstyrken og øverst kortets fyll med sin opasitet. Lysstyrken er multiplikativ (brightness 1.8 gjør det bak 80 % lysere, med klipping; en fargerik mesh-gradient kan da gløde gjennom), og den virker også uten uskarphet og når opacity er 0. Effektene gjelder bare disse bakgrunnsflatene. Tekst, bilder, skillelinjer og skygger er alltid skarpe og heldekkende, containere og bildetekster berøres ikke, og ingenting flytter seg eller endrer størrelse. Ved opacity 1 synes ingen av filtrene, men verdiene beholdes. Uskarpheten synes bare når bakgrunnen har variasjon (en gradient eller mesh-gradient). Tekstfargen velges mot det som synes gjennom; når verken svart eller hvit når kontrastkravet, blir teksten hvit med tynn svart kontur og skygge, og editoren viser et kontrastmerke.'

/**
 * Hvilke tall et kall kan sende for én egenskap (§ 15.6 D), avledet av
 * domenets trinn (`SURFACE_STEPS`) og lagringsgrenser (`SURFACE_RANGES`).
 * Skjemaet godtar hele lagringsintervallet, så en eldre verdi kan sendes
 * uendret; domenet avviser et nytt tall som ikke er et trinn.
 */
function surfaceStepHint(property: SurfaceProperty, unit = ''): string {
  const range = SURFACE_RANGES[property]
  return `Et nytt valg må være ett av trinnene ${surfaceStepList(property)}${unit}. Et annet tall mellom ${range.min} og ${range.max} godtas bare når det er verdien flaten allerede viser – en eldre verdi som beholdes, eller frikobling på den – og avvises ellers med INVALID_ARGUMENT.`
}

/** Grensene og trinnene for én egenskap, likt i temaet og på hvert kort. */
export const SURFACE_OPACITY_HINT = `Fyllets dekkevne, ${SURFACE_OPACITY_RANGE.min} (usynlig) til ${SURFACE_OPACITY_RANGE.max} (heldekkende). ${surfaceStepHint('opacity')}`
export const SURFACE_BLUR_HINT = `Bakgrunnsuskarphet i logiske piksler (sliden er ${SLIDE_WIDTH} × ${SLIDE_HEIGHT}). ${surfaceStepHint('blur', ' px')}`
export const SURFACE_BRIGHTNESS_HINT = `Bakgrunnslysstyrke som faktor, der 1 er nøytral og høyere gjør det bak flaten lysere: fargekanalene bak flaten ganges med den, aldri en innblanding av svart eller hvitt. ${surfaceStepHint('brightness')}`

/** Grensene og forklaringen for hver egenskap, de samme i temaet og på hvert kort. */
export const SURFACE_PROPERTY_HINTS: Readonly<Record<SurfaceProperty, string>> = {
  opacity: SURFACE_OPACITY_HINT,
  blur: SURFACE_BLUR_HINT,
  brightness: SURFACE_BRIGHTNESS_HINT,
}

/** Et tall for én egenskap, med domenets grenser. */
export function surfacePropertyNumber(property: SurfaceProperty) {
  return z.number().min(SURFACE_RANGES[property].min).max(SURFACE_RANGES[property].max)
}

/** Flatene, med samme navn i temaet og på hvert kort. */
export const CARD_SURFACE_HINT = 'Bakgrunnen til kort uten tittel og innholdsflaten i kort med tittel.'
export const CARD_TITLE_SURFACE_HINT = 'Bakgrunnen til tittelplaten i kort med tittel og i kort med tittel og bilde. Bildet er alltid heldekkende.'
export const TITLE_PILL_SURFACE_HINT =
  'Bakgrunnen til alle tittelpiller: pillene på forsiden og inndelingssidene (begge linjene) og slidetittelen når slideTitleStyle er pill. Bare i temaet.'
export const ACCENT_SURFACE_HINT =
  'Bakgrunnen til aksentformateringen i teksten (overskrifter tegnet som pille i aksentfargen eller egen farge). En pille i et gjennomsiktig kort ser kortets ferdige bakgrunn, så effektene ganges (brightness 1.5 i kortet og 1.5 i pillen gir 2.25, med klipping). Fargen endrer ikke effekten. Bare i temaet.'
export const SHARED_SURFACE_HINT =
  'Fellesverdien for hver egenskap. Alle grupper som ikke har frikoblet egenskapen, tegnes med den og følger den når den endres; frikoblede grupper og kort med egne valg står fast.'

/**
 * Bakgrunnseffektene for én flate som arver (§ 14.3, § 14.4): et tall setter
 * egen verdi, `null` går tilbake til det arvede, og en utelatt egenskap
 * beholder det flaten har. `inherited` sier hvor verdien arves fra.
 */
export function inheritingSurfaceEffectSchema(inherited: string) {
  const field = (property: SurfaceProperty) =>
    surfacePropertyNumber(property)
      .nullable()
      .optional()
      .describe(`${SURFACE_PROPERTY_HINTS[property]} null går tilbake til ${inherited}.`)
  return z.strictObject({ opacity: field('opacity'), blur: field('blur'), brightness: field('brightness') })
}

/**
 * Bakgrunnseffektene for én flate (§ 14.3), med domenets egne grenser. Hver
 * kan utelates; den beholder da verdien den har.
 */
export const themeSurfaceEffectSchema = z.strictObject({
  opacity: surfacePropertyNumber('opacity').optional().describe(SURFACE_OPACITY_HINT),
  blur: surfacePropertyNumber('blur').optional().describe(SURFACE_BLUR_HINT),
  brightness: surfacePropertyNumber('brightness').optional().describe(SURFACE_BRIGHTNESS_HINT),
})

export const setThemeOperation = defineOperation({
  name: 'set_theme',
  summary:
    'Sett presentasjonens tema: font for titler, font for brødtekst, luft, skriftstørrelse, skygger, utseendet på kort med tittel, utseendet på slidetittelen, kortenes bakgrunnseffekter (opasitet, bakgrunnsuskarphet og bakgrunnslysstyrke) og om fremdriftsindikatoren vises. Temaet er globalt – enkeltslides kan ikke avvike; bare kortenes bakgrunnseffekter kan overstyres per kort (surfaceEffects i set_zone_card). Farger og gradienter er ikke her: de settes per inndeling med set_section_colors, og arves av slidene fram til neste inndeling. Alt måles på nytt mot hele dekket, og en endring som ville skjult innhold avvises med CONTENT_DOES_NOT_FIT uten at noe lagres. Utelatte felter beholder verdien de har.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    fonts: z
      .strictObject({
        base: agentFontIdSchema
          .optional()
          .describe('Den felles skriften: alt som ikke har en egen skrift, tegnes i den og følger den når den endres.'),
        titles: roleFontSchema.describe(
          'Egen skrift for slidetitler, pillene på forsiden og inndelingene og overskrifter i teksten. null følger base.',
        ),
        cardTitles: roleFontSchema.describe('Egen skrift for titlene i kort med tittel. null følger base.'),
        body: roleFontSchema.describe('Egen skrift for brødteksten. null følger base.'),
      })
      .optional()
      .describe(
        `Skriftene: én felles skrift (base) og eventuelt en egen for titler, korttitler og brødtekst. Hver verdi er en font-id: ${FONT_ID_HINT} Bare garanterte fonter: dem Slaids henter selv, og dermed de eneste et rendret preview kan tegne og fit-målingen har en målt bredde for. Et dekk en person har laget, kan være satt i en lokal font som Calibri; den kan ikke velges herfra. Utelatte roller beholder det de har.`,
      ),
    spacing: z
      .number()
      .min(SPACING_RANGE.min)
      .max(SPACING_RANGE.max)
      .optional()
      .describe(
        `Luft: én multiplikator på alle avstander – gapet mellom soner, polstringen i kort, avstanden mellom subfelt og mellom tekstblokker. Editorens trinn: ${presetHint(SPACING_PRESETS)}. Alt mellom ${SPACING_RANGE.min} og ${SPACING_RANGE.max} er lov.`,
      ),
    fontScale: z
      .number()
      .min(FONT_SCALE_RANGE.min)
      .max(FONT_SCALE_RANGE.max)
      .optional()
      .describe(
        `Skriftstørrelse: én multiplikator på all typografi, inkludert tittelsonen og kortheaderen. Editorens trinn: ${presetHint(FONT_SCALE_PRESETS)}. Alt mellom ${FONT_SCALE_RANGE.min} og ${FONT_SCALE_RANGE.max} er lov.`,
      ),
    headingFont: agentFontIdSchema
      .optional()
      .describe(
        'Utgått: bruk fonts. Beholdt for eldre klienter. Setter skriften for slidetitler og korttitler slik overskriftsskriften alltid har gjort (den felles skriften, uten egne valg for titles og cardTitles); brødteksten beholder skriften den har. Kan ikke sendes sammen med fonts.',
      ),
    bodyFont: agentFontIdSchema
      .optional()
      .describe('Utgått: bruk fonts.body. Beholdt for eldre klienter. Kan ikke sendes sammen med fonts.'),
    boxShadows: z
      .boolean()
      .optional()
      .describe(
        'Om kort, bilder, inndelingspiller og miniapp-rammer kaster skygge. false skjuler skyggene og beholder boxShadow, så true gir dem tilbake som de var. Endrer ingen geometri.',
      ),
    boxShadow: boxShadowInputSchema
      .optional()
      .describe(
        `Skyggen boksene kaster når boxShadows er true, i logiske px på sliden (1600 × 900), så den skaleres med sliden. blur er uskarpheten, spread spredningen (negativ krymper skyggen), offsetX/offsetY forskyvningen (positiv mot høyre/nedover, negativ motsatt vei), color fargen som #rrggbb og opacity dekkevnen 0–1. Under hovedskyggen tegnes en kort kontaktskygge avledet av den samme skyggen; den forsvinner når blur er 0. Standard (dagens skygge) er ${shadowText(DEFAULT_BOX_SHADOW)}. Utelatte egenskaper beholder det de har. Bare maling: endrer ingen geometri og avvises aldri for plass.`,
      ),
    titledCardStyle: z
      .enum(TITLED_CARD_STYLES)
      .optional()
      .describe(
        'Hvordan kort med tittel tegnes: joined = tittel og innhold i ett kort med tittelfeltet over hele bredden; tab = innholdet er et eget kort og tittelen en farget fane bak det, like bred som tittelteksten, minst én hjørneradius fra hver kortkant og dermed høyst kortbredden minus to hjørneradier; floating = tittelen er et eget kort, like bredt som teksten og høyst like bredt som innholdet, ett gap over innholdskortet. tab gir tittelen litt mindre bredde, floating gir innholdet ett gap mindre høyde, så en endring som ville skjult tekst avvises med CONTENT_DOES_NOT_FIT.',
      ),
    slideTitleStyle: z
      .enum(SLIDE_TITLE_STYLES)
      .optional()
      .describe(
        'Hvordan slidetittelen på vanlige slides tegnes: text = ren tekst rett på bakgrunnen (standard); pill = teksten i en tittelpille i aksentfargen til inndelingen som styrer sliden, formet som pillene på inndelingssidene, like bred som teksten og plassert etter tittelens justering. Tekstfargen følger kontrasten mot aksenten. edge-pill = samme pille, men kantforankret: en venstre- eller høyrejustert tittel får fyllet helt ut til slidekanten på den siden, med bare den innvendige enden avrundet, og teksten står der ren tekst ville stått; en midtstilt tittel tegnes som pill. Stilen er global, justeringen per slide (titleAlign). pill og edge-pill gjør tittelsonen høyere og gir tittelteksten litt mindre bredde, så hovedsonen får mindre høyde; en endring som ville skjult tekst avvises med CONTENT_DOES_NOT_FIT. En edge-pill kan ikke dele rad med en logo på samme side (se set_theme_logo slides.titleRow).',
      ),
    cardEffects: z
      .strictObject({
        shared: themeSurfaceEffectSchema.optional().describe(SHARED_SURFACE_HINT),
        card: inheritingSurfaceEffectSchema('fellesverdien').optional().describe(CARD_SURFACE_HINT),
        cardTitle: inheritingSurfaceEffectSchema('fellesverdien').optional().describe(CARD_TITLE_SURFACE_HINT),
        titlePill: inheritingSurfaceEffectSchema('fellesverdien').optional().describe(TITLE_PILL_SURFACE_HINT),
        accent: inheritingSurfaceEffectSchema('fellesverdien').optional().describe(ACCENT_SURFACE_HINT),
      })
      .optional()
      .describe(
        `${SURFACE_EFFECTS_HINT} Temaet har én fellesverdi per egenskap (shared) og fire grupper: kortbakgrunn (card), korttittelbakgrunn (cardTitle), tittelpiller (titlePill) og aksentformatering (accent). En gruppe følger fellesverdien for hver egenskap den ikke har frikoblet: et tall i en gruppe frikobler egenskapen, null kobler den til fellesverdien igjen. Temaets valg for kort gjelder alle kort som ikke har valgt noe selv; enkeltkort kan overstyre hver egenskap med surfaceEffects i set_zone_card. Utelatte grupper og egenskaper beholder det de har. Standard er opacity 1, blur 0 og brightness 1 som fellesverdi og alle grupper koblet: heldekkende flater uten effekt.`,
      ),
    progressIndicator: z
      .boolean()
      .optional()
      .describe(
        `Om fremdriftsindikatoren vises: en stripe på ${PROGRESS_BAR_HEIGHT} px helt nederst på hver ordinær side etter forsiden, inndelinger med, i aksentfargen til inndelingen som styrer siden. Den fylles fra 1/N på første slide etter forsiden til helt full på siste. Forsiden, referanseslides og QR-siden har den aldri og telles ikke. Standard er på. Slått på tar den ${PROGRESS_BAR_HEIGHT} px av hovedsonens høyde på hver slide, så en endring som ville gjort en sone for liten avvises med ZONE_TOO_SMALL, og en som ville skjult tekst med CONTENT_DOES_NOT_FIT. Slått av gir hver slide like mye mer plass.`,
      ),
  }),
  run(context, input): Promise<AgentResult<{ presentationId: string; theme: ThemeView }>> {
    return mutatePresentation(context, input, (presentation) => {
      // One command for all four fields, which is what makes the change atomic
      // in the only sense that matters here: a bigger type size that hides text
      // is refused *together with* the font that came with it, so a deck never
      // ends up half-way into a theme nobody asked for.
      const patch = patchFrom(input, presentation.theme)
      if (!patch.ok) return patch
      const themed = setTheme(presentation, patch.value, structuralOptions(context))
      if (!themed.ok) return themed
      return ok({
        presentation: themed.value,
        value: { presentationId: presentation.id, theme: themeView(themed.value) },
      })
    })
  },
})

/** The domain's own field names, for the fields the caller actually sent. */
function patchFrom(
  input: {
    fonts?: FontsInput
    headingFont?: FontId
    bodyFont?: FontId
    spacing?: number
    fontScale?: number
    boxShadows?: boolean
    boxShadow?: BoxShadowPatch
    titledCardStyle?: TitledCardStyle
    slideTitleStyle?: SlideTitleStyle
    cardEffects?: ThemeEffectsInput
    progressIndicator?: boolean
  },
  current: PresentationTheme,
): Result<Partial<PresentationTheme>> {
  const fonts = sentFonts(current.fonts, input)
  if (!fonts.ok) return fonts
  const boxShadow = input.boxShadow === undefined ? undefined : applyBoxShadowPatch(current.boxShadow, input.boxShadow)
  if (boxShadow && !boxShadow.ok) return boxShadow
  return ok({
    ...(input.cardEffects === undefined ? {} : { cardEffects: mergedCardEffects(current.cardEffects, input.cardEffects) }),
    ...(fonts.value === undefined ? {} : { fonts: fonts.value }),
    ...(boxShadow === undefined ? {} : { boxShadow: boxShadow.value }),
    ...(input.spacing === undefined ? {} : { spacing: input.spacing }),
    ...(input.fontScale === undefined ? {} : { fontScale: input.fontScale }),
    ...(input.boxShadows === undefined ? {} : { boxShadows: input.boxShadows }),
    ...(input.titledCardStyle === undefined ? {} : { titledCardStyle: input.titledCardStyle }),
    ...(input.slideTitleStyle === undefined ? {} : { slideTitleStyle: input.slideTitleStyle }),
    ...(input.progressIndicator === undefined ? {} : { progressIndicator: input.progressIndicator }),
  })
}

/**
 * Skriftene et kall ber om, eller `undefined` når det ikke ber om noen.
 * `fonts` er kontrakten; `headingFont` og `bodyFont` er de utgåtte navnene fra
 * før rollene fantes, med sin gamle betydning: overskriftsskriften gjaldt
 * slidetitler og korttitler, brødskriften brødteksten. Begge deler i samme kall
 * ville gitt to svar på det samme, så det avvises.
 */
function sentFonts(
  current: ThemeFonts,
  input: { fonts?: FontsInput; headingFont?: FontId; bodyFont?: FontId },
): Result<ThemeFonts | undefined> {
  const legacy = input.headingFont !== undefined || input.bodyFont !== undefined
  if (input.fonts !== undefined && legacy) {
    return err('INVALID_ARGUMENT', 'Send enten fonts eller de utgåtte headingFont/bodyFont, ikke begge.')
  }
  if (input.fonts !== undefined) return ok(mergedFonts(current, input.fonts))
  if (!legacy) return ok(undefined)
  let fonts = current
  if (input.headingFont !== undefined) {
    const { titles: _titles, cardTitles: _cardTitles, ...rest } = fonts
    fonts = withChosenFont(rest, 'titles', fontStackFor(input.headingFont), ['cardTitles'])
  }
  if (input.bodyFont !== undefined) fonts = { ...fonts, body: fontStackFor(input.bodyFont) }
  return ok(fonts)
}

/** Det et kall kan sende for skriftene: en id setter, `null` følger den felles. */
type FontsInput = { base?: FontId } & Partial<Record<ThemeFontRole, FontId | null>>

/** Temaets skrifter med det som ble sendt lagt over; det som ble utelatt, beholdes. */
function mergedFonts(current: ThemeFonts, sent: FontsInput): ThemeFonts {
  const merged: ThemeFonts = { ...current }
  if (sent.base !== undefined) merged.base = fontStackFor(sent.base)
  for (const role of THEME_FONT_ROLES) {
    const value = sent[role]
    if (value === null) delete merged[role]
    else if (value !== undefined) merged[role] = fontStackFor(value)
  }
  return merged
}

/** Det et kall kan sende for temaets effekter. */
type ThemeEffectsInput = { shared?: Partial<SurfaceEffect> } & Partial<Record<ThemeSurfaceGroup, SurfaceEffectPatch>>

/**
 * Temaets effekter med det som ble sendt lagt over; det som ble utelatt,
 * beholdes. Et tall i en gruppe frikobler egenskapen, `null` kobler den til
 * fellesverdien igjen.
 */
function mergedCardEffects(current: ThemeSurfaceEffects, sent: ThemeEffectsInput): ThemeSurfaceEffects {
  let merged = current
  for (const property of SURFACE_PROPERTIES) {
    const value = sent.shared?.[property]
    if (value !== undefined) merged = withSharedSurfaceValue(merged, property, value)
  }
  for (const group of THEME_SURFACE_GROUPS) {
    for (const property of SURFACE_PROPERTIES) {
      const value = sent[group]?.[property]
      if (value !== undefined) merged = withThemeSurfaceValue(merged, group, property, value)
    }
  }
  return merged
}

/* ------------------------------------------------------------------ *
 * set_theme_logo
 * ------------------------------------------------------------------ */

const logoHeightSchema = z.number().min(LOGO_MIN_HEIGHT).max(SLIDE_HEIGHT)

/**
 * Logoen i temaet, med de samme tre kommandoene temaeditoren bruker. Ingen
 * egne grenser og ingen egen geometri: en høyde er et ønske, og det som tegnes
 * er aldri mer enn alle sidene i gruppen har plass til (`drawnHeight` i svaret).
 * Agenten måles strengt, som for alle andre temavalg: en logo som ville skjult
 * innhold, avvises med `CONTENT_DOES_NOT_FIT`.
 */
export const setThemeLogoOperation = defineOperation({
  name: 'set_theme_logo',
  summary:
    'Sett, flytt eller fjern logoen i temaet. Logoen gjelder hele presentasjonen: én innstilling for inndelingene (ingen, bare forsiden eller alle; over eller under overskriften) og én for vanlige slides (av/på, en av åtte plasseringer). Filen lastes opp først med upload_asset eller create_svg_asset, og assetId gis her; assetId null fjerner logoen. Høyden er et ønske i logiske piksler (sliden er 1600 × 900): logoen tegnes aldri større enn alle slidene i gruppen har plass til, og svaret sier hvor stor den faktisk tegnes (drawnHeight). Formen kommer fra filen og endres aldri. På vanlige slides tar logoen en stripe langs én kant, så hovedsonen blir mindre; en endring som ville skjult innhold avvises med CONTENT_DOES_NOT_FIT. Utelatte felter beholder verdien de har.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    assetId: assetIdSchema
      .nullable()
      .optional()
      .describe(
        'Filen som skal være logo, eller null for å fjerne logoen. Utelatt: logoen som står, beholdes, og bare plasseringen endres.',
      ),
    sections: z
      .strictObject({
        visibility: z
          .enum(LOGO_SECTION_VISIBILITIES)
          .optional()
          .describe('none = ingen inndeling, front = bare forsiden, all = alle inndelinger.'),
        placement: z
          .enum(LOGO_SECTION_PLACEMENTS)
          .optional()
          .describe(
            'above = midt mellom slidens øvre kant og overskriften, below = midt mellom underoverskriften (eller overskriften) og nedre kant. Alltid midtstilt vannrett.',
          ),
        height: logoHeightSchema.optional().describe('Ønsket høyde på inndelingene.'),
      })
      .optional()
      .describe('Logoen på inndelingene.'),
    slides: z
      .strictObject({
        visible: z.boolean().optional().describe('Om logoen står på vanlige slides.'),
        position: z
          .enum(LOGO_SLIDE_POSITIONS)
          .optional()
          .describe(
            'Hvor på vanlige slides. Øverst: tittel og hovedsone flyttes ned. Venstre/høyre: bare hovedsonen blir smalere. Nederst: en stripe over fremdriftsindikatoren.',
          ),
        height: logoHeightSchema.optional().describe('Ønsket høyde på vanlige slides.'),
        titleRow: z
          .boolean()
          .optional()
          .describe(
            'Bare for top-left og top-right: true = logoen står på samme rad som slidetittelen i stedet for i en egen stripe over den. Tittelsonen blir da smalere på logoens side, med ett gap mellom, og en midtstilt tittel sentreres i plassen som er igjen. Raden blir høyere bare hvis logoen er høyere enn tittelen, og logoen tar høyst halve raden. Slides uten tittel, og slides der en edge-pill-tittel er justert mot logoens side, beholder egen stripe; inspect_slide sier per slide om logoen deler rad (logoSharesTitleRow). false (standard) = egen stripe.',
          ),
      })
      .optional()
      .describe('Logoen på vanlige slides.'),
  }),
  run(context, input): Promise<AgentResult<{ presentationId: string; theme: ThemeView }>> {
    return mutatePresentation(context, input, (presentation) => {
      const changed = withLogo(presentation, input, structuralOptions(context))
      if (!changed.ok) return changed
      return ok({
        presentation: changed.value,
        value: { presentationId: presentation.id, theme: themeView(changed.value) },
      })
    })
  },
})

/** Kommandoen som svarer til det som ble bedt om – én, så endringen er ett steg. */
function withLogo(
  presentation: Presentation,
  input: { assetId?: string | null; sections?: ThemeLogoPatch['sections']; slides?: ThemeLogoPatch['slides'] },
  options: ReturnType<typeof structuralOptions>,
): Result<Presentation> {
  const patch: ThemeLogoPatch = {
    ...(input.sections ? { sections: input.sections } : {}),
    ...(input.slides ? { slides: input.slides } : {}),
  }
  if (input.assetId === null) return removeThemeLogo(presentation)
  if (input.assetId !== undefined) return setThemeLogo(presentation, input.assetId, options, patch)
  return updateThemeLogo(presentation, patch, options)
}

export const themeOperations = [setThemeOperation, setThemeLogoOperation]
