/**
 * Theme-derived design tokens.
 *
 * `constants.ts` holds the base values; a theme scales them. Two dials are
 * exposed to the author:
 *
 *  - **Luft** (`spacing`) — one multiplier on every distance between things:
 *    the global gap, the slide inset, card padding, the space between
 *    subfields and the space between blocks of text. Scaling them together is
 *    what keeps the single-gap invariant true at any setting: the gap stays one
 *    distance, it is just a different one.
 *  - **Skriftstørrelse** (`fontScale`) — one multiplier on every type size,
 *    including the boxes whose height is dictated by type (the title zone and a
 *    card's header), so bigger text never lands in a box built for smaller text.
 *
 * Everything that measures, renders or validates layout reads its numbers from
 * here, so the estimator, the DOM and the geometry engine cannot drift apart.
 */

import {
  BODY_FONT_SIZE,
  BLOCK_SPACING,
  CAPTION_FONT_SIZE,
  CAPTION_SIDE_GAP,
  CARD_HEADER_FONT_SIZE,
  CARD_HEADER_HEIGHT,
  CARD_PADDING,
  CARD_RADIUS,
  DEFAULT_SLIDE_TITLE_STYLE,
  DEFAULT_TITLED_CARD_STYLE,
  SECTION_PILL_PADDING_X_EM,
  SECTION_SUBTITLE_FONT_SIZE,
  G,
  HEADING_FONT_SIZE,
  HEADING_SPACING,
  LIST_INDENT,
  PARAGRAPH_SPACING,
  PROGRESS_BAR_HEIGHT,
  QUOTE_INDENT_EM,
  REFERENCE_ENTRY_GAP,
  SUBFIELD_GAP,
  TITLE_FONT_SIZE,
  TITLE_LINE_HEIGHT,
  titlePillZoneHeightFor,
  titleZoneHeightFor,
  type SlideTitleStyle,
  type TitledCardStyle,
} from './constants'
import {
  boxShadowCss,
  boxShadowExtents,
  boxShadowReach,
  factorScaledShadow,
  themeBoxShadow,
  type ShadowExtents,
} from './boxShadow'
import type { PresentationTheme } from './types'

export interface ThemeMetrics {
  /** The single global gap, and the slide inset that equals it by definition. */
  gap: number
  cardPadding: number
  subfieldGap: number
  /** Space below a list or quote. */
  blockSpacing: number
  /** Space below an ordinary paragraph — more than `blockSpacing` gives a list or a quote. */
  paragraphSpacing: number
  /** Space below one reference-slide entry — more than `blockSpacing` gives, for visual separation between entries. */
  referenceEntryGap: number
  /** Space below a heading — the distance from a heading to the text it heads. */
  headingSpacing: number
  listIndent: number
  /** Et sitats innrykk til venstre, der sitattegnet henger – se `QUOTE_INDENT_EM`. */
  quoteIndent: number
  bodyFontSize: number
  headingFontSize: number
  titleFontSize: number
  /** A section's subheading: a step below its heading, scaled with the rest. */
  sectionSubtitleFontSize: number
  cardHeaderFontSize: number
  cardHeaderHeight: number
  /**
   * Hvordan et kort med tittel tegner den (`TITLED_CARD_STYLES`), og de to
   * tallene valget flytter: hvor langt under kortets overkant innholdet
   * begynner – headeren, pluss et gap når headeren svever – og hvor mye av
   * kortets bredde headeren aldri kan ta (to hjørneradier for en fane: én på
   * hver side, så fanen aldri står inn over innholdets avrundede hjørner).
   *
   * Bevisst *ikke* en del av hvor lite et kort kan være (`contentSize.ts`):
   * det er det samme uansett hvordan tittelen tegnes, så et bytte kan aldri
   * etterlate en sone under minstemålet. Innhold et bytte gir for lite plass,
   * tegnes mindre, akkurat som i en sone en person har dratt liten.
   */
  titledCardStyle: TitledCardStyle
  cardBodyOffset: number
  cardTitleInset: number
  /** Hvordan slidetittelen tegnes (`SLIDE_TITLE_STYLES`). */
  slideTitleStyle: SlideTitleStyle
  /**
   * Tittelsonens høyde: én linjeboks for ren tekst, hele pillen for en
   * tittelpille (`titlePillZoneHeightFor`).
   */
  titleZoneHeight: number
  /**
   * Det en tittelpille tar av tittelsonen, eller `null` for ren tekst. Det
   * geometrimotoren trenger for å si hvor mye plass teksten i pillen har
   * (`titleLineRect` i `computeSlideGeometry`), og det samme tallet
   * rendreren polstrer pillen med.
   */
  titlePill: TitlePillMetrics | null
  /** The caption over a picture: its type, and the air beside it. */
  captionFontSize: number
  captionSideGap: number
}

