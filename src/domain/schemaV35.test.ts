/**
 * Skjema v35: overganger mellom slides på over to sekunder (§ 24.1 A).
 *
 * Formatet er det samme, men en eldre app kortet en lengre varighet til to
 * sekunder ved innlasting. Versjonen gjør at den avviser dokumentet i stedet.
 */

import { describe, expect, it } from 'vitest'
import { migratePresentation } from './migrations'
import { createPresentation, createSlide } from './presentation'
import { CURRENT_SCHEMA_VERSION } from './schema'
import { buildSharedSnapshot, parseSharedSnapshot } from './sharing'
import type { Presentation } from './types'

const asJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** Lange overganger på alle tre nivåene. */
function deck(): Presentation {
  const base = createPresentation({ title: 'v35' })
  return {
    ...base,
    transition: { kind: 'crossfade', durationMs: 5000 },
    slides: [
      { ...base.slides[0], sectionTransition: { kind: 'fade-through', durationMs: 2001 } },
      { ...createSlide(), transition: { kind: 'crossfade', durationMs: 10_000 } },
    ],
  }
}

describe('skjema v35', () => {
  it('er gjeldende versjon, og dokumenter lagres med den', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(35)
    expect(deck().schemaVersion).toBe(35)
  })

  it('leser varigheter over to sekunder uendret, også i en delt presentasjon', () => {
    const stored = deck()
    expect(migratePresentation(asJson(stored))).toEqual({ ok: true, value: stored })
    const shared = parseSharedSnapshot(asJson(buildSharedSnapshot(stored)))
    expect(shared.ok && [shared.value.transition, shared.value.slides[1].transition]).toEqual([
      { kind: 'crossfade', durationMs: 5000 },
      { kind: 'crossfade', durationMs: 10_000 },
    ])
  })

  it('endrer bare versjonsnummeret i et v34-dokument', () => {
    const old = { ...asJson(deck()), transition: { kind: 'crossfade', durationMs: 2000 }, schemaVersion: 34 }
    const read = migratePresentation(asJson(old))
    expect(read.ok && asJson(read.value)).toEqual({ ...old, schemaVersion: 35 })
  })

  it('åpnes ikke av en app som er én versjon eldre enn dokumentet', () => {
    const newer = migratePresentation({ ...asJson(deck()), schemaVersion: CURRENT_SCHEMA_VERSION + 1 })
    expect(newer.ok ? null : newer.error.message).toMatch(/nyere format/)
  })
})
