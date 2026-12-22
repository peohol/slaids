/**
 * Testpresentasjonen for nøkkelbilder (`e2e/keyframesDeck.ts`) mot domenet
 * (§ 24.2): det nettlesertestene forventer, er det domenet regner ut. Fasiten
 * er skrevet for hånd, så en regel som avviker i domenet, fanges her før den
 * blir en uforklarlig feil i nettleseren.
 */

import { describe, expect, it } from 'vitest'
import {
  EXPECTED_KEYFRAMES,
  KEYFRAMES_DECK_PAGES,
  buildKeyframesDeck,
  type ExpectedElement,
  type KeyframedPage,
  type KeyframesDeck,
} from '../../e2e/keyframesDeck'
import { buildStepsDeck, expectedPositions } from '../../e2e/stepsDeck'
import { PERF_PAGES, PERF_STATES, PERF_STATES_PAGE, buildPerfDeck } from '../../e2e/ytelse/perfDeck'
import { deleteLayoutNode, duplicateSlide, setElementValues, setKeyframes } from './commands'
import { TITLED_CARD_STYLES } from './constants'
import { slideElements, type KeyframedSlide } from './keyframes/elements'
import { reconcileKeyframes } from './keyframes/integrity'
import { elementFrames, frameGeometry } from './keyframes/offsets'
import { keyframeCount, resolvePose, slideKeyframes, slidePoseAt } from './keyframes/pose'
import type { ElementId, Keyframe } from './keyframes/types'
import { collectLeaves } from './layout'
import { geometryForDeck } from './logo'
import { migratePresentation } from './migrations'
import { deckPages } from './pages'
import type { Result } from './result'
import type { Presentation } from './types'

const PAGES = Object.keys(EXPECTED_KEYFRAMES) as KeyframedPage[]

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.value
}

const asJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const slideOn = (deck: Presentation, page: KeyframedPage): KeyframedSlide => deck.slides[KEYFRAMES_DECK_PAGES[page] - 1] as KeyframedSlide

/** Det domenet gir for hvert element i nøkkelbildet, med feltene fasiten har. */
function drawn(deck: Presentation, slide: KeyframedSlide, index: number): Map<ElementId, ExpectedElement> {
  const pose = slidePoseAt(slide, index)!
  const resolved = resolvePose(slide, pose, elementFrames(slide, frameGeometry(deck.theme, geometryForDeck(deck)), pose))
  return new Map(
    slideElements(slide).map(({ id }) => {
      const own = pose.get(id)!
      const { opacity, x, y, hidden } = resolved.get(id)!
      const element: ExpectedElement = {
        ...(opacity === 1 ? {} : { opacity: Number(opacity.toPrecision(12)) }),
        ...(x === 0 ? {} : { x }),
        ...(y === 0 ? {} : { y }),
        ...(hidden ? { hidden } : {}),
        ...(own.align === null ? {} : { align: own.align }),
        ...(own.panel === 'down' ? { panel: own.panel } : {}),
        ...(own.written ? {} : { written: false }),
      }
      return [id, element]
    }),
  )
}

/** Fasiten for nøkkelbildet, med alle elementene på siden. `idOf` gir id-en på den sliden som prøves. */
function expected(built: KeyframesDeck, page: KeyframedPage, index: number, idOf = (id: ElementId) => id): Map<ElementId, ExpectedElement> {
  const row = EXPECTED_KEYFRAMES[page][index] as Record<string, ExpectedElement>
  return new Map(Object.entries(built.elements[page]).map(([name, id]) => [idOf(id), row[name] ?? {}]))
}