/** Polstringen til sidene i en tittelpille og linjen teksten står på, i px. */
export interface TitlePillMetrics {
  paddingX: number
  lineHeight: number
  /**
   * Kantforankret (`edge-pill`): en venstre- eller høyrejustert pille går ut
   * til slidens kant og har polstring bare på innsiden (`titleLineRectIn`).
   */
  edge: boolean
}

/**
 * The two dials, and where they may stand.
 *
 * Both ladders have been shifted up, twice: what was «Luftig» is now the
 * tightest a deck can be put in, and the top rung is looser again than the old
 * one. The base numbers in `constants.ts` did not move — what moved is the
 * multiplier, which is the honest place to move it: a stored `spacing` still
 * means exactly what it meant, it is simply no longer offered below the new
 * floor.
 */
export const SPACING_RANGE = { min: 1.6, max: 3.2 } as const
export const FONT_SCALE_RANGE = { min: 1.3, max: 2 } as const

/** What a new deck opens in: the «Normal» rung on each ladder. */
export const DEFAULT_SPACING = 2
export const DEFAULT_FONT_SCALE = 1.45

/**
 * The multiplier that means «the base tokens, unscaled».
 *
 * It is what a deck stored before the theme had these dials was drawn at, so a
 * migration that fills them in fills in *this* — never `DEFAULT_SPACING`, which
 * is what a new deck opens in. Reproducing a stored deck and styling a new one
 * are two different jobs, and they only looked like one while the default
 * happened to be neutral.
 *
 * The ladders have since moved past it, so a deck stored before the scales
 * existed can no longer be drawn exactly as it was: `repairPresentation` clamps
 * it up to the tightest setting the theme still offers. That is a deliberate
 * consequence of shifting the floor, not an accident — and it is why the value
 * is still named: what a migration fills in is a historical fact about the
 * document, and what the clamp then does to it is a separate decision.
 */
export const NEUTRAL_SCALE = 1

/** A named setting on one of the two scales. */
export interface ThemeScalePreset {
  label: string
  value: number
}

/**
 * The settings the theme chooser offers, and the values they stand for.
 *
 * The scales themselves are continuous — `SPACING_RANGE` and `FONT_SCALE_RANGE`
 * are the real limits, and the fit guard decides what is usable inside them.
 * A person picking a theme wants four buttons rather than a slider, so these
 * are the four, named. They live here beside the ranges rather than in the
 * modal because they are not only a button layout: they are the vocabulary the
 * agent contract quotes when it tells a caller what «normal» means, and one
 * list is what keeps the two saying the same thing.
 */
export const SPACING_PRESETS: readonly ThemeScalePreset[] = [
  { label: 'Tett', value: SPACING_RANGE.min },
  { label: 'Normal', value: DEFAULT_SPACING },
  { label: 'Luftig', value: 2.4 },
  { label: 'Ekstra luftig', value: 2.8 },
]

export const FONT_SCALE_PRESETS: readonly ThemeScalePreset[] = [
  { label: 'Liten', value: FONT_SCALE_RANGE.min },
  { label: 'Normal', value: DEFAULT_FONT_SCALE },
  { label: 'Stor', value: 1.6 },
  { label: 'Ekstra stor', value: 1.75 },
]

function clamp(value: number, range: { min: number; max: number }, fallback: number): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(range.max, Math.max(range.min, value))
}

/** Distances stay whole numbers: a fractional gap would drift under rounding. */
function scaled(base: number, factor: number): number {
  return Math.round(base * factor)
}

