import { describe, expect, it } from 'vitest'
import { createPresentation, createSlide } from '../presentation'
import { TRANSITION_DEFAULT_MS, TRANSITION_MAX_MS, TRANSITION_MIN_MS } from '../transitions'
import { contentAt, sectionAt } from '../testDecks'
import type { Presentation } from '../types'
import { setDeckTransition, setSectionTransition, setSlideTransition } from './presentation'

function unwrap<T>(result: { ok: boolean; value?: T; error?: unknown }): T {
  if (!result.ok || result.value === undefined) throw new Error(`Forventet ok, fikk ${JSON.stringify(result.error)}`)
  return result.value
}

function deck() {
  const base = createPresentation({ title: 'Kommandoer' })
  const slide = createSlide({ hasTitle: true })
  const presentation: Presentation = { ...base, slides: [base.slides[0], slide] }
  return { presentation, slideId: slide.id, sectionId: base.slides[0].id }
}

describe('overganger', () => {
  it('lagrer bare det som avviker fra standard, og null går tilbake til arv', () => {
    const { presentation, slideId, sectionId } = deck()
    const withSlide = unwrap(setSlideTransition(presentation, slideId, { kind: 'crossfade', durationMs: TRANSITION_DEFAULT_MS.crossfade }))
    expect(contentAt(withSlide, 1).transition).toEqual({ kind: 'crossfade' })
    const longer = unwrap(setSlideTransition(withSlide, slideId, { kind: 'fade-through', durationMs: 800 }))
    expect(contentAt(longer, 1).transition).toEqual({ kind: 'fade-through', durationMs: 800 })
    expect('transition' in contentAt(unwrap(setSlideTransition(longer, slideId, null)), 1)).toBe(false)

    const section = unwrap(setSectionTransition(presentation, sectionId, { kind: 'none' }))
    expect(sectionAt(section, 0).sectionTransition).toEqual({ kind: 'none' })
    expect('sectionTransition' in sectionAt(unwrap(setSectionTransition(section, sectionId, null)), 0)).toBe(false)
  })

  it('lagrer «ingen» på dekket som fravær, men som ekte overstyring på en slide', () => {
    const { presentation, slideId } = deck()
    const crossfade = unwrap(setDeckTransition(presentation, { kind: 'crossfade' }))
    expect(crossfade.transition).toEqual({ kind: 'crossfade' })
    expect('transition' in unwrap(setDeckTransition(crossfade, { kind: 'none' }))).toBe(false)
    expect('transition' in unwrap(setDeckTransition(crossfade, null))).toBe(false)
    expect(contentAt(unwrap(setSlideTransition(crossfade, slideId, { kind: 'none' })), 1).transition).toEqual({ kind: 'none' })
  })

  it('svarer med samme dokument når ingenting endres', () => {
    const { presentation, slideId } = deck()
    expect(unwrap(setDeckTransition(presentation, null))).toBe(presentation)
    expect(unwrap(setSlideTransition(presentation, slideId, null))).toBe(presentation)
  })

  it.each([
    [{ kind: 'crossfade', durationMs: TRANSITION_MIN_MS - 1 }],
    [{ kind: 'crossfade', durationMs: TRANSITION_MAX_MS + 1 }],
    [{ kind: 'fade-through', durationMs: 250.5 }],
    [{ kind: 'none', durationMs: 300 }],
    [{ kind: 'zoom' }],
  ])('avviser %j', (transition) => {
    const { presentation, slideId } = deck()
    const result = setSlideTransition(presentation, slideId, transition as never)
    expect(result.ok ? null : result.error.code).toBe('INVALID_TRANSITION')
  })

  it('krever en inndeling for inndelingens overgang', () => {
    const { presentation, slideId } = deck()
    const result = setSectionTransition(presentation, slideId, { kind: 'crossfade' })
    expect(result.ok ? null : result.error.code).toBe('NOT_A_SECTION_SLIDE')
    const missing = setSlideTransition(presentation, 'finnes-ikke', { kind: 'crossfade' })
    expect(missing.ok ? null : missing.error.code).toBe('SLIDE_NOT_FOUND')
  })
})
