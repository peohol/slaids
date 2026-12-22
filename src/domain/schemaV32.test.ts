/**
 * Skjema v32: nøkkelbilder (§ 24.2 A og L).
 *
 * Det som er verdt å feste: et eldre dokument leses uendret med trinnene sine,
 * nøkkelbildene overlever lagring og deling, det som peker på noe som ikke
 * finnes ryddes ved innlasting, og et dokument med ugyldige verdier avvises
 * med stedet feilen står i stedet for å bli lest uten.
 */

import { describe, expect, it } from 'vitest'
import { duplicatePresentationDocument } from './presentation'
import { migratePresentation } from './migrations'
import { CURRENT_SCHEMA_VERSION, validatePresentation } from './schema'
import { buildSharedSnapshot, parseSharedSnapshot } from './sharing'
import { keyframeTestDeck, testSlideOf } from './keyframes/testSlide'
import type { Keyframe } from './keyframes/types'
import type { Presentation, SectionSlide } from './types'

function unwrap<T>(result: { ok: boolean; value?: T; error?: unknown }): T {
  if (!result.ok || result.value === undefined) throw new Error(`Forventet ok, fikk ${JSON.stringify(result.error)}`)
  return result.value
}

const stored = (deck: Presentation) => JSON.parse(JSON.stringify(deck)) as Record<string, unknown>

/** Alt formatet kan holde, på en vanlig slide, forsiden og en parkert slide. */
function deckWithEverything() {
  const made = keyframeTestDeck()
  const { a, b, group } = made
  const keyframes: Keyframe[] = [
    { id: 'k1', elements: { [group.id]: { opacity: 0.35, x: 'right', y: 'top' }, [`${a.id}#title`]: { panel: 'down', align: 'right' } } },
    {
      id: 'k2',
      entry: { start: 'auto', waitMs: 500, durationMs: 0, easing: 'spring' },
      elements: {
        [b.id]: { x: -40, y: 12, motion: { durationMs: 900, easing: 'linear', delayMs: 50 } },
        '__title__#text': { written: false },
      },
    },
  ]
  const cover = { ...(made.deck.slides[0] as SectionSlide), keyframes: [{ id: 'f1', elements: { __section_title__: { y: 'bottom' } } }] } as SectionSlide
  const parked = { ...keyframeTestDeck([{ id: 'p1' }]).slide }
  const deck: Presentation = {
    ...made.deck,
    slides: [cover, { ...made.slide, keyframes }],
    sandboxSlides: [parked],
    keyframePresets: [{ id: 'h1', name: 'Dempet', elementClass: 'object', values: { opacity: 0.35, x: 0 } }],
  }
  return { ...made, deck, keyframes }
}

describe('skjema v32', () => {
  it('er gjeldende versjon', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(32)
  })

  it('leser et v31-dokument uendret, med trinnene der de står', () => {
    const { deck, slide, a } = keyframeTestDeck()
    const stepped = { ...slide, presentationSteps: { steps: [{ id: 's1', actions: [{ kind: 'reveal' as const, targets: [a.id] }] }] } }
    const old = { ...stored({ ...deck, slides: [deck.slides[0], stepped] }), schemaVersion: 31 }
    const read = unwrap(migratePresentation(old))
    expect(stored(read)).toEqual({ ...old, schemaVersion: 32 })
  })

  it('lagrer og leser tilbake alt uendret', () => {
    const { deck } = deckWithEverything()
    expect(unwrap(migratePresentation(stored(deck)))).toEqual(deck)
  })

  it('avvises av en eldre utgave: et nyere dokument leses aldri', () => {
    const { deck } = deckWithEverything()
    expect(migratePresentation({ ...stored(deck), schemaVersion: CURRENT_SCHEMA_VERSION + 1 }).ok).toBe(false)
  })

  it('rydder tilstander for elementer som ikke finnes, ved innlasting', () => {
    const { deck, a } = deckWithEverything()
    const raw = stored(deck) as { slides: { keyframes: Keyframe[] }[] }
    raw.slides[0].keyframes[0].elements = { [a.id]: { opacity: 0 } }
    raw.slides[1].keyframes = [{ id: 'k1', elements: { borte: { opacity: 0 }, [a.id]: { opacity: 0 } } }]
    const read = unwrap(migratePresentation(raw))
    expect((read.slides[0] as SectionSlide).keyframes).toEqual([{ id: 'f1' }])
    expect(testSlideOf(read).keyframes).toEqual([{ id: 'k1', elements: { [a.id]: { opacity: 0 } } }])
  })

  it('avviser ugyldige verdier, og sier hvor de står', () => {
    const { deck, a } = deckWithEverything()
    const issues = (keyframes: unknown, extra: object = {}) => {
      const raw = stored(deck) as { slides: object[] }
      raw.slides[1] = { ...raw.slides[1], keyframes, ...extra }
      return validatePresentation(raw).issues.map((issue) => issue.path)
    }
    expect(issues([{ id: 'k1', elements: { [a.id]: { opacity: 2 } } }])).toEqual([`slides.1.keyframes.0.elements.${a.id}`])
    expect(issues([{ id: 'k1', entry: { easing: 'bounce' } }])).toEqual(['slides.1.keyframes.0.entry.easing'])
    expect(issues([])).toEqual(['slides.1.keyframes'])
    expect(issues([{ id: 'k1' }], { presentationSteps: { steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [a.id] }] }] } })).toEqual(['slides.1.keyframes'])
  })

  it('avviser ugyldige hurtiginnstillinger', () => {
    const { deck } = deckWithEverything()
    const preset = deck.keyframePresets![0]
    expect(validatePresentation({ ...stored(deck), keyframePresets: [preset, preset] }).ok).toBe(false)
    expect(validatePresentation({ ...stored(deck), keyframePresets: [{ ...preset, values: { panel: 'up' } }] }).ok).toBe(false)
  })

  it('viser nøkkelbildene i en delt presentasjon, men ikke hurtiginnstillingene', () => {
    const { deck } = deckWithEverything()
    const snapshot = JSON.parse(JSON.stringify(buildSharedSnapshot(deck))) as object
    expect(snapshot).not.toHaveProperty('keyframePresets')
    expect(unwrap(parseSharedSnapshot(snapshot)).slides).toEqual(deck.slides)
  })

  it('følger med når hele presentasjonen dupliseres', () => {
    const { deck } = deckWithEverything()
    const { presentation: copy } = duplicatePresentationDocument(deck)
    expect(copy.keyframePresets).toEqual(deck.keyframePresets)
    expect(testSlideOf(copy).keyframes).toHaveLength(2)
    expect(unwrap(migratePresentation(stored(copy)))).toEqual(copy)
  })
})
