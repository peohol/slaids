/**
 * Skjema v34: slides som begynner av seg selv (§ 24.3).
 *
 * Et eldre dokument leses uendret, ugyldige valg repareres i stedet for å gjøre
 * dokumentet uåpnelig, og valgene overlever lagring og deling.
 */

import { describe, expect, it } from 'vitest'
import { migratePresentation } from './migrations'
import { deckPages } from './pages'
import { createInteractiveSlide, createPresentation, createSection, createSlide } from './presentation'
import { CURRENT_SCHEMA_VERSION } from './schema'
import { buildSharedSnapshot, parseSharedSnapshot } from './sharing'
import { automaticStarts, slidesWaitingForClick } from './slideStart'
import type { Presentation } from './types'

function unwrap<T>(result: { ok: boolean; value?: T; error?: unknown }): T {
  if (!result.ok || result.value === undefined) throw new Error(`Forventet ok, fikk ${JSON.stringify(result.error)}`)
  return result.value
}

const asJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** Presentasjonen går av seg selv etter 5 s, men side 3 venter på et trykk og side 4 kommer straks. */
function deck(): Presentation {
  const base = createPresentation({ title: 'v34' })
  return {
    ...base,
    slideStart: { kind: 'auto', waitMs: 5000 },
    slides: [
      base.slides[0],
      createSlide(),
      { ...createSection({ title: 'Del' }), start: { kind: 'click' } },
      { ...createInteractiveSlide({ name: 'App', fileName: 'app.html', html: '<p>x</p>' }), start: { kind: 'auto', waitMs: 0 } },
    ],
  }
}

describe('skjema v34', () => {
  it('er gjeldende versjon', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(34)
  })

  it('leser et v33-dokument uendret: hver slide venter på et trykk', () => {
    const old = { ...asJson(createPresentation({ title: 'Gammel' })), schemaVersion: 33 }
    const read = unwrap(migratePresentation(asJson(old)))
    expect(asJson(read)).toEqual({ ...old, schemaVersion: 34 })
    expect(automaticStarts(read, deckPages(read)).size).toBe(0)
  })

  it('lagrer og leser valgene tilbake uendret', () => {
    const stored = deck()
    expect(unwrap(migratePresentation(asJson(stored)))).toEqual(stored)
  })

  it('reparerer ugyldige valg til arv eller nærmeste lovlige verdi', () => {
    const raw = asJson(deck()) as unknown as { slideStart: unknown; slides: Record<string, unknown>[] }
    raw.slideStart = { kind: 'snart' }
    raw.slides[1].start = { kind: 'auto', waitMs: -40 }
    raw.slides[2].start = { kind: 'click', waitMs: 40 }
    raw.slides[3].start = { kind: 'auto', waitMs: 9_000_000 }
    const read = unwrap(migratePresentation(raw))
    expect('slideStart' in read).toBe(false)
    expect(read.slides.slice(1).map(({ start }) => start)).toEqual([
      { kind: 'auto', waitMs: 0 },
      { kind: 'click' },
      { kind: 'auto', waitMs: 600_000 },
    ])
  })

  it('følger med i det delte øyeblikksbildet, og QR-siden følger presentasjonen', () => {
    const shared = unwrap(parseSharedSnapshot(asJson(buildSharedSnapshot(deck()))))
    expect(shared.slideStart).toEqual({ kind: 'auto', waitMs: 5000 })
    const pages = deckPages(shared, { shareUrl: 'https://slaids.no/s/abc' })
    const starts = automaticStarts(shared, pages)
    expect(pages.slice(1).map(({ id }) => starts.get(id) ?? null)).toEqual([5000, null, 0, 5000])
  })

  it('sier hvilke slides som har nøkkelbilder som venter på et trykk', () => {
    const base = deck()
    const auto = { id: 'b', entry: { start: 'auto' as const } }
    const slides = [
      base.slides[0],
      // Det første nøkkelbildet kommer med sliden, så starten på det betyr ingenting.
      { ...createSlide(), keyframes: [{ id: 'a' }, auto] },
      { ...createSlide(), keyframes: [{ id: 'a' }, auto, { id: 'c' }] },
      createSlide(),
    ] as Presentation['slides']
    expect(slidesWaitingForClick({ slides })).toEqual([3])
  })
})
