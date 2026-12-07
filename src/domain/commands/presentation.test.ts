import { describe, expect, it } from 'vitest'
import { createImage, createTitledCard } from '../content'
import { createLeaf, createSplit } from '../layout'
import { createPresentation, createSlide } from '../presentation'
import { TRANSITION_DEFAULT_MS, TRANSITION_MAX_MS, TRANSITION_MIN_MS } from '../transitions'
import { contentAt, sectionAt } from '../testDecks'
import type { ContentSlide, Presentation, StepAction } from '../types'
import {
  deletePresentationStep,
  duplicatePresentationStep,
  insertPresentationStep,
  movePresentationStep,
  setDeckTransition,
  setPresentationStepActions,
  setPresentationSteps,
  setSectionTransition,
  setSlideTransition,
  setStepInitialVisibility,
} from './presentation'

function unwrap<T>(result: { ok: boolean; value?: T; error?: unknown }): T {
  if (!result.ok || result.value === undefined) throw new Error(`Forventet ok, fikk ${JSON.stringify(result.error)}`)
  return result.value
}

function deck() {
  const a = createTitledCard('A')
  const b = createImage()
  const group = createSplit('x', [1, 1], [createLeaf(a), createLeaf(b)])
  const base = createPresentation({ title: 'Kommandoer' })
  const slide = createSlide({ hasTitle: true, root: group })
  const presentation: Presentation = { ...base, slides: [base.slides[0], slide] }
  return { presentation, slideId: slide.id, a: a.id, b: b.id, group: group.id, sectionId: base.slides[0].id }
}

const reveal = (...targets: string[]): StepAction => ({ kind: 'reveal', targets })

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

