/**
 * Skjema v31: overganger og presentasjonstrinn (§ 24.1 A).
 *
 * Det som er verdt å feste: et eldre dokument leses uendret (momentane skift,
 * ingen trinn), ugyldige overgangsinnstillinger repareres til arv i stedet for
 * å gjøre dokumentet uåpnelig, trinn som peker på noe som ikke finnes ryddes ved
 * innlasting, og alt sammen overlever lagring og deling.
 */

import { describe, expect, it } from 'vitest'
import { createTitledCard } from './content'
import { createLeaf, createSplit } from './layout'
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
  const card = createTitledCard('Kort')
  const group = createSplit('x', [1, 1], [createLeaf(card), createLeaf()])
  const slide: ContentSlide = {
    ...createSlide({ hasTitle: true, root: group }),
    transition: { kind: 'fade-through', durationMs: 600 },
    presentationSteps: {
      steps: [{ id: 'st_1', actions: [{ kind: 'reveal', targets: [group.id] }, { kind: 'highlight', targets: [card.id], dimOpacity: 0.5 }] }],
      initialVisibility: { [card.id]: 'hidden' },
    },
  }
  const base = createPresentation({ title: 'v31' })
  const section: SectionSlide = { ...(base.slides[0] as SectionSlide), sectionTransition: { kind: 'crossfade' } }
  const deck: Presentation = { ...base, transition: { kind: 'crossfade', durationMs: 300 }, slides: [section, slide] }
  return { deck, card, group }
}

describe('skjema v31', () => {
  it('er gjeldende versjon', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(31)
  })

  it('leser et v30-dokument uendret: ingen overganger og ingen trinn', () => {
    const old = { ...stored(createPresentation({ title: 'Gammel' })), schemaVersion: 30 }
    const read = unwrap(migratePresentation(old))
    expect(read.schemaVersion).toBe(31)
    expect('transition' in read).toBe(false)
    for (const slide of read.slides) {
      expect('transition' in slide).toBe(false)
      expect('presentationSteps' in slide).toBe(false)
    }
    const { schemaVersion: _a, ...before } = old
    const { schemaVersion: _b, ...after } = stored(read)
    expect(after).toEqual(before)
  })

  it('lagrer og leser tilbake overganger og trinn uendret', () => {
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
    expect((read.slides[0] as SectionSlide).sectionTransition).toEqual({ kind: 'crossfade', durationMs: 2000 })
    expect(read.slides[1].transition).toEqual({ kind: 'none' })
  })

  it('rydder trinn som peker på noe som ikke finnes, ved innlasting', () => {
    const { deck, card } = deckWithEverything()
    const raw = stored(deck) as { slides: { presentationSteps: { steps: { actions: { targets?: string[] }[] }[] } }[] }
    raw.slides[1].presentationSteps.steps[0].actions[0].targets = ['borte']
    const read = unwrap(migratePresentation(raw))
    expect((read.slides[1] as ContentSlide).presentationSteps).toEqual({
      steps: [{ id: 'st_1', actions: [{ kind: 'highlight', targets: [card.id], dimOpacity: 0.5 }] }],
      initialVisibility: { [card.id]: 'hidden' },
    })
  })

  it('avviser en sekvens med feil form i stedet for å kaste den stille', () => {
    const { deck } = deckWithEverything()
    const raw = stored(deck) as { slides: { presentationSteps: unknown }[] }
    raw.slides[1].presentationSteps = { steps: [{ id: 'x', actions: [{ kind: 'spin', targets: [] }] }] }
    const read = migratePresentation(raw)
    expect(read.ok).toBe(false)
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
