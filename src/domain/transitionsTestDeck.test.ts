/**
 * Testpresentasjonen for overganger (`e2e/stepsDeck.ts`) mot domenet (§ 24.1 B):
 * det nettlesertestene forventer, er det domenet regner ut. At trinnene i den
 * leses som de riktige nøkkelbildene, prøves i `keyframesTestDeck.test.ts`.
 */

import { describe, expect, it } from 'vitest'
import { EXPECTED_TRANSITION_INTO, STEPS_DECK_PAGES, buildStepsDeck } from '../../e2e/stepsDeck'
import { deckPages } from './pages'
import { resolveSlideTransition } from './transitions'

describe('testpresentasjonen for overganger', () => {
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
})
