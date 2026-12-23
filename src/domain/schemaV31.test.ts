/**
 * Skjema v31: overganger mellom slides (§ 24.1 A).
 *
 * Det som er verdt å feste: et eldre dokument leses uendret (momentane skift),
 * ugyldige overgangsinnstillinger repareres til arv i stedet for å gjøre
 * dokumentet uåpnelig, og alt sammen overlever lagring og deling. Trinnene som
 * kom i samme versjon, prøves i `schemaV33.test.ts`.
 */

import { describe, expect, it } from 'vitest'
import { migratePresentation } from './migrations'
import { createPresentation, createSlide } from './presentation'
import { CURRENT_SCHEMA_VERSION } from './schema'
import { buildSharedSnapshot, parseSharedSnapshot } from './sharing'
import type { ContentSlide, Presentation, SectionSlide } from './types'

function unwrap<T>(result: { ok: boolean; value?: T; error?: unknown }): T {
  if (!result.ok || result.value === undefined) throw new Error(`Forventet ok, fikk ${JSON.stringify(result.error)}`)
  return result.value
}

function stored(deck: Presentation): Record<string, unknown> {
  return JSON.parse(JSON.stringify(deck)) as Record<string, unknown>
}

function deckWithEverything() {
  const slide: ContentSlide = { ...createSlide({ hasTitle: true }), transition: { kind: 'fade-through', durationMs: 600 } }
  const base = createPresentation({ title: 'v31' })
  const section: SectionSlide = { ...(base.slides[0] as SectionSlide), sectionTransition: { kind: 'crossfade' } }
  const deck: Presentation = { ...base, transition: { kind: 'crossfade', durationMs: 300 }, slides: [section, slide] }
  return { deck }
}

describe('skjema v31', () => {
  it('leser et v30-dokument uendret: ingen overganger', () => {
    const old = { ...stored(createPresentation({ title: 'Gammel' })), schemaVersion: 30 }
    const read = unwrap(migratePresentation(old))
    expect(read.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect('transition' in read).toBe(false)
    for (const slide of read.slides) {
      expect('transition' in slide).toBe(false)
    }
    const { schemaVersion: _a, ...before } = old
    const { schemaVersion: _b, ...after } = stored(read)
    expect(after).toEqual(before)
  })

  it('lagrer og leser tilbake overganger uendret', () => {
    const { deck } = deckWithEverything()
    expect(unwrap(migratePresentation(stored(deck)))).toEqual(deck)
  })

  it('reparerer ugyldige overgangsinnstillinger til arv eller nærmeste lovlige verdi', () => {
    const { deck } = deckWithEverything()
    const raw = stored(deck) as { transition: unknown; slides: Record<string, unknown>[] }
    raw.transition = { kind: 'zoom' }
    raw.slides[0].sectionTransition = { kind: 'crossfade', durationMs: 99999 }
    raw.slides[1].transition = { kind: 'none', durationMs: 200 }
    const read = unwrap(migratePresentation(raw))
    expect('transition' in read).toBe(false)
    expect((read.slides[0] as SectionSlide).sectionTransition).toEqual({ kind: 'crossfade', durationMs: 10_000 })
    expect(read.slides[1].transition).toEqual({ kind: 'none' })
  })

  it('følger med i det delte øyeblikksbildet og leses likt tilbake', () => {
    const { deck } = deckWithEverything()
    const snapshot = buildSharedSnapshot(deck)
    expect(snapshot.transition).toEqual(deck.transition)
    const parsed = unwrap(parseSharedSnapshot(JSON.parse(JSON.stringify(snapshot))))
    expect(parsed.transition).toEqual(deck.transition)
    expect(parsed.slides).toEqual(deck.slides)
  })
})
