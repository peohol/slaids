/**
 * Logoen: hvor stor den kan være, hvor den står, og hva den reserverer (§ 15.2).
 *
 * Alt her er ren, deterministisk geometri i det logiske 1600 × 900-rommet, og
 * det er det eneste stedet logoens plass regnes ut. Stage, miniatyrbilder,
 * presentasjonsmodus, delte presentasjoner, headless rendering, kommandoenes
 * fit-kontroll og agentens geometri leser alle det samme svaret – en logo kan
 * derfor ikke stå ett sted i editoren og et annet i presentasjonen.
 *
 * To grupper, hver med én størrelse og én plassering for alle sidene i den:
 *
 *  - **Inndelinger**: forsiden alene eller alle inndelinger, over eller under
 *    overskriften, alltid vannrett midtstilt. Logoen flytter aldri linjene.
 *  - **Vanlige slides**: én av åtte plasser. Logoen reserverer en stripe langs
 *    én kant av innholdsområdet (`LogoReservation`), og tittelsonen og
 *    hovedsonen deler det som er igjen – med det samme ene gapet mellom seg
 *    og logoen som mellom alt annet.
 *
 * Den lagrede høyden er et ønske. Det som tegnes er det minste av ønsket og
 * den største høyden **hver** side i gruppen har plass til – for en vanlig
 * slide er det den som lar hovedsonens tre fortsatt holde sitt harde
 * minstemål. En senere endring i innholdet (en underoverskrift, en ny deling)
 * gjør derfor logoen mindre i stedet for å legge den over noe, uten at
 * dokumentet skrives om. Er det ikke plass til `LOGO_MIN_HEIGHT` en gang,
 * tegnes logoen ikke i den gruppen.
 */

import {
  DEFAULT_TEXT_ALIGN,
  LOGO_MIN_HEIGHT,
  LOGO_SECTION_PLACEMENTS,
  LOGO_SLIDE_POSITIONS,
  LOGO_TITLE_ROW_MAX_SHARE,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  type LogoSectionPlacement,
  type LogoSlidePosition,
} from './constants'
import {
  canShareTitleRow,
  computeMainRect,
  computeSectionGeometry,
  computeTitleRow,
  minimumSizeFor,
  resolveOptions,
  titlePlacementOf,
  type GeometryOptions,
  type LogoReservation,
  type SectionGeometry,
  type TitlePlacement,
} from './geometry'
import { geometryForTheme, progressReservation, sectionGeometryForTheme } from './metrics'
import { isDocEmpty } from './richdoc'
import type { PresentationTheme, Rect, SectionSlide, Slide, ThemeLogo } from './types'

/** Det logoens plass avhenger av: temaet og sidene. Et snapshot har det samme. */
export interface LogoDeck {
  theme: PresentationTheme
  slides: readonly Slide[]
}

export interface SectionLogoLayout {
  /** Forsiden alene, eller alle inndelinger. */
  pages: 'front' | 'all'
  frontId: string
  placement: LogoSectionPlacement
  height: number
  width: number
}

export interface SlideLogoLayout {
  position: LogoSlidePosition
  height: number
  width: number
  reservation: LogoReservation
}

/** Logoen slik den tegnes i dette dekket, eller `null` uten logo. */
export interface DeckLogoLayout {
  assetId: string
  aspect: number
  /** `null` når logoen ikke står på noen inndeling, eller ikke får plass. */
  sections: SectionLogoLayout | null
  /** `null` når logoen er slått av på vanlige slides, eller ikke får plass. */
  slides: SlideLogoLayout | null
}

/** Den største høyden hver gruppe har plass til akkurat nå. */
export interface LogoLimits {
  sections: number
  slides: number
}

/** Det en endring av logoen kan si noe om. Det som ikke nevnes, står. */
export interface ThemeLogoPatch {
  sections?: Partial<ThemeLogo['sections']>
  slides?: Partial<ThemeLogo['slides']>
}

