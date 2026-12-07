/**
 * Overganger mellom slides: hvilken overgang som gjelder inn til en side, og
 * hvilken avspilleren spiller ved et sidebytte (IMPLEMENTATION_PLAN.md § 24.1 B).
 *
 * Tre nivåer, der det nærmeste vinner:
 *
 *   sidens egen `transition` → den styrende inndelingens `sectionTransition`
 *   → dekkets `transition` → ingen
 *
 * En inndeling styrer seg selv og sidene etter den fram til neste inndeling,
 * etter samme regel som fargene (`deckSectionColors`). Fravær betyr arv på alle
 * nivåer, og fravær på dekket betyr ingen overgang – så et dokument fra før
 * overgangene fantes, skifter side momentant som før.
 *
 * En sides overgang er overgangen *inn* til den ved fremovernavigasjon. Ved
 * tilbakenavigasjon spilles den samme overgangen motsatt vei, altså den til
 * siden som forlates. Avledede sider (referanseslides og QR-siden) har ingen
 * egen innstilling og arver fra inndelingen som styrer dem, og dekket.
 *
 * Standardene og grensene står i `constants.ts`, lagringsreglene i
 * `transitionStorage.ts`; her leses bare det som er lagret.
 */

import { TRANSITION_DEFAULT_MS } from './constants'
import { pageVideos, type DeckPage } from './pages'
import type { DeckSource, SectionSlide, Slide, SlideTransition, SlideTransitionKind } from './types'

/** Hvor en virksom overgang kommer fra. */
export type TransitionSource = 'slide' | 'section' | 'deck' | 'default'

/** En overgang slik den virker: type, varighet (0 for `none`) og opphav. */
export interface ResolvedTransition {
  transition: Required<SlideTransition>
  source: TransitionSource
  /** Inndelingen den er arvet fra, når `source` er `'section'`. */
  sectionId?: string
}

/** Det avspilleren faktisk spiller ved ett sidebytte. */
export type PlayedTransition =
  | { kind: 'none' }
  | { kind: Exclude<SlideTransitionKind, 'none'>; durationMs: number }

export const NO_TRANSITION: PlayedTransition = Object.freeze({ kind: 'none' })

/** Varigheten en innstilling virker med: sin egen, ellers typens standard; 0 for `none`. */
export function transitionDuration(transition: SlideTransition): number {
  return transition.kind === 'none' ? 0 : (transition.durationMs ?? TRANSITION_DEFAULT_MS[transition.kind])
}

function resolved(transition: SlideTransition, source: TransitionSource, sectionId?: string): ResolvedTransition {
  return {
    transition: { kind: transition.kind, durationMs: transitionDuration(transition) },
    source,
    ...(sectionId === undefined ? {} : { sectionId }),
  }
}

const DEFAULT: ResolvedTransition = Object.freeze({
  transition: Object.freeze({ kind: 'none', durationMs: 0 }),
  source: 'default',
}) as ResolvedTransition

type Deck = Pick<DeckSource, 'slides' | 'transition'>

/** Det et nivå under `section` arver: inndelingens overgang, ellers dekkets, ellers ingen. */
function inheritedFrom(deck: Deck, section: SectionSlide | null): ResolvedTransition {
  if (section?.sectionTransition) return resolved(section.sectionTransition, 'section', section.id)
  return deck.transition ? resolved(deck.transition, 'deck') : DEFAULT
}

/** Overgangen inn til én side, gitt inndelingen som styrer den. */
function forPage(deck: Deck, page: DeckPage, section: SectionSlide | null): ResolvedTransition {
  const own = page.kind === 'authored-slide' ? page.slide.transition : undefined
  return own ? resolved(own, 'slide') : inheritedFrom(deck, section)
}

/** Inndelingen som styrer siden på `index`: den selv eller den nærmeste før den. */
function governingSection(pages: readonly DeckPage[], index: number): SectionSlide | null {
  for (let at = Math.min(index, pages.length - 1); at >= 0; at -= 1) {
    const page = pages[at]
    if (page.kind === 'authored-slide' && page.slide.kind === 'section') return page.slide
  }
  return null
}

