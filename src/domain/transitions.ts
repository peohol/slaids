/**
 * Overganger mellom slides (IMPLEMENTATION_PLAN.md, overganger og
 * presentasjonstrinn).
 *
 * Tre nivåer, der det nærmeste vinner:
 *
 *   slidens egen overgang → den styrende inndelingens → presentasjonens → ingen
 *
 * En inndeling styrer seg selv og sidene etter den fram til neste inndeling,
 * etter nøyaktig samme regel som fargene (`deckSectionColors`). Fravær betyr
 * arv på alle nivåer, og fravær på presentasjonen betyr ingen overgang – så et
 * dokument fra før overgangene fantes, skifter side momentant som før.
 *
 * En slides overgang er overgangen *inn* til den ved fremovernavigasjon. Ved
 * tilbakenavigasjon spilles den samme overgangen i motsatt retning, altså den
 * til siden som forlates. Avledede sider (referanseslides og QR-siden) har ingen
 * egen innstilling og arver fra den siste inndelingen.
 */

import { isDerivedPage, pageVideos, type DeckPage } from './pages'
import type { DeckSource, SectionSlide, Slide } from './types'

/** Overgangstypene. */
export type TransitionKind = 'none' | 'crossfade' | 'fade-through'

/**
 * Én lagret overgangsinnstilling. `durationMs` lagres bare når den avviker fra
 * typens standard (`TRANSITION_DEFAULT_MS`).
 */
export interface SlideTransition {
  kind: TransitionKind
  durationMs?: number
}

/** Standardvarighetene. Ton via svart er 400 ms til sammen: halvparten ut, halvparten inn. */
export const TRANSITION_DEFAULT_MS: Readonly<Record<Exclude<TransitionKind, 'none'>, number>> = Object.freeze({
  crossfade: 250,
  'fade-through': 400,
})

/** Grensene en varighet holdes innenfor. */
export const TRANSITION_MIN_MS = 50
export const TRANSITION_MAX_MS = 3000

/** Hvor en virksom overgang kommer fra. */
export type TransitionSource = 'slide' | 'section' | 'deck' | 'default'

/** En overgang slik den virker: type, varighet og hvor den er arvet fra. */
export interface EffectiveTransition {
  kind: TransitionKind
  /** 0 for `none`. */
  durationMs: number
  source: TransitionSource
  /** Inndelingen den er arvet fra, når `source` er `'section'`. */
  sectionId?: string
}

/** Det avspilleren faktisk spiller ved ett sidebytte. */
export type PlayedTransition =
  | { kind: 'none' }
  | { kind: Exclude<TransitionKind, 'none'>; durationMs: number }

export const NO_TRANSITION: PlayedTransition = Object.freeze({ kind: 'none' })

/** Varigheten en innstilling har: sin egen, ellers typens standard. */
export function transitionDuration(transition: SlideTransition): number {
  if (transition.kind === 'none') return 0
  return clampTransitionDuration(transition.durationMs ?? TRANSITION_DEFAULT_MS[transition.kind])
}

export function clampTransitionDuration(ms: number): number {
  if (!Number.isFinite(ms)) return TRANSITION_MIN_MS
  return Math.round(Math.min(TRANSITION_MAX_MS, Math.max(TRANSITION_MIN_MS, ms)))
}

/** Feltene som bærer innstillingene, lest smalt så tegningen kan få deler av et dekk. */
type WithTransition = { transition?: SlideTransition }
type SectionWithTransition = SectionSlide & { sectionTransition?: SlideTransition }

function slideTransitionOf(slide: Slide): SlideTransition | undefined {
  return (slide as Slide & WithTransition).transition
}

function sectionTransitionOf(section: SectionSlide): SlideTransition | undefined {
  return (section as SectionWithTransition).sectionTransition
}

function deckTransitionOf(deck: Pick<DeckSource, 'slides'>): SlideTransition | undefined {
  return (deck as Pick<DeckSource, 'slides'> & WithTransition).transition
}

function effective(transition: SlideTransition, source: TransitionSource, sectionId?: string): EffectiveTransition {
  return {
    kind: transition.kind,
    durationMs: transitionDuration(transition),
    source,
    ...(sectionId === undefined ? {} : { sectionId }),
  }
}