/** Logoen med endringen gjort. Det ene stedet en endring slås sammen med det som står. */
export function patchedLogo(logo: ThemeLogo, patch: ThemeLogoPatch): ThemeLogo {
  return {
    ...logo,
    sections: { ...logo.sections, ...patch.sections },
    slides: { ...logo.slides, ...patch.slides },
  }
}

/** Dekket slik det ville stått med endringen – for en forhåndsvisning, uten å lagre noe. */
export function withLogoPatch<T extends LogoDeck>(deck: T, patch: ThemeLogoPatch): T {
  const logo = deck.theme.logo
  if (!logo) return deck
  return { ...deck, theme: { ...deck.theme, logo: patchedLogo(logo, patch) } }
}

/**
 * Logoinnstillinger slik de er lagret, med valg som kom til senere fylt inn
 * slik dekket så ut før de fantes: logoen i egen stripe, ikke på tittelens rad
 * (§ 15.6 E). Alt annet står urørt og kontrolleres av skjemaet. Delt av
 * migreringen, `repairPresentation` og lesingen av temamaler, så de tre ikke
 * kan være uenige om hvordan en eldre logo ser ut.
 */
export function logoSettingsWithDefaults<T>(settings: T): T {
  if (!settings || typeof settings !== 'object') return settings
  const slides = (settings as { slides?: unknown }).slides
  if (!slides || typeof slides !== 'object') return settings
  const titleRow = (slides as { titleRow?: unknown }).titleRow
  if (typeof titleRow === 'boolean') return settings
  return { ...settings, slides: { ...slides, titleRow: false } }
}

/** Filene temaet viser: logoen, når det har en. */
export function themeAssetIds(theme: PresentationTheme): string[] {
  return theme.logo ? [theme.logo.assetId] : []
}

/**
 * Temaet med logoen pekt om til en ny fil-id – samme kart som innholdet får
 * ved import, innliming, kopiering og sammenslåing av like filer.
 */
export function remapThemeAssetIds(
  theme: PresentationTheme,
  map: ReadonlyMap<string, string>,
): PresentationTheme {
  const logo = theme.logo
  const assetId = logo ? map.get(logo.assetId) : undefined
  return logo && assetId && assetId !== logo.assetId ? { ...theme, logo: { ...logo, assetId } } : theme
}

/**
 * Temaet uten logoen når filen dens forsvinner. En logo som peker på en fil
 * som ikke finnes, kan ikke tegnes – akkurat som et bilde i teksten.
 */
export function dropThemeAssetIds(
  theme: PresentationTheme,
  ids: ReadonlySet<string>,
): PresentationTheme {
  return theme.logo && ids.has(theme.logo.assetId) ? themeWithoutLogo(theme) : theme
}

/** Temaet uten logo. */
export function themeWithoutLogo(theme: PresentationTheme): PresentationTheme {
  if (!theme.logo) return theme
  const next = { ...theme }
  delete next.logo
  return next
}

/* ------------------------------------------------------------------ *
 * Inndelinger
 * ------------------------------------------------------------------ */

/** Hvor høy og hvor bred den tegnede blokken er for en inndeling, og hvor den står. */
interface SectionBlock {
  /** Overkant og underkant av linjene slik de tegnes i dekket. */
  top: number
  bottom: number
}

/**
 * Hvor linjene står når dekket vises – underoverskriften er med bare når den
 * har tekst – og hvor de står i editoren, der den tomme plassholderen også
 * tegnes. Logoen plasseres etter det første og holder avstand til begge, så
 * den aldri ligger over noe, verken i presentasjonen eller mens det skrives.
 */
function sectionBlocks(geometry: SectionGeometry, section: SectionSlide): {
  shown: SectionBlock
  drawn: SectionBlock
} {
  const both = { top: geometry.blockRect.y, bottom: geometry.blockRect.y + geometry.blockRect.height }
  if (!isDocEmpty(section.subtitle)) return { shown: both, drawn: both }
  const area = geometry.areaRect
  const top = area.y + (area.height - geometry.titlePillHeight) / 2
  return { shown: { top, bottom: top + geometry.titlePillHeight }, drawn: both }
}