describe('testpresentasjonen for nøkkelbilder', () => {
  it('lagres og lastes inn uendret', () => {
    const { deck } = buildKeyframesDeck()
    expect(unwrap(migratePresentation(asJson(deck))).slides).toEqual(asJson(deck.slides))
    const pages = deckPages(deck, { shareUrl: null })
    expect(pages).toHaveLength(KEYFRAMES_DECK_PAGES.references)
    expect(pages.filter((page) => page.kind !== 'authored-slide')).toHaveLength(1)
  })

  it('kommandoene godtar hver sekvens og lagrer den slik den står, uten å begrense tallene', () => {
    const { deck } = buildKeyframesDeck()
    for (const page of PAGES) {
      const { id: slideId, keyframes } = slideOn(deck, page)
      const empty = unwrap(setKeyframes(deck, { slideId, keyframes: [] }))
      expect(slideOn(empty, page)).not.toHaveProperty('keyframes')
      expect(slideOn(unwrap(setKeyframes(empty, { slideId, keyframes: keyframes! })), page).keyframes, page).toEqual(keyframes)
    }
  })

  it.each(TITLED_CARD_STYLES)('hvert nøkkelbilde ser ut som i fasiten, lest alene, med korttittel «%s»', (style) => {
    const built = buildKeyframesDeck(style)
    for (const page of PAGES) {
      const slide = slideOn(built.deck, page)
      expect(keyframeCount(slide), page).toBe(EXPECTED_KEYFRAMES[page].length)
      // Bakfra, så et nøkkelbilde ikke kan hente noe fra det foregående.
      for (let index = keyframeCount(slide) - 1; index >= 0; index--) {
        expect(drawn(built.deck, slide, index), `${page}, nøkkelbilde ${index + 1}`).toEqual(expected(built, page, index))
      }
    }
  })

  it('en endring av bare y på bildet i nøkkelbilde 4 lar alt annet stå urørt', () => {
    const { deck, elements } = buildKeyframesDeck()
    const slide = slideOn(deck, 'reference')
    const image = elements.reference.image
    const changed = unwrap(
      setElementValues(deck, { slideId: slide.id, keyframeId: slide.keyframes![3].id, elements: { [image]: { y: 25 } }, scope: 'this' }),
    )
    const want = asJson(deck)
    const keyframe = slideOn(want, 'reference').keyframes![3]
    keyframe.elements = { ...keyframe.elements, [image]: { y: 25 } }
    expect({ ...asJson(changed), updatedAt: null }).toEqual({ ...want, updatedAt: null })
  })

  it('en duplisert slide har samme sekvens og ingen felles id-er', () => {
    const built = buildKeyframesDeck()
    const at = KEYFRAMES_DECK_PAGES.opacity - 1
    const deck = unwrap(duplicateSlide(built.deck, built.slideIds.opacity))
    const [original, copy] = [deck.slides[at], deck.slides[at + 1]] as KeyframedSlide[]
    expect(original).toEqual(built.deck.slides[at])
    // Kopien har elementene i samme rekkefølge.
    const before = slideElements(original).map(({ id }) => id)
    const after = slideElements(copy).map(({ id }) => id)
    const idOf = (id: ElementId) => after[before.indexOf(id)]
    for (const index of EXPECTED_KEYFRAMES.opacity.keys()) {
      expect(drawn(deck, copy, index), `nøkkelbilde ${index + 1}`).toEqual(expected(built, 'opacity', index, idOf))
    }
    const own = (keyframes: readonly Keyframe[]) => keyframes.flatMap(({ id, elements }) => [id, ...Object.keys(elements ?? {})])
    expect(own(copy.keyframes!).filter((id) => own(original.keyframes!).includes(id))).toEqual([])
  })

  it('kortet ser likt ut når søskenet slettes og gruppen over det forsvinner', () => {
    const built = buildKeyframesDeck()
    const slide = slideOn(built.deck, 'opacity')
    const { group, card, sibling } = built.elements.opacity
    if (slide.kind !== 'content') throw new Error('Forventet en innholdsslide')
    const zone = collectLeaves(slide.root).find((leaf) => leaf.content?.id === sibling)!
    const deleted = unwrap(deleteLayoutNode(built.deck, { slideId: slide.id, nodeId: zone.id, contentDisposition: 'delete' })).presentation
    const { keyframes } = slideOn(reconcileKeyframes(built.deck, deleted), 'opacity')
    // Produktene og summen fra «Strukturendringer»; kortets egen varighet og kant består.
    expect(keyframes!.map(({ elements }) => elements?.[card])).toEqual([
      undefined,
      { opacity: 0.25, motion: { durationMs: 800 } },
      { opacity: 0.175 },
      { x: 50 },
      { x: 'left' },
    ])
    for (const { elements } of keyframes!) {
      expect(Object.keys(elements ?? {}).filter((id) => id === group || id.startsWith(sibling))).toEqual([])
    }
  })
})

describe('eldre presentasjoner', () => {
  it('trinnene som nøkkelbilder viser det samme som trinnene, i hver posisjon', () => {
    const built = buildStepsDeck()
    const { slides } = built.deck
    expect(slides.filter((slide) => 'presentationSteps' in slide)).toEqual([])
    for (const { page, step, stepCount, opacity } of expectedPositions(built)) {
      const slide = slides[page - 1]
      if (!slide) continue // den avledede referansesiden
      expect(slideKeyframes(slide), `side ${page}`).toHaveLength(stepCount === 0 ? 0 : stepCount + 1)
      if (stepCount === 0) continue
      const states = drawn(built.deck, slide as KeyframedSlide, step)
      for (const [id, factor] of Object.entries(opacity)) {
        const where = `side ${page}, trinn ${step}`
        expect(states.get(id), where).toEqual({ ...(factor === 1 ? {} : { opacity: factor }), ...(factor === 0 ? { hidden: true } : {}) })
      }
    }
  })

  it('dekket ytelsen måles på, er et v31-dokument som lastes inn med alle tilstandene', () => {
    const { slides } = unwrap(migratePresentation(buildPerfDeck()))
    expect(slides).toHaveLength(PERF_PAGES)
    expect(slides.map(keyframeCount).filter((count) => count > 0)).toEqual([PERF_STATES])
    expect(keyframeCount(slides[PERF_STATES_PAGE - 1])).toBe(PERF_STATES)
  })
})