export function themeMetrics(theme?: Partial<PresentationTheme>): ThemeMetrics {
  const spacing = clamp(theme?.spacing ?? DEFAULT_SPACING, SPACING_RANGE, DEFAULT_SPACING)
  const font = clamp(theme?.fontScale ?? DEFAULT_FONT_SCALE, FONT_SCALE_RANGE, DEFAULT_FONT_SCALE)
  const gap = Math.max(4, scaled(G, spacing))
  const bodyFontSize = scaled(BODY_FONT_SIZE, font)
  const cardHeaderHeight = scaled(CARD_HEADER_HEIGHT, font)
  const titledCardStyle = theme?.titledCardStyle ?? DEFAULT_TITLED_CARD_STYLE
  const slideTitleStyle = theme?.slideTitleStyle ?? DEFAULT_SLIDE_TITLE_STYLE
  const titleFontSize = scaled(TITLE_FONT_SIZE, font)
  const pill = slideTitleStyle !== 'text'
  return {
    gap,
    cardPadding: Math.max(4, scaled(CARD_PADDING, spacing)),
    subfieldGap: Math.max(4, scaled(SUBFIELD_GAP, spacing)),
    blockSpacing: Math.max(2, scaled(BLOCK_SPACING, spacing)),
    paragraphSpacing: Math.max(2, scaled(PARAGRAPH_SPACING, spacing)),
    referenceEntryGap: Math.max(4, scaled(REFERENCE_ENTRY_GAP, spacing)),
    headingSpacing: Math.max(2, scaled(HEADING_SPACING, spacing)),
    listIndent: Math.max(8, scaled(LIST_INDENT, spacing)),
    quoteIndent: scaled(bodyFontSize, QUOTE_INDENT_EM),
    bodyFontSize,
    headingFontSize: scaled(HEADING_FONT_SIZE, font),
    titleFontSize,
    sectionSubtitleFontSize: scaled(SECTION_SUBTITLE_FONT_SIZE, font),
    cardHeaderFontSize: scaled(CARD_HEADER_FONT_SIZE, font),
    cardHeaderHeight,
    titledCardStyle,
    cardBodyOffset: cardHeaderHeight + (titledCardStyle === 'floating' ? gap : 0),
    cardTitleInset: titledCardStyle === 'tab' ? 2 * CARD_RADIUS : 0,
    slideTitleStyle,
    // The line the title is set on, and nothing more — see `TITLE_LINE_HEIGHT`.
    // En tittelpille er linjen pluss pillens polstring over og under.
    titleZoneHeight: pill ? titlePillZoneHeightFor(titleFontSize) : titleZoneHeightFor(titleFontSize),
    titlePill: pill
      ? {
          paddingX: titleFontSize * SECTION_PILL_PADDING_X_EM,
          lineHeight: titleFontSize * TITLE_LINE_HEIGHT,
          edge: slideTitleStyle === 'edge-pill',
        }
      : null,
    captionFontSize: scaled(CAPTION_FONT_SIZE, font),
    captionSideGap: Math.max(4, scaled(CAPTION_SIDE_GAP, spacing)),
  }
}

/**
 * Skyggen et kort, et bilde, en inndelingspille eller en miniapp-ramme kaster –
 * eller ingen, når temaet har skrudd av skygger. Leses av alle renderere og av
 * miniappenes stilkontrakt, så å skru dem av skrur av alle.
 */
export function cardShadow(theme?: Partial<PresentationTheme>): string {
  return theme?.boxShadows === false ? 'none' : boxShadowCss(themeBoxShadow(theme))
}

/**
 * Skyggen innholdet i en sone kaster: `cardShadow`, med fargenes dekkevne
 * ganget med faktoren nøkkelbildet gir den (`--slaids-shadow-opacity`,
 * § 24.2 H). En flate over et filterlag kan ikke tones med opasitet uten å
 * miste uskarpheten, så nøkkelbildet toner skyggen dens gjennom fargene. Uten
 * nøkkelbilder er faktoren 1 og skyggen den samme som `cardShadow`.
 */
export function zoneShadow(theme?: Partial<PresentationTheme>): string {
  return factorScaledShadow(cardShadow(theme))
}