/**
 * Sideflatens nederste kant for en inndeling: oversiden av
 * fremdriftsindikatoren når temaet viser den, ellers slidens bunn. Forsiden
 * tegner ingen indikator (`deckProgress`), men har samme gulv som inndelingene
 * etter den, slik pillene også har samme plass: logoen står likt på begge.
 */
export function sectionFloor(theme: Pick<Partial<PresentationTheme>, 'progressIndicator'>): number {
  return SLIDE_HEIGHT - progressReservation(theme)
}

/** Logoens sentrum på en inndeling, i høyden. */
function sectionLogoCentre(block: SectionBlock, placement: LogoSectionPlacement, floor: number): number {
  return placement === 'above' ? block.top / 2 : (block.bottom + floor) / 2
}

/** Den største logohøyden én inndeling har plass til. */
function sectionMaxHeight(
  section: SectionSlide,
  floor: number,
  placement: LogoSectionPlacement,
  geometry: SectionGeometry,
  gap: number,
  inset: number,
): number {
  const { shown, drawn } = sectionBlocks(geometry, section)
  const centre = sectionLogoCentre(shown, placement, floor)
  if (placement === 'above') {
    return Math.min(2 * (drawn.top - gap - centre), 2 * (centre - inset))
  }
  return Math.min(2 * (centre - drawn.bottom - gap), 2 * (floor - inset - centre))
}

function sectionsWithLogo(logo: ThemeLogo, slides: readonly Slide[]): SectionSlide[] {
  const sections = slides.filter((slide): slide is SectionSlide => slide.kind === 'section')
  if (logo.sections.visibility === 'none') return []
  return logo.sections.visibility === 'front' ? sections.slice(0, 1) : sections
}

function sectionLimit(deck: LogoDeck, logo: ThemeLogo): number {
  const options = sectionGeometryForTheme(deck.theme)
  const geometry = computeSectionGeometry(options)
  const widest = (SLIDE_WIDTH - options.inset * 2) / logo.aspect
  let limit = widest
  const floor = sectionFloor(deck.theme)
  for (const section of sectionsWithLogo(logo, deck.slides)) {
    limit = Math.min(
      limit,
      sectionMaxHeight(
        section,
        floor,
        logo.sections.placement,
        geometry,
        options.gap,
        options.inset,
      ),
    )
  }
  return Math.max(0, Math.floor(limit))
}

/** Logoens rektangel på én inndeling, eller `null` når den ikke står der. */
export function sectionLogoRect(
  layout: DeckLogoLayout | null,
  section: SectionSlide,
  theme: PresentationTheme,
): Rect | null {
  const placed = layout?.sections
  if (!placed) return null
  if (placed.pages === 'front' && section.id !== placed.frontId) return null
  const geometry = computeSectionGeometry(sectionGeometryForTheme(theme))
  const floor = sectionFloor(theme)
  const centre = sectionLogoCentre(sectionBlocks(geometry, section).shown, placed.placement, floor)
  return {
    x: (SLIDE_WIDTH - placed.width) / 2,
    y: centre - placed.height / 2,
    width: placed.width,
    height: placed.height,
  }
}

/* ------------------------------------------------------------------ *
 * Vanlige slides
 * ------------------------------------------------------------------ */

function edgeOf(position: LogoSlidePosition): LogoReservation['edge'] {
  if (position.startsWith('top')) return 'top'
  if (position.startsWith('bottom')) return 'bottom'
  return position === 'left' ? 'left' : 'right'
}

/** Hvor logoen står på tvers av en vannrett stripe. */
function alongOf(position: LogoSlidePosition): 'start' | 'centre' | 'end' {
  if (position.endsWith('left')) return 'start'
  if (position.endsWith('right')) return 'end'
  return 'centre'
}

/**
 * Siden logoen står på når den kan dele rad med slidetittelen (§ 15.6 E): et
 * øvre hjørne, og bare når temaet vil det. Ellers `null`, og logoen står i
 * stripen sin på alle slides.
 */