const DEFAULT_TRANSITION: EffectiveTransition = Object.freeze({ kind: 'none', durationMs: 0, source: 'default' })

/** Det en side arver når den selv ikke har noen innstilling: inndelingens, ellers dekkets. */
function inherited(deck: Pick<DeckSource, 'slides'>, section: SectionSlide | null): EffectiveTransition {
  const fromSection = section ? sectionTransitionOf(section) : undefined
  if (section && fromSection) return effective(fromSection, 'section', section.id)
  const fromDeck = deckTransitionOf(deck)
  return fromDeck ? effective(fromDeck, 'deck') : DEFAULT_TRANSITION
}

/**
 * Den virksomme overgangen inn til hver side, per side-ID. Avledede sider arver
 * fra den siste inndelingen, slik de arver fargene derfra.
 */
export function deckTransitions(
  deck: Pick<DeckSource, 'slides'>,
  pages: readonly DeckPage[],
): ReadonlyMap<string, EffectiveTransition> {
  const result = new Map<string, EffectiveTransition>()
  let section: SectionSlide | null = null
  for (const page of pages) {
    const slide = page.kind === 'authored-slide' ? page.slide : null
    if (slide?.kind === 'section') section = slide
    const own = slide ? slideTransitionOf(slide) : undefined
    result.set(page.id, own ? effective(own, 'slide') : inherited(deck, section))
  }
  return result
}

/**
 * Det én forfattet slide arver om den ikke har sin egen innstilling, og hva den
 * har nå. Til inspektøren og agentene, som viser arven.
 */
export function slideTransitionInfo(
  deck: Pick<DeckSource, 'slides'>,
  slideId: string,
): { own: SlideTransition | null; inherited: EffectiveTransition; effective: EffectiveTransition } | null {
  let section: SectionSlide | null = null
  for (const slide of deck.slides) {
    if (slide.kind === 'section') section = slide
    if (slide.id !== slideId) continue
    const own = slideTransitionOf(slide) ?? null
    const fromAbove = inherited(deck, section)
    return { own, inherited: fromAbove, effective: own ? effective(own, 'slide') : fromAbove }
  }
  return null
}

/** Det en inndeling sender videre om den selv ikke overstyrer: presentasjonens. */
export function sectionTransitionInfo(
  deck: Pick<DeckSource, 'slides'>,
  section: SectionSlide,
): { own: SlideTransition | null; inherited: EffectiveTransition } {
  return { own: sectionTransitionOf(section) ?? null, inherited: inherited(deck, null) }
}

/**
 * Overgangen avspilleren spiller fra side `from` til side `to`.
 *
 * - Bare mellom naboer: Home, End og direkte hopp skifter momentant.
 * - Overgangen er den til siden med høyest indeks: inn til den nye ved
 *   fremover, den samme i motsatt retning ved bakover.
 * - Momentant når en av sidene har video. En animert overgang ville vist to
 *   spillere samtidig, eller latt en spillende video hoppe til stillbildet sitt.
 *
 * Redusert bevegelse og en miniapp som kjører, er avspillerens sak: det er
 * tilstand i nettleseren, ikke i dekket.
 */
export function playedTransition(
  pages: readonly DeckPage[],
  transitions: ReadonlyMap<string, EffectiveTransition>,
  from: number,
  to: number,
): PlayedTransition {
  if (Math.abs(to - from) !== 1) return NO_TRANSITION
  const leaving = pages[from]
  const entering = pages[to]
  if (!leaving || !entering) return NO_TRANSITION
  if (pageVideos(leaving).length > 0 || pageVideos(entering).length > 0) return NO_TRANSITION
  const later = to > from ? entering : leaving
  const transition = transitions.get(later.id)
  if (!transition || transition.kind === 'none') return NO_TRANSITION
  return { kind: transition.kind, durationMs: transition.durationMs }
}

/** Om en side kan ha sin egen overgang: bare forfattede slides. */
export function pageHasOwnTransition(page: DeckPage): boolean {
  return !isDerivedPage(page)
}