describe('presentasjonstrinn', () => {
  it('erstatter hele sekvensen, gir nye trinn id, og en tom liste fjerner trinnene', () => {
    const { presentation, slideId, a, b } = deck()
    const set = unwrap(
      setPresentationSteps(presentation, {
        slideId,
        steps: [{ id: 'kept', actions: [{ ...reveal(a), durationMs: 150 }] }, { actions: [{ kind: 'highlight', targets: [b], dimOpacity: 0.3 }] }],
      }),
    )
    const steps = contentAt(set, 1).presentationSteps!.steps
    expect(steps[0]).toEqual({ id: 'kept', actions: [reveal(a)] })
    expect(steps[1].id).toMatch(/^st_/)
    expect(steps[1].actions).toEqual([{ kind: 'highlight', targets: [b] }])
    expect('presentationSteps' in contentAt(unwrap(setPresentationSteps(set, { slideId, steps: [] })), 1)).toBe(false)
  })

  it('avviser med kode og plassering, og bare på innholdsslides', () => {
    const { presentation, slideId, a, sectionId } = deck()
    const refused = setPresentationSteps(presentation, { slideId, steps: [{ actions: [reveal(a)] }, { actions: [reveal(a), { kind: 'hide', targets: [a] }] }] })
    expect(refused.ok ? null : refused.error).toMatchObject({ code: 'INVALID_STEPS', details: { slideId, stepIndex: 1, actionIndex: 1, targetId: a } })
    const section = setPresentationSteps(presentation, { slideId: sectionId, steps: [{ actions: [reveal(a)] }] })
    expect(section.ok ? null : section.error.code).toBe('NOT_A_CONTENT_SLIDE')
  })

  it.each([0.304, 0.096, 0.904])('avviser nedtoning %s utenfor stigen i stedet for å runde den', (dimOpacity) => {
    const { presentation, slideId, a } = deck()
    const result = setPresentationSteps(presentation, { slideId, steps: [{ actions: [{ kind: 'highlight', targets: [a], dimOpacity }] }] })
    expect(result.ok ? null : result.error.code).toBe('INVALID_STEPS')
  })

  it('legger til, dupliserer, flytter, endrer og sletter enkelttrinn', () => {
    const { presentation, slideId, a, b, group } = deck()
    let current = unwrap(insertPresentationStep(presentation, { slideId, actions: [reveal(a)], id: 'one' }))
    current = unwrap(insertPresentationStep(current, { slideId, index: 0, actions: [reveal(b)], id: 'zero' }))
    current = unwrap(duplicatePresentationStep(current, { slideId, stepId: 'one' }))
    const ids = () => contentAt(current, 1).presentationSteps!.steps.map((step) => step.id)
    expect(ids().slice(0, 2)).toEqual(['zero', 'one'])
    const copy = ids()[2]
    expect(contentAt(current, 1).presentationSteps!.steps[2].actions).toEqual([reveal(a)])
    current = unwrap(movePresentationStep(current, { slideId, stepId: copy, index: 0 }))
    expect(ids()).toEqual([copy, 'zero', 'one'])
    current = unwrap(setPresentationStepActions(current, { slideId, stepId: 'one', actions: [{ kind: 'hide', targets: [group] }] }))
    expect(contentAt(current, 1).presentationSteps!.steps[2].actions).toEqual([{ kind: 'hide', targets: [group] }])
    current = unwrap(deletePresentationStep(current, { slideId, stepId: copy }))
    expect(ids()).toEqual(['zero', 'one'])

    const missing = deletePresentationStep(current, { slideId, stepId: 'borte' })
    expect(missing.ok ? null : missing.error.code).toBe('STEP_NOT_FOUND')
    const outside = movePresentationStep(current, { slideId, stepId: 'one', index: 5 })
    expect(outside.ok ? null : outside.error.code).toBe('INVALID_ARGUMENT')
  })

  it('setter og fjerner overstyring av utgangstilstanden, og beholder den når sekvensen byttes', () => {
    const { presentation, slideId, a, b } = deck()
    const none = setStepInitialVisibility(presentation, { slideId, targetId: a, visibility: 'visible' })
    expect(none.ok ? null : none.error.code).toBe('INVALID_STEPS')

    let current = unwrap(setPresentationSteps(presentation, { slideId, steps: [{ id: 's', actions: [reveal(a)] }] }))
    current = unwrap(setStepInitialVisibility(current, { slideId, targetId: a, visibility: 'visible' }))
    expect(contentAt(current, 1).presentationSteps!.initialVisibility).toEqual({ [a]: 'visible' })
    current = unwrap(setPresentationSteps(current, { slideId, steps: [{ id: 's', actions: [reveal(a, b)] }] }))
    expect(contentAt(current, 1).presentationSteps!.initialVisibility).toEqual({ [a]: 'visible' })
    current = unwrap(setStepInitialVisibility(current, { slideId, targetId: a, visibility: null }))
    expect('initialVisibility' in contentAt(current, 1).presentationSteps!).toBe(false)

    const unknown = setStepInitialVisibility(current, { slideId, targetId: 'ukjent', visibility: 'hidden' })
    expect(unknown.ok ? null : unknown.error.code).toBe('INVALID_STEPS')
  })

  it('avviser en utgangstilstand uten trinn i stedet for å glemme den stille', () => {
    const { presentation, slideId, a } = deck()
    for (const targetId of [a, 'ukjent']) {
      const result = setPresentationSteps(presentation, { slideId, steps: [], initialVisibility: { [targetId]: 'hidden' } })
      expect(result.ok ? null : result.error).toMatchObject({ code: 'INVALID_STEPS', details: { slideId } })
    }
    // Tom liste uten overstyringer, eller med `null`/`{}`, fjerner bare trinnene.
    const set = unwrap(setPresentationSteps(presentation, { slideId, steps: [{ actions: [reveal(a)] }], initialVisibility: { [a]: 'visible' } }))
    for (const initialVisibility of [undefined, null, {}]) {
      expect('presentationSteps' in contentAt(unwrap(setPresentationSteps(set, { slideId, steps: [], initialVisibility })), 1)).toBe(false)
    }
  })

  it('svarer med samme dokument når sekvensen er den samme', () => {
    const { presentation, slideId, a } = deck()
    const set = unwrap(setPresentationSteps(presentation, { slideId, steps: [{ id: 's', actions: [reveal(a)] }] }))
    expect(unwrap(setPresentationSteps(set, { slideId, steps: [{ id: 's', actions: [{ ...reveal(a), durationMs: 150 }] }] }))).toBe(set)
  })

  it('endrer aldri sonetreet', () => {
    const { presentation, slideId, a } = deck()
    const set = unwrap(setPresentationSteps(presentation, { slideId, steps: [{ actions: [reveal(a)] }] }))
    expect((contentAt(set, 1) as ContentSlide).root).toBe(contentAt(presentation, 1).root)
  })
})