function titleRowSideOf(slides: ThemeLogo['slides']): 'left' | 'right' | null {
  if (!slides.titleRow) return null
  if (slides.position === 'top-left') return 'left'
  if (slides.position === 'top-right') return 'right'
  return null
}

/**
 * Tittelen en referanseslide har: et tittelavsnitt ingen har justert. Den
 * stilles opp her og ikke hentes fra `referenceSlides.ts`, som selv spør logoen
 * om plassen sin.
 */
const REFERENCE_TITLE: TitlePlacement = DEFAULT_TEXT_ALIGN.title

/**
 * Den største logohøyden én vanlig slide har plass til i en plassering: det
 * som lar hovedsonens tre fortsatt holde sitt harde minstemål.
 *
 * På tittelens rad (`row`) er raden like høy som det høyeste av tittelen og
 * logoen, så logoen kan bli så høy som plassen over hovedsonen tillater; i
 * bredden tar den høyst sin andel av raden (`LOGO_TITLE_ROW_MAX_SHARE`).
 */
function slideMaxHeight(
  title: TitlePlacement,
  minimum: { width: number; height: number },
  edge: LogoReservation['edge'],
  row: boolean,
  aspect: number,
  geometry: ReturnType<typeof geometryForTheme>,
): number {
  const { gap, inset, titleHeight, progressHeight } = resolveOptions(geometry)
  const width = SLIDE_WIDTH - inset * 2
  const height = SLIDE_HEIGHT - inset * 2 - progressHeight
  if (row) {
    return Math.min(
      height - gap - minimum.height,
      Math.floor((width - gap) * LOGO_TITLE_ROW_MAX_SHARE) / aspect,
    )
  }
  const titlePart = title !== null ? titleHeight + gap : 0
  if (edge === 'top' || edge === 'bottom') {
    return Math.min(height - titlePart - gap - minimum.height, width / aspect)
  }
  // Bredden rundes ned før den blir en høyde, så stripen som reserveres – rundet
  // opp til hele enheter – aldri blir bredere enn plassen.
  return Math.min(Math.floor(width - gap - minimum.width) / aspect, height - titlePart)
}

function slideLimit(deck: LogoDeck, logo: ThemeLogo): number {
  const geometry = geometryForTheme(deck.theme)
  const edge = edgeOf(logo.slides.position)
  const rowSide = titleRowSideOf(logo.slides)
  const maxHeight = (title: TitlePlacement, minimum: { width: number; height: number }): number =>
    slideMaxHeight(
      title,
      minimum,
      edge,
      rowSide !== null && canShareTitleRow(rowSide, geometry.titlePill, title),
      logo.aspect,
      geometry,
    )
  // En referanseslide har tittel og fordeler innholdet sitt på så mange sider
  // som trengs, så den stiller bare kravet en tom slide med tittel stiller.
  let limit = maxHeight(REFERENCE_TITLE, { width: 0, height: 0 })
  for (const slide of deck.slides) {
    if (slide.kind !== 'content') continue
    limit = Math.min(limit, maxHeight(titlePlacementOf(slide), minimumSizeFor(slide.root, geometry)))
  }
  return Math.max(0, Math.floor(limit))
}

/**
 * Logoens rektangel på en vanlig slide. `options` er dekkets egne
 * (`geometryForDeck`); `title` er slidens tittel, som avgjør om logoen deler
 * rad med den (§ 15.6 E).
 */
