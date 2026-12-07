/**
 * Testpresentasjonen for overganger og presentasjonstrinn (`e2e/stepsDeck.ts`)
 * mot domenet (§ 24.1): det nettlesertestene forventer, er det domenet regner
 * ut. Forventningene er skrevet for hånd fra reglene, så en avvikende regel i
 * domenet fanges her før den blir en uforklarlig feil i nettleseren.
 */

import { describe, expect, it } from 'vitest'
import {
  EXPECTED_TRANSITION_INTO,
  STEPS_DECK_PAGES,
  buildStepsDeck,
  expectedPositions,
  type ElementShown,
} from '../../e2e/stepsDeck'
import { duplicateSlide } from './commands'
import { migratePresentation } from './migrations'
import { deckPages } from './pages'
import { stepCount, stepStateAt, type ElementStepState } from './presentationSteps'
import { resolveSlideTransition } from './transitions'
import type { ContentSlide, Slide } from './types'

const shown = (state: ElementStepState): ElementShown =>
  !state.visible ? 'hidden' : state.focused ? 'focused' : state.dimmed ? 'dimmed' : 'visible'

describe('testpresentasjonen for overganger og trinn', () => {
  it('valideres og lastes inn uendret', () => {
    const { deck } = buildStepsDeck()
    const loaded = migratePresentation(JSON.parse(JSON.stringify(deck)))
    expect(loaded.ok ? 'ok' : loaded.error).toBe('ok')
    if (!loaded.ok) return
    expect(loaded.value.slides).toEqual(JSON.parse(JSON.stringify(deck.slides)))
    expect(loaded.value.transition).toEqual({ kind: 'crossfade' })
  })

  it('domenet gir nøyaktig tilstanden nettlesertestene forventer, i hvert trinn på hver side', () => {
    const built = buildStepsDeck()
    const pages = deckPages(built.deck, { shareUrl: null })
    expect(pages).toHaveLength(STEPS_DECK_PAGES.references)
    for (const position of expectedPositions(built)) {
      const page = pages[position.page - 1]
      const slide: Slide | null = page.kind === 'authored-slide' ? page.slide : null
      expect(slide ? stepCount(slide) : 0, `antall trinn på side ${position.page}`).toBe(position.stepCount)
      if (!slide || position.stepCount === 0) continue
      const state = stepStateAt(slide, position.step)
      const actual = Object.fromEntries([...state].map(([id, each]) => [id, shown(each)]))
      const opacity = Object.fromEntries([...state].map(([id, each]) => [id, each.opacity]))
      const where = `side ${position.page}, trinn ${position.step}`
      expect(actual, where).toEqual(position.shown)
      expect(opacity, where).toEqual(position.opacity)
    }
  })

  it('overgangene arves fra rett nivå', () => {
    const built = buildStepsDeck()
    const pages = deckPages(built.deck, { shareUrl: null })
    // Innstillingen som gjelder; spilleren spiller den momentant inn til og ut fra en videoside.
    const video = new Set<number>([STEPS_DECK_PAGES.video, STEPS_DECK_PAGES.miniapp])
    for (let number = 2; number <= pages.length; number++) {
      const { transition, source } = resolveSlideTransition(built.deck, pages, number - 1)
      const expected = video.has(number) ? 'crossfade' : (EXPECTED_TRANSITION_INTO[number] ?? 'none')
      expect(transition.kind, `side ${number} (${source})`).toBe(expected)
    }
    const source = (number: number) => resolveSlideTransition(built.deck, pages, number - 1).source
    expect(source(STEPS_DECK_PAGES.inherits)).toBe('section')
    expect(source(STEPS_DECK_PAGES.ownCrossfade)).toBe('slide')
    expect(source(STEPS_DECK_PAGES.instant)).toBe('slide')
    expect(source(STEPS_DECK_PAGES.nested)).toBe('deck')
    expect(source(STEPS_DECK_PAGES.references)).toBe('deck')
  })

  it('en duplisert slide har trinn som bare peker på kopiene, og originalen er uendret', () => {
    const built = buildStepsDeck()
    const duplicated = duplicateSlide(built.deck, built.slideIds.nested)
    expect(duplicated.ok).toBe(true)
    if (!duplicated.ok) return
    const at = STEPS_DECK_PAGES.nested - 1
    const original = duplicated.value.slides[at] as ContentSlide
    const copy = duplicated.value.slides[at + 1] as ContentSlide
    expect(original).toEqual(built.deck.slides[at])
    const targets = copy.presentationSteps!.steps.flatMap((step) => step.actions.flatMap((action) => ('targets' in action ? action.targets : [])))
    expect(targets).toHaveLength(6)
    const old = new Set(Object.values(built.targets))
    for (const target of targets) expect(old.has(target)).toBe(false)
    const originalIds = new Set(original.presentationSteps!.steps.map((step) => step.id))
    for (const step of copy.presentationSteps!.steps) expect(originalIds.has(step.id)).toBe(false)
    // Og den samme sekvensen, trinn for trinn.
    for (let step = 0; step <= stepCount(original); step++) {
      const states = (slide: ContentSlide) => [...stepStateAt(slide, step).values()].map(shown)
      expect(states(copy), `trinn ${step}`).toEqual(states(original))
    }
  })
})