/**
 * Hvor langt utenfor en flate skyggen fra `cardShadow` kan tegne, i logiske
 * px – 0 når temaet har skrudd av skygger. Skyggen er en del av kortet og
 * forminskes med det i en forminsket sone, så dette er alltid nok.
 */
export function cardShadowReach(theme?: Partial<PresentationTheme>): number {
  return theme?.boxShadows === false ? 0 : boxShadowReach(themeBoxShadow(theme))
}

export const NO_SHADOW: ShadowExtents = Object.freeze({ left: 0, right: 0, top: 0, bottom: 0 })

/** Som `cardShadowReach`, per side av flaten. */
export function cardShadowExtents(theme?: Partial<PresentationTheme>): ShadowExtents {
  return theme?.boxShadows === false ? NO_SHADOW : boxShadowExtents(themeBoxShadow(theme))
}

/** Den minste margen en forminsket sone klipper med: den faste margen fra før skyggen kunne justeres. */
const MIN_SCALED_ZONE_CLIP_MARGIN = 24

/**
 * Margen en forminsket sone klipper innholdet sitt med (`.zone-fit__clip--scaled`),
 * i logiske px: så langt temaets skygge når, og aldri mindre enn før.
 * Innholdet klippes av kortet selv, så margen viser bare skyggen.
 */
export function scaledZoneClipMargin(theme?: Partial<PresentationTheme>): number {
  return Math.max(MIN_SCALED_ZONE_CLIP_MARGIN, cardShadowReach(theme))
}

/**
 * Om temaet viser fremdriftsindikatoren (§ 15.6 F). Et tema uten feltet –
 * et dokument fra før valget fantes – viser den, slik det alltid gjorde.
 */
export function showsProgressIndicator(theme?: Pick<Partial<PresentationTheme>, 'progressIndicator'>): boolean {
  return theme?.progressIndicator !== false
}

/**
 * Stripen fremdriftsindikatoren reserverer nederst på en ordinær side i dette
 * temaet: `PROGRESS_BAR_HEIGHT`, eller ingenting når indikatoren er av.
 * Avledede sider reserverer aldri noe (`DERIVED_PAGE_GEOMETRY`).
 */
export function progressReservation(theme?: Pick<Partial<PresentationTheme>, 'progressIndicator'>): number {
  return showsProgressIndicator(theme) ? PROGRESS_BAR_HEIGHT : 0
}

/**
 * Det en avledet side (referanseslide, QR-side) legger over temaets geometri:
 * den har aldri indikator, så den reserverer ingen stripe for den.
 */
export const DERIVED_PAGE_GEOMETRY = { progressHeight: 0 } as const

/**
 * Geometry options for a section slide.
 *
 * A section has no zone tree, so what a theme moves there is the gap between
 * the two pills and the type each of them is set in — which is also everything
 * `computeSectionGeometry` needs to say how much room a line has.
 */
export function sectionGeometryForTheme(theme?: Partial<PresentationTheme>): {
  gap: number
  inset: number
  titleFontSize: number
  subtitleFontSize: number
  progressHeight: number
} {
  const metrics = themeMetrics(theme)
  return {
    gap: metrics.gap,
    inset: metrics.gap,
    progressHeight: progressReservation(theme),
    titleFontSize: metrics.titleFontSize,
    subtitleFontSize: metrics.sectionSubtitleFontSize,
  }
}

/**
 * Geometry options for a theme.
 *
 * The gap and the title zone are the two parts of the geometry a theme *moves*;
 * everything else about the design space is fixed. The tokens themselves ride
 * along because how small a zone may be depends on what is in it and on the
 * type the deck is set in — a card's header really is taller at a bigger font
 * scale, so the smallest card really is bigger. See `domain/contentSize.ts`.
 */
export function geometryForTheme(theme?: Partial<PresentationTheme>): {
  gap: number
  inset: number
  titleHeight: number
  titlePill: TitlePillMetrics | null
  progressHeight: number
  metrics: ThemeMetrics
} {
  const metrics = themeMetrics(theme)
  return {
    gap: metrics.gap,
    inset: metrics.gap,
    progressHeight: progressReservation(theme),
    titleHeight: metrics.titleZoneHeight,
    titlePill: metrics.titlePill,
    metrics,
  }
}