export function slideLogoRect(
  layout: DeckLogoLayout | null,
  title: TitlePlacement,
  options: GeometryOptions,
): Rect | null {
  const placed = layout?.slides
  if (!placed) return null
  const { inset, progressHeight } = resolveOptions({ ...geometryForTheme(), ...options })
  const { height, width } = placed
  const edge = placed.reservation.edge
  if (edge === 'top' || edge === 'bottom') {
    const along = alongOf(placed.position)
    const x =
      along === 'start' ? inset : along === 'end' ? SLIDE_WIDTH - inset - width : (SLIDE_WIDTH - width) / 2
    const row = computeTitleRow(title, { ...options, logo: placed.reservation })
    const y = row
      ? row.top + (row.height - height) / 2
      : edge === 'top'
        ? inset
        : SLIDE_HEIGHT - inset - progressHeight - height
    return { x, y, width, height }
  }
  const main = computeMainRect(title, { ...options, logo: placed.reservation })
  return {
    x: edge === 'left' ? inset : SLIDE_WIDTH - inset - width,
    y: main.y + (main.height - height) / 2,
    width,
    height,
  }
}

/* ------------------------------------------------------------------ *
 * Dekket
 * ------------------------------------------------------------------ */

/** Hvor stor logoen kan bli i hver gruppe, slik dekket står nå. */
export function logoLimits(deck: LogoDeck): LogoLimits | null {
  const logo = deck.theme.logo
  if (!logo) return null
  return { sections: sectionLimit(deck, logo), slides: slideLimit(deck, logo) }
}

/** Det som tegnes: ønsket høyde, men aldri mer enn plassen – og ingenting under minstemålet. */
function drawnHeight(wanted: number, limit: number): number | null {
  const height = Math.min(Math.floor(wanted), limit)
  return height >= LOGO_MIN_HEIGHT ? height : null
}

/** Svaret for et dekk, husket så lenge sidene og temaet er de samme objektene. */
const layouts = new WeakMap<readonly Slide[], { theme: PresentationTheme; layout: DeckLogoLayout | null }>()

/**
 * Logoen slik den tegnes i dette dekket.
 *
 * Kalles fra hver vei som spør om geometri, så svaret huskes per dekk: et
 * dokument er uforanderlig, og samme sider og samme tema gir samme svar.
 */
export function deckLogoLayout(deck: LogoDeck): DeckLogoLayout | null {
  const cached = layouts.get(deck.slides)
  if (cached && cached.theme === deck.theme) return cached.layout
  const layout = computeDeckLogoLayout(deck)
  layouts.set(deck.slides, { theme: deck.theme, layout })
  return layout
}

function computeDeckLogoLayout(deck: LogoDeck): DeckLogoLayout | null {
  const logo = deck.theme.logo
  if (!logo) return null
  const limits = logoLimits(deck)!
  const front = deck.slides[0]

  let sections: SectionLogoLayout | null = null
  const sectionHeight =
    logo.sections.visibility === 'none' ? null : drawnHeight(logo.sections.height, limits.sections)
  if (sectionHeight !== null && front?.kind === 'section') {
    sections = {
      pages: logo.sections.visibility === 'all' ? 'all' : 'front',
      frontId: front.id,
      placement: logo.sections.placement,
      height: sectionHeight,
      width: sectionHeight * logo.aspect,
    }
  }

  const slideHeight = logo.slides.visible ? drawnHeight(logo.slides.height, limits.slides) : null
  const slides =
    slideHeight === null
      ? null
      : slideLogoLayout(logo.slides.position, titleRowSideOf(logo.slides), slideHeight, logo.aspect)

  return { assetId: logo.assetId, aspect: logo.aspect, sections, slides }
}

/** Logoen på vanlige slides i en høyde: størrelsen og stripen den reserverer. */
function slideLogoLayout(
  position: LogoSlidePosition,
  rowSide: 'left' | 'right' | null,
  height: number,
  aspect: number,
): SlideLogoLayout {
  const edge = edgeOf(position)
  const width = height * aspect
  return {
    position,
    height,
    width,
    reservation: {
      edge,
      size: edge === 'top' || edge === 'bottom' ? height : Math.ceil(width),
      ...(rowSide ? { titleRow: { side: rowSide, width: Math.ceil(width) } } : {}),
    },
  }
}

/**
 * Den samme logoen i en annen høyde i én gruppe – det et håndtak viser før
 * det slippes. Plassen, raden og formen står; bare størrelsen endres.
 */
