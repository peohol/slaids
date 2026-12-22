/**
 * Skjema v33: presentasjonstrinnene er nøkkelbilder (§ 24.2 L).
 *
 * Omregningen selv prøves i `keyframes/legacySteps.test.ts`. Her: at alle
 * slides i et dokument får den, også de parkerte og de i en delt presentasjon,
 * at ingenting annet skrives om, og at en eldre app ikke åpner resultatet.
 * Lagring, sikkerhetskopi og nødkopi prøves i `state/keyframePaths.test.ts`.
 */

import { describe, expect, it } from 'vitest'
import { keyframeTestDeck, testSlideOf, withLegacySteps } from './keyframes/testSlide'
import { migratePresentation } from './migrations'
import { CURRENT_SCHEMA_VERSION } from './schema'
import { buildSharedSnapshot, parseSharedSnapshot } from './sharing'
import type { Presentation } from './types'

function unwrap<T>(result: { ok: boolean; value?: T; error?: unknown }): T {
  if (!result.ok || result.value === undefined) throw new Error(`Forventet ok, fikk ${JSON.stringify(result.error)}`)
  return result.value
}

const asJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

describe('skjema v33', () => {
  it('er gjeldende versjon', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(33)
  })

  it.each([31, 32])('gjør om trinnene i et v%i-dokument, også på parkerte slides, og rører ikke resten', (schemaVersion) => {
    const { deck, slide, a } = keyframeTestDeck()
    const parked = keyframeTestDeck()
    const plain = keyframeTestDeck().slide
    const old = {
      ...asJson(deck),
      schemaVersion,
      slides: [deck.slides[0], withLegacySteps(slide, a.id), plain],
      sandboxSlides: [withLegacySteps(parked.slide, parked.b.id)],
    }
    const read = unwrap(migratePresentation(asJson(old)))
    expect(asJson(read)).toEqual({
      ...asJson(deck),
      schemaVersion: 33,
      slides: asJson([
        deck.slides[0],
        { ...slide, keyframes: [{ id: `${slide.id}#start`, elements: { [a.id]: { opacity: 0 } } }, { id: 's1', entry: { durationMs: 150 } }] },
        plain,
      ]),
      sandboxSlides: asJson([
        { ...parked.slide, keyframes: [{ id: `${parked.slide.id}#start`, elements: { [parked.b.id]: { opacity: 0 } } }, { id: 's1', entry: { durationMs: 150 } }] },
      ]),
    })
    // Det omregnede dokumentet leses uendret neste gang.
    expect(unwrap(migratePresentation(asJson(read)))).toEqual(read)
  })

  it('beholder nøkkelbildene på en slide som alt har dem', () => {
    const { deck, slide, a } = keyframeTestDeck([{ id: 'k1' }])
    for (const stored of [slide, withLegacySteps(slide, a.id)]) {
      const read = unwrap(migratePresentation(asJson({ ...deck, schemaVersion: 32, slides: [deck.slides[0], stored] })))
      expect(testSlideOf(read)).toEqual(asJson(slide))
    }
  })

  it('gjør om trinnene i en presentasjon som ble delt før overgangen', () => {
    const { deck, slide, a } = keyframeTestDeck()
    const shared = { ...asJson(buildSharedSnapshot(deck)), schemaVersion: 32, slides: [deck.slides[0], withLegacySteps(slide, a.id)] }
    expect(testSlideOf(unwrap(parseSharedSnapshot(asJson(shared))) as unknown as Presentation).keyframes).toEqual([
      { id: `${slide.id}#start`, elements: { [a.id]: { opacity: 0 } } },
      { id: 's1', entry: { durationMs: 150 } },
    ])
  })

  it('åpnes ikke av en eldre utgave, som ville fjernet det den ikke kjenner', () => {
    const { deck } = keyframeTestDeck()
    const newer = migratePresentation({ ...asJson(deck), schemaVersion: CURRENT_SCHEMA_VERSION + 1 })
    expect(newer.ok ? null : newer.error.message).toMatch(/nyere format/)
  })
})
