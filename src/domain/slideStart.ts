/**
 * Når en slide begynner: ved et trykk, eller av seg selv når alt på siden før
 * er ferdig (IMPLEMENTATION_PLAN.md § 24.3).
 *
 * Standarder og grenser, hvordan én innstilling lagres, og arven: slidens egen
 * innstilling, ellers presentasjonens, ellers et trykk. Delt av kommandoene,
 * skjemaet, reparasjonen ved innlasting, avspilleren, editoren og agentene.
 */

import { slideKeyframes } from './keyframes/pose'
import type { DeckPage } from './pages'
import type { DeckSource, Slide, SlideStart, SlideStartKind } from './types'

export const SLIDE_START_KINDS = ['click', 'auto'] as const satisfies readonly SlideStartKind[]

/**
 * Ventetiden når ingen er valgt. Ikke 0, som for nøkkelbilder: en side uten
 * nøkkelbilder er ferdig idet den kommer inn, og ville ellers bare blinket forbi.
 */
export const SLIDE_START_DEFAULT_WAIT_MS = 3000
export const SLIDE_START_MAX_WAIT_MS = 600_000

export const CLICK_START: SlideStart = Object.freeze({ kind: 'click' })

export function isSlideStartKind(value: unknown): value is SlideStartKind {
  return SLIDE_START_KINDS.some((kind) => kind === value)
}

/** Hvorfor en innstilling ikke kan lagres, eller `null` når den kan. */
export function slideStartRefusal({ kind, waitMs }: SlideStart): string | null {
  if (!isSlideStartKind(kind)) return 'Ukjent start for sliden.'
  if (waitMs === undefined) return null
  if (kind === 'click') return 'En slide som starter ved et trykk, har ingen ventetid.'
  if (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > SLIDE_START_MAX_WAIT_MS) {
    return `Ventetiden må være hele millisekunder fra 0 til ${SLIDE_START_MAX_WAIT_MS}.`
  }
  return null
}

/** Innstillingen i lagret form: ventetiden bare når den avviker fra standarden. */
export function storedSlideStart({ kind, waitMs }: SlideStart): SlideStart {
  return kind === 'click' || waitMs === undefined || waitMs === SLIDE_START_DEFAULT_WAIT_MS ? { kind } : { kind, waitMs }
}

/**
 * En lagret verdi lest leniently ved innlasting, som `repairedTransition`: en
 * ugyldig innstilling blir arv i stedet for å gjøre dokumentet uåpnelig.
 */
export function repairedSlideStart(value: unknown): SlideStart | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { kind, waitMs } = value as { kind?: unknown; waitMs?: unknown }
  if (!isSlideStartKind(kind)) return undefined
  if (kind === 'click' || typeof waitMs !== 'number' || !Number.isFinite(waitMs)) return { kind }
  return storedSlideStart({ kind, waitMs: Math.round(Math.min(SLIDE_START_MAX_WAIT_MS, Math.max(0, waitMs))) })
}

/** Ventetiden innstillingen virker med; 0 for et trykk. */
export function slideStartWait({ kind, waitMs }: SlideStart): number {
  return kind === 'click' ? 0 : (waitMs ?? SLIDE_START_DEFAULT_WAIT_MS)
}

type Deck = Pick<DeckSource, 'slides' | 'slideStart'>

/** Når en side begynner: slidens eget valg, ellers presentasjonens. En avledet side har ikke noe eget. */
export function effectiveSlideStart(deck: Pick<Deck, 'slideStart'>, slide?: Slide): SlideStart {
  return slide?.start ?? deck.slideStart ?? CLICK_START
}

export interface SlideStartLevels {
  /** Slidens eget valg, eller `null` når den følger presentasjonen. */
  own: SlideStart | null
  deck: SlideStart
  effective: SlideStart
}

/** Arven for én forfattet slide, eller `null` når den ikke finnes i dekket. */
export function slideStartLevels(deck: Deck, slideId: string): SlideStartLevels | null {
  const slide = deck.slides.find(({ id }) => id === slideId)
  if (!slide) return null
  return { own: slide.start ?? null, deck: effectiveSlideStart(deck), effective: effectiveSlideStart(deck, slide) }
}

/**
 * Sidene som begynner av seg selv, med ventetiden: det avspilleren slår opp i.
 * Avledede sider (referanser, QR-siden) følger presentasjonens valg.
 */
export function automaticStarts(deck: Deck, pages: readonly DeckPage[]): ReadonlyMap<string, number> {
  const starts = new Map<string, number>()
  for (const page of pages) {
    const start = effectiveSlideStart(deck, page.kind === 'authored-slide' ? page.slide : undefined)
    if (start.kind === 'auto') starts.set(page.id, slideStartWait(start))
  }
  return starts
}

/** Numrene (fra 1) på slidene som har et nøkkelbilde som venter på et trykk. */
export function slidesWaitingForClick(deck: Pick<DeckSource, 'slides'>): number[] {
  return deck.slides.flatMap((slide, index) =>
    slideKeyframes(slide).slice(1).some(({ entry }) => entry?.start !== 'auto') ? [index + 1] : [],
  )
}