function layoutAtHeight(layout: DeckLogoLayout, group: LogoGroup, height: number): DeckLogoLayout {
  if (group === 'sections') {
    const placed = layout.sections
    return placed ? { ...layout, sections: { ...placed, height, width: height * layout.aspect } } : layout
  }
  const placed = layout.slides
  if (!placed) return layout
  const rowSide = placed.reservation.titleRow?.side ?? null
  return { ...layout, slides: slideLogoLayout(placed.position, rowSide, height, layout.aspect) }
}

/**
 * Slidene med tittel der logoen står i egen stripe selv om temaet vil ha den
 * på tittelens rad: tittelen er en kantforankret pille på logoens side
 * (§ 15.6 E). Tom når logoen ikke vil stå på raden. Det temaeditoren forklarer.
 */
export function logoTitleRowConflicts(deck: LogoDeck): string[] {
  const options = geometryForDeck(deck)
  if (!options.logo?.titleRow) return []
  return deck.slides.flatMap((slide) =>
    slide.kind === 'content' && slide.title !== null && computeTitleRow(titlePlacementOf(slide), options) === null
      ? [slide.id]
      : [],
  )
}

/** Stripen logoen reserverer på dekkets vanlige slides, eller `null`. */
export function logoReservationFor(deck: LogoDeck): LogoReservation | null {
  return deckLogoLayout(deck)?.slides?.reservation ?? null
}

/**
 * Geometrien til en vanlig slide i dette dekket: temaets gap og tittelsone,
 * og logoens stripe. Den ene inngangen alle som spør hvor noe er på en slide i
 * et dekk, går gjennom.
 */
export function geometryForDeck(deck: LogoDeck): ReturnType<typeof geometryForTheme> & {
  logo: LogoReservation | null
} {
  return { ...geometryForTheme(deck.theme), logo: logoReservationFor(deck) }
}

/* ------------------------------------------------------------------ *
 * Direkte manipulering (§ 15.3)
 * ------------------------------------------------------------------ */

/** De to gruppene logoen har én plassering og én størrelse i. */
export type LogoGroup = 'sections' | 'slides'

/** Et valg av plass i en gruppe: en av de åtte plassene, eller over/under overskriften. */
export type LogoChoice = LogoSlidePosition | LogoSectionPlacement

/** Siden logoen står på: den bestemmer gruppen, og hvor på siden logoen tegnes. */
export type LogoPage =
  | { kind: 'slide'; title: TitlePlacement }
  | { kind: 'section'; section: SectionSlide }

export interface Point {
  x: number
  y: number
}

export function logoGroupOf(page: LogoPage): LogoGroup {
  return page.kind === 'slide' ? 'slides' : 'sections'
}

const GROUP_CHOICES: Record<LogoGroup, readonly LogoChoice[]> = {
  slides: LOGO_SLIDE_POSITIONS,
  sections: LOGO_SECTION_PLACEMENTS,
}

/** Valget logoen står i nå, i gruppen. */
export function logoChoiceOf(logo: ThemeLogo, group: LogoGroup): LogoChoice {
  return group === 'slides' ? logo.slides.position : logo.sections.placement
}

/** Endringen som setter plassen og/eller høyden i én gruppe. */
export function logoGroupPatch(
  group: LogoGroup,
  change: { choice?: LogoChoice; height?: number },
): ThemeLogoPatch {
  const height = change.height === undefined ? {} : { height: change.height }
  if (group === 'slides') {
    const position = change.choice === undefined ? {} : { position: change.choice as LogoSlidePosition }
    return { slides: { ...position, ...height } }
  }
  const placement = change.choice === undefined ? {} : { placement: change.choice as LogoSectionPlacement }
  return { sections: { ...placement, ...height } }
}

/** Logoens rektangel på siden – den samme utregningen sidene selv tegner med. */
export function logoRectOnPage(
  layout: DeckLogoLayout | null,
  page: LogoPage,
  theme: PresentationTheme,
): Rect | null {
  if (page.kind === 'section') return sectionLogoRect(layout, page.section, theme)
  return slideLogoRect(layout, page.title, {
    ...geometryForTheme(theme),
    logo: layout?.slides?.reservation ?? null,
  })
}