/**
 * Den virksomme overgangen inn til siden på `pageIndex` (§ 24.1 B). En indeks
 * utenfor dekket gir standarden, ingen overgang.
 */
export function resolveSlideTransition(deck: Deck, pages: readonly DeckPage[], pageIndex: number): ResolvedTransition {
  const page = pages[pageIndex]
  if (!page) return DEFAULT
  return forPage(deck, page, governingSection(pages, pageIndex))
}

/**
 * Den samme oppløsningen for alle sider på én gang, per side-ID: det
 * avspilleren slår opp i ved hvert sidebytte.
 */
export function deckTransitions(deck: Deck, pages: readonly DeckPage[]): ReadonlyMap<string, ResolvedTransition> {
  const result = new Map<string, ResolvedTransition>()
  let section: SectionSlide | null = null
  for (const page of pages) {
    if (page.kind === 'authored-slide' && page.slide.kind === 'section') section = page.slide
    result.set(page.id, forPage(deck, page, section))
  }
  return result
}

/** Ett nivå i arven: det som er lagret der, og det nivået ville arvet uten det. */
export interface TransitionLevel {
  own: SlideTransition | null
  /** `null` på dekkets nivå: det finnes ingenting over det. */
  inherited: ResolvedTransition | null
  effective: ResolvedTransition
}

/** De tre nivåene for én forfattet slide, til editoren og agentene. */
export interface SlideTransitionLevels {
  slide: TransitionLevel
  section: TransitionLevel & { sectionId: string }
  deck: TransitionLevel
}

/**
 * Arven for én forfattet slide, nivå for nivå. `null` når sliden ikke finnes
 * blant dekkets slides (en avledet side har ingen egen innstilling).
 */
export function slideTransitionLevels(deck: Deck, slideId: string): SlideTransitionLevels | null {
  let section: SectionSlide | null = null
  let slide: Slide | null = null
  for (const each of deck.slides) {
    if (each.kind === 'section') section = each
    if (each.id === slideId) {
      slide = each
      break
    }
  }
  // Den første sliden er alltid en inndeling (`DeckSlides`), så en funnet slide har en.
  if (!slide || !section) return null
  const fromDeck = deck.transition ? resolved(deck.transition, 'deck') : DEFAULT
  const fromSection = inheritedFrom(deck, section)
  const own = slide.transition ?? null
  return {
    slide: { own, inherited: fromSection, effective: own ? resolved(own, 'slide') : fromSection },
    section: { own: section.sectionTransition ?? null, inherited: fromDeck, effective: fromSection, sectionId: section.id },
    deck: { own: deck.transition ?? null, inherited: null, effective: fromDeck },
  }
}

/**
 * Overgangen avspilleren spiller fra side `from` til side `to` (§ 24.1 B).
 *
 * - Bare mellom naboer: Home, End, direkte hopp og første visning er momentane.
 * - Overgangen er den til siden med høyest indeks av de to: inn til den nye
 *   ved fremover, den samme motsatt vei ved bakover.
 * - Momentant når en av sidene har video: en animert overgang ville vist to
 *   spillere samtidig, eller latt en spillende video hoppe til stillbildet.
 *
 * Redusert bevegelse, en kjørende miniapp og et bytte midt i en overgang er
 * avspillerens sak: det er tilstand i nettleseren, ikke i dekket.
 */
export function playedTransition(
  pages: readonly DeckPage[],
  transitions: ReadonlyMap<string, ResolvedTransition>,
  from: number,
  to: number,
): PlayedTransition {
  if (Math.abs(to - from) !== 1) return NO_TRANSITION
  const leaving = pages[from]
  const entering = pages[to]
  if (!leaving || !entering) return NO_TRANSITION
  if (pageVideos(leaving).length > 0 || pageVideos(entering).length > 0) return NO_TRANSITION
  const { transition } = transitions.get((to > from ? entering : leaving).id) ?? DEFAULT
  return transition.kind === 'none' ? NO_TRANSITION : { kind: transition.kind, durationMs: transition.durationMs }
}