function centreOf(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

export interface LogoMoveTarget {
  choice: LogoChoice
  /** Logoens sentrum på siden når den står her. */
  centre: Point
}

/**
 * Plassene logoen kan dras til på denne siden, med sentrum slik den ville
 * tegnes der. En plass der det ikke er plass til minstemålet, er ikke med –
 * logoen slippes aldri der den ikke kan tegnes.
 */
export function logoMoveTargets(deck: LogoDeck, page: LogoPage): LogoMoveTarget[] {
  const group = logoGroupOf(page)
  return GROUP_CHOICES[group].flatMap((choice) => {
    // Regnet uten hurtigbufferen: den husker dekkets egen logo, ikke kandidatene.
    const layout = computeDeckLogoLayout(withLogoPatch(deck, logoGroupPatch(group, { choice })))
    const rect = logoRectOnPage(layout, page, deck.theme)
    return rect ? [{ choice, centre: centreOf(rect) }] : []
  })
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/**
 * Plassen nærmest punktet. Den logoen allerede står på, vinner til en annen
 * er `hysteresis` nærmere – ellers hopper logoen fram og tilbake nær grensen.
 */
export function nearestLogoTarget(
  targets: readonly LogoMoveTarget[],
  point: Point,
  current: LogoChoice,
  hysteresis: number,
): LogoChoice {
  let best: LogoChoice = current
  let bestDistance = Number.POSITIVE_INFINITY
  for (const target of targets) {
    const measured = distance(target.centre, point) - (target.choice === current ? hysteresis : 0)
    if (measured < bestDistance) {
      best = target.choice
      bestDistance = measured
    }
  }
  return best
}

/** Håndtakene: fire hjørner og fire kanter, som kompassretninger. */
export const LOGO_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
export type LogoHandle = (typeof LOGO_HANDLES)[number]

/** Hvilken vei «bort fra sentrum» er for hvert håndtak. */
export const LOGO_HANDLE_DIRECTION: Record<LogoHandle, { x: -1 | 0 | 1; y: -1 | 0 | 1 }> = {
  nw: { x: -1, y: -1 },
  n: { x: 0, y: -1 },
  ne: { x: 1, y: -1 },
  e: { x: 1, y: 0 },
  se: { x: 1, y: 1 },
  s: { x: 0, y: 1 },
  sw: { x: -1, y: 1 },
  w: { x: -1, y: 0 },
}

/** Logoens rektangel på siden hvis den hadde denne høyden i gruppen sin. */
export function logoRectAtHeight(
  layout: DeckLogoLayout,
  page: LogoPage,
  theme: PresentationTheme,
  height: number,
): Rect | null {
  return logoRectOnPage(layoutAtHeight(layout, logoGroupOf(page), height), page, theme)
}

/** Én akse et håndtak drar langs, og hvilken vei som er bort fra sentrum. */
interface HandleAxis {
  axis: 'x' | 'y'
  direction: -1 | 1
}

function axesOf(handle: LogoHandle): HandleAxis[] {
  const { x, y } = LOGO_HANDLE_DIRECTION[handle]
  return [
    ...(y === 0 ? [] : [{ axis: 'y' as const, direction: y }]),
    ...(x === 0 ? [] : [{ axis: 'x' as const, direction: x }]),
  ]
}

/**
 * Hvor langt ut håndtakets kant står langs aksen: kantens koordinat, med
 * fortegn slik at større alltid er lenger bort fra logoens sentrum.
 */
function outwardEdge(rect: Rect, { axis, direction }: HandleAxis): number {
  const start = axis === 'x' ? rect.x : rect.y
  const size = axis === 'x' ? rect.width : rect.height
  return direction < 0 ? -start : start + size
}

/** Kantens plass for hver høyde, slik siden tegner logoen i den høyden. */
function edgeReach(
  layout: DeckLogoLayout,
  page: LogoPage,
  theme: PresentationTheme,
  side: HandleAxis,
): (height: number) => number {
  return (height) => {
    const rect = logoRectAtHeight(layout, page, theme, height)
    return rect ? outwardEdge(rect, side) : Number.NEGATIVE_INFINITY
  }
}

/** Høyden logoen har i gruppen siden hører til, eller `null` når den ikke står der. */
function heightOnPage(layout: DeckLogoLayout, page: LogoPage): number | null {
  return layout[logoGroupOf(page)]?.height ?? null
}

/**
 * Håndtakene som følger pekeren: de på kanter som faktisk flytter seg når
 * logoen vokser fra høyden den har nå. Et håndtak på en kant som står fast,
 * ville bli stående mens logoen vokste vekk fra det, så det tilbys ikke.
 *
 * Svaret leses av geometrien sidene tegnes med, ikke av plassen alene: på
 * tittelens rad (§ 15.6 E) er en logo lavere enn tittelen midtstilt i raden og
 * vokser både opp og ned, mens en høyere logo bestemmer raden og står fast mot
 * overkanten.
 */
export function logoHandlesFor(layout: DeckLogoLayout, page: LogoPage, theme: PresentationTheme): LogoHandle[] {
  const height = heightOnPage(layout, page)
  if (height === null) return []
  return LOGO_HANDLES.filter((handle) =>
    axesOf(handle).every((side) => {
      const reach = edgeReach(layout, page, theme, side)
      return reach(height + 1) > reach(height)
    }),
  )
}

/**
 * Den minste høyden i `[low, high]` der kanten når `target`, eller den
 * nærmeste når den ikke gjør det. `reach` vokser aldri mindre med høyden.
 * Når kanten slutter å flytte seg (en logo på tittelens rad som er blitt like
 * høy som tittelen, sett fra overkanten), velges den minste høyden som gir
 * kantens ytterste plass – logoen vokser ikke videre uten at kanten følger.
 */
function heightReaching(reach: (height: number) => number, target: number, low: number, high: number): number {
  const wanted = Math.min(target, reach(high))
  if (reach(low) >= wanted) return low
  let below = low
  let above = high
  while (above - below > 1) {
    const middle = Math.floor((below + above) / 2)
    if (reach(middle) >= wanted) above = middle
    else below = middle
  }
  return Math.abs(reach(below) - target) < Math.abs(reach(above) - target) ? below : above
}

/**
 * Høyden et dra i et håndtak gir: den der håndtakets kant står der pekeren
 * er. Bort fra sentrum forstørrer, mot sentrum forminsker, og formen står. Et
 * hjørne følger den aksen som gir størst endring. Høyden holdes mellom
 * minstemålet og det gruppen har plass til.
 *
 * Kantens plass regnes for hver kandidathøyde med den samme geometrien siden
 * tegnes med, så håndtaket følger pekeren også der logoen vokser ulikt i
 * forskjellige høyder – på tittelens rad, og over grensen der logoen blir
 * høyere enn tittelen, begge veier.
 */
export function resizedLogoHeight(input: {
  layout: DeckLogoLayout
  page: LogoPage
  theme: PresentationTheme
  handle: LogoHandle
  delta: Point
  limit: number
}): number {
  const { layout, page, theme, handle, delta, limit } = input
  const height = heightOnPage(layout, page)
  if (height === null) return LOGO_MIN_HEIGHT
  const high = Math.max(limit, LOGO_MIN_HEIGHT)
  const candidates = axesOf(handle).map((side) => {
    const reach = edgeReach(layout, page, theme, side)
    return heightReaching(reach, reach(height) + side.direction * delta[side.axis], LOGO_MIN_HEIGHT, high)
  })
  return candidates.reduce(
    (best, each) => (Math.abs(each - height) > Math.abs(best - height) ? each : best),
    Math.min(Math.max(height, LOGO_MIN_HEIGHT), high),
  )
}
