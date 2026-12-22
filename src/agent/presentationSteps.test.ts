/**
 * Overganger og presentasjonstrinn gjennom Agent Core (§ 24.1 J).
 *
 * Det som festes her, er at agentens vei er den samme som editorens: de samme
 * kommandoene skriver, de samme funksjonene leser, og det agenten får tilbake
 * er nok til å skrive neste kall uten å gjette – særlig at et elements mål er
 * innholdets id og ikke sonens node-id.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { setPresentationSteps, setSlideTransition } from '../domain/commands'
import { slidePoseAt } from '../domain/keyframes/pose'
import { describeStep, stepStateAt, stepWarnings } from '../domain/presentationSteps'
import { agentImage } from './image'
import type { SlidePreviewRequest } from './preview'
import {
  agentOperation,
  agentRefusal,
  closeTestDatabases,
  newAgentDeck,
  storedPresentation,
  testAgentContext,
  type NewDeck,
} from './testDeck'
import type { AgentContext } from './types'
import type { PresentationView, SlideInspection, ContentSlideInspection } from './operations/deck'
import type { SetPresentationStepsView } from './operations/steps'
import type { SetTransitionView } from './operations/transitions'
import type { SlidePreviewView } from './operations/preview'
import type { ValidationReport } from './operations/validation'

afterEach(closeTestDatabases)

/** En slide med en gruppe (venstre, to kort stablet) og et kort til høyre. */
interface StepDeck extends NewDeck {
  groupId: string
  /** Innholds-id-ene til kortene, i lesefølge: øverst til venstre, nederst til venstre, høyre. */
  cardIds: string[]
  /** Sonene kortene står i, i samme rekkefølge. */
  zoneIds: string[]
}

async function stepDeck(context: AgentContext): Promise<StepDeck> {
  const deck = await newAgentDeck(context, 'Trinndekk')
  const base = { presentationId: deck.presentationId, slideId: deck.slideId }
  const outer = await agentOperation<{ childNodeIds: string[] }>(context, 'split_zone', {
    ...base,
    nodeId: deck.rootNodeId,
    axis: 'x',
    weights: [1, 1],
  })
  const [left, right] = outer.childNodeIds
  const inner = await agentOperation<{ childNodeIds: string[] }>(context, 'split_zone', {
    ...base,
    nodeId: left,
    axis: 'y',
    weights: [1, 1],
  })
  const zoneIds = [...inner.childNodeIds, right]
  for (const [at, nodeId] of zoneIds.entries()) {
    await agentOperation(context, 'set_zone_card', {
      ...base,
      nodeId,
      kind: 'titled-card',
      title: [{ text: ['Mål', 'Metode', 'Resultat'][at] }],
    })
  }
  const inspected = await inspect(context, deck)
  const cardIds = zoneIds.map((nodeId) => inspected.zones.find((zone) => zone.nodeId === nodeId)!.stepTargetId!)
  return { ...deck, groupId: left, cardIds, zoneIds }
}

async function inspect(context: AgentContext, deck: NewDeck, step?: number): Promise<ContentSlideInspection> {
  const inspected = await agentOperation<SlideInspection>(context, 'inspect_slide', {
    presentationId: deck.presentationId,
    slideId: deck.slideId,
    ...(step === undefined ? {} : { step }),
  })
  if (inspected.kind !== 'content') throw new Error('Forventet en innholdsslide.')
  return inspected as ContentSlideInspection
}

describe('set_transition', () => {
  it('setter og fjerner overgang på alle tre nivåer, og inspect_slide viser arven', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const base = { presentationId: deck.presentationId }

    const before = await inspect(context, deck)
    expect(before.transition).toEqual({ own: null, effective: { kind: 'none', durationMs: 0, source: 'default' } })

    const onDeck = await agentOperation<SetTransitionView>(context, 'set_transition', {
      ...base,
      scope: 'deck',
      transition: { kind: 'crossfade' },
    })
    expect(onDeck.own).toEqual({ kind: 'crossfade', durationMs: 250 })
    expect((await inspect(context, deck)).transition.effective).toEqual({ kind: 'crossfade', durationMs: 250, source: 'deck' })

    await agentOperation(context, 'set_transition', {
      ...base,
      scope: 'section',
      slideId: deck.frontSlideId,
      transition: { kind: 'fade-through', durationMs: 600 },
    })
    expect((await inspect(context, deck)).transition.effective).toEqual({
      kind: 'fade-through',
      durationMs: 600,
      source: 'section',
      sectionId: deck.frontSlideId,
    })

    await agentOperation(context, 'set_transition', { ...base, scope: 'slide', slideId: deck.slideId, transition: { kind: 'none' } })
    expect((await inspect(context, deck)).transition).toEqual({
      own: { kind: 'none', durationMs: 0 },
      effective: { kind: 'none', durationMs: 0, source: 'slide' },
    })

    // Tilbake til arv, nivå for nivå.
    await agentOperation(context, 'set_transition', { ...base, scope: 'slide', slideId: deck.slideId, transition: null })
    await agentOperation(context, 'set_transition', { ...base, scope: 'section', slideId: deck.frontSlideId, transition: null })
    expect((await inspect(context, deck)).transition.effective.source).toBe('deck')
    await agentOperation(context, 'set_transition', { ...base, scope: 'deck', transition: null })
    expect((await storedPresentation(context, deck.presentationId)).transition).toBeUndefined()
  })

  it('lagrer det samme som editorens kommando for samme valg', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const before = await storedPresentation(context, deck.presentationId)
    await agentOperation(context, 'set_transition', {
      presentationId: deck.presentationId,
      scope: 'slide',
      slideId: deck.slideId,
      transition: { kind: 'crossfade', durationMs: 250 },
    })
    const stored = await storedPresentation(context, deck.presentationId)
    const direct = setSlideTransition(before, deck.slideId, { kind: 'crossfade', durationMs: 250 })
    if (!direct.ok) throw new Error(direct.error.message)
    expect(stored.slides[1]).toEqual(direct.value.slides[1])
    // Standardvarigheten lagres som fravær.
    expect(stored.slides[1].transition).toEqual({ kind: 'crossfade' })
  })

  it('get_presentation viser dekkets overgang, inndelingens og slidens', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    await agentOperation(context, 'set_transition', {
      presentationId: deck.presentationId,
      scope: 'section',
      slideId: deck.frontSlideId,
      transition: { kind: 'crossfade', durationMs: 300 },
    })
    const view = await agentOperation<PresentationView>(context, 'get_presentation', { presentationId: deck.presentationId })
    expect(view.transition).toEqual({ kind: 'none', durationMs: 0 })
    const [front, slide] = view.slides
    if (front.kind !== 'section' || slide.kind !== 'content') throw new Error('Uventet dekk.')
    expect(front.sectionTransition).toEqual({ kind: 'crossfade', durationMs: 300 })
    expect(slide.transition.effective).toEqual({ kind: 'crossfade', durationMs: 300, source: 'section', sectionId: front.slideId })
    expect(slide.stepCount).toBe(0)
  })

  it('avviser feil bruk med en kode agenten kan handle på', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const base = { presentationId: deck.presentationId }
    expect((await agentRefusal(context, 'set_transition', { ...base, scope: 'slide', transition: null })).code).toBe('INVALID_INPUT')
    expect(
      (await agentRefusal(context, 'set_transition', { ...base, scope: 'deck', slideId: deck.slideId, transition: null })).code,
    ).toBe('INVALID_INPUT')
    expect(
      (await agentRefusal(context, 'set_transition', { ...base, scope: 'section', slideId: deck.slideId, transition: null })).code,
    ).toBe('NOT_A_SECTION_SLIDE')
    expect(
      (
        await agentRefusal(context, 'set_transition', {
          ...base,
          scope: 'deck',
          transition: { kind: 'none', durationMs: 300 },
        })
      ).code,
    ).toBe('INVALID_TRANSITION')
    expect(
      (
        await agentRefusal(context, 'set_transition', {
          ...base,
          scope: 'deck',
          transition: { kind: 'crossfade', durationMs: 50 },
        })
      ).code,
    ).toBe('INVALID_INPUT')
  })
})

describe('set_presentation_steps', () => {
  it('inspect_slide gir mål for elementer og grupper før det finnes trinn', async () => {
    const context = testAgentContext()
    const deck = await stepDeck(context)
    const inspected = await inspect(context, deck)

    expect(inspected.presentationSteps.stepCount).toBe(0)
    expect(inspected.presentationSteps.targets.elements.map((element) => element.targetId)).toEqual(deck.cardIds)
    expect(inspected.presentationSteps.targets.elements.map((element) => element.nodeId)).toEqual(deck.zoneIds)
    // Et element er innholdets id, aldri sonens.
    for (const [at, cardId] of deck.cardIds.entries()) expect(cardId).not.toBe(deck.zoneIds[at])
    const group = inspected.presentationSteps.targets.groups.find((entry) => entry.targetId === deck.groupId)
    expect(group?.elementIds).toEqual(deck.cardIds.slice(0, 2))
    // Delte soner er grupper med sin egen node-id.
    expect(inspected.zones.find((zone) => zone.nodeId === deck.groupId)?.stepTargetId).toBe(deck.groupId)
  })

  it('skriver sekvensen atomisk, og lesingen er domenets egen', async () => {
    const context = testAgentContext()
    const deck = await stepDeck(context)
    const [goal, method, result] = deck.cardIds
    const written = await agentOperation<SetPresentationStepsView>(context, 'set_presentation_steps', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
      steps: [
        { actions: [{ kind: 'reveal', targets: [deck.groupId] }] },
        { actions: [{ kind: 'reveal', targets: [result] }, { kind: 'highlight', targets: [result], dimOpacity: 0.5 }] },
        { actions: [{ kind: 'clear-highlight', durationMs: 0 }] },
      ],
    })

    const stored = await storedPresentation(context, deck.presentationId)
    const slide = stored.slides[1]
    if (slide.kind !== 'content') throw new Error('Forventet en innholdsslide.')
    const view = written.presentationSteps
    expect(view.stepCount).toBe(3)
    expect(view.steps.map((step) => step.stepId)).toEqual(slide.presentationSteps!.steps.map((step) => step.id))
    expect(view.steps.map((step) => step.description)).toEqual([1, 2, 3].map((n) => describeStep(slide, n)))
    // Standardverdiene er fylt ut i lesingen og fraværende i lagringen.
    expect(view.steps[0].actions[0]).toEqual({ kind: 'reveal', targets: [deck.groupId], durationMs: 150 })
    expect(slide.presentationSteps!.steps[0].actions[0]).toEqual({ kind: 'reveal', targets: [deck.groupId] })
    // Alt som avdekkes først, er skjult i utgangstilstanden.
    expect(view.initialState.map((entry) => [entry.targetId, entry.visibility, entry.source])).toEqual([
      [goal, 'hidden', 'derived'],
      [method, 'hidden', 'derived'],
      [result, 'hidden', 'derived'],
    ])

    // Tilstanden i et trinn er stepStateAt, ord for ord.
    const atTwo = await inspect(context, deck, 2)
    const expected = stepStateAt(slide, 2)
    expect(atTwo.presentationSteps.state?.elements).toEqual(
      deck.cardIds.map((targetId) => {
        const state = expected.get(targetId)!
        return expect.objectContaining({
          targetId,
          opacity: state.opacity,
          state: !state.visible ? 'hidden' : state.focused ? 'focused' : state.dimmed ? 'dimmed' : 'visible',
        })
      }),
    )
    expect(atTwo.presentationSteps.state?.elements.map((element) => element.state)).toEqual(['dimmed', 'dimmed', 'focused'])
  })

  it('beholder oppgitte trinn-id-er, og tom liste fjerner trinnene', async () => {
    const context = testAgentContext()
    const deck = await stepDeck(context)
    const base = { presentationId: deck.presentationId, slideId: deck.slideId }
    const first = await agentOperation<SetPresentationStepsView>(context, 'set_presentation_steps', {
      ...base,
      steps: [{ actions: [{ kind: 'reveal', targets: [deck.cardIds[2]] }] }],
    })
    const keptId = first.presentationSteps.steps[0].stepId
    const second = await agentOperation<SetPresentationStepsView>(context, 'set_presentation_steps', {
      ...base,
      steps: [{ actions: [{ kind: 'highlight', targets: [deck.cardIds[0]] }] }, { id: keptId, actions: first.presentationSteps.steps[0].actions }],
    })
    expect(second.presentationSteps.steps[1].stepId).toBe(keptId)
    expect(second.presentationSteps.steps[0].stepId).not.toBe(keptId)

    await agentOperation(context, 'set_presentation_steps', { ...base, steps: [] })
    const stored = await storedPresentation(context, deck.presentationId)
    expect('presentationSteps' in stored.slides[1]).toBe(false)
  })

  it('overstyrer utgangstilstanden, og utelatt beholder overstyringen', async () => {
    const context = testAgentContext()
    const deck = await stepDeck(context)
    const base = { presentationId: deck.presentationId, slideId: deck.slideId }
    const steps = [{ actions: [{ kind: 'reveal', targets: [deck.groupId] }] }]
    await agentOperation(context, 'set_presentation_steps', { ...base, steps, initialVisibility: { [deck.cardIds[0]]: 'visible' } })
    const kept = await agentOperation<SetPresentationStepsView>(context, 'set_presentation_steps', { ...base, steps })
    expect(kept.presentationSteps.initialVisibility).toEqual({ [deck.cardIds[0]]: 'visible' })
    expect(kept.presentationSteps.initialState[0]).toMatchObject({ visibility: 'visible', source: 'element' })
    expect(kept.presentationSteps.initialState[1]).toMatchObject({ visibility: 'hidden', source: 'derived' })

    const cleared = await agentOperation<SetPresentationStepsView>(context, 'set_presentation_steps', {
      ...base,
      steps,
      initialVisibility: null,
    })
    expect(cleared.presentationSteps.initialVisibility).toEqual({})
  })

  it('gir samme dokument som editorens kommando', async () => {
    const context = testAgentContext()
    const deck = await stepDeck(context)
    const before = await storedPresentation(context, deck.presentationId)
    const steps = [{ id: 'st-fast', actions: [{ kind: 'reveal' as const, targets: [deck.cardIds[1]] }] }]
    await agentOperation(context, 'set_presentation_steps', { presentationId: deck.presentationId, slideId: deck.slideId, steps })
    const direct = setPresentationSteps(before, { slideId: deck.slideId, steps })
    if (!direct.ok) throw new Error(direct.error.message)
    const stored = await storedPresentation(context, deck.presentationId)
    expect(stored.slides[1]).toEqual(direct.value.slides[1])
  })

  it('avviser en sone-id som mål, og peker på trinn og handling', async () => {
    const context = testAgentContext()
    const deck = await stepDeck(context)
    const error = await agentRefusal(context, 'set_presentation_steps', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
      steps: [
        { actions: [{ kind: 'reveal', targets: [deck.cardIds[0]] }] },
        { actions: [{ kind: 'clear-highlight' }, { kind: 'hide', targets: [deck.zoneIds[2]] }] },
      ],
    })
    expect(error.code).toBe('INVALID_STEPS')
    expect(error.details).toMatchObject({ stepIndex: 1, actionIndex: 1, targetId: deck.zoneIds[2] })
  })

  it('avviser trinn på andre slides enn innholdsslides', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const error = await agentRefusal(context, 'set_presentation_steps', {
      presentationId: deck.presentationId,
      slideId: deck.frontSlideId,
      steps: [],
    })
    expect(error.code).toBe('NOT_A_CONTENT_SLIDE')
  })

  it('duplicate_slide tar trinnene med og peker dem på kopiene', async () => {
    const context = testAgentContext()
    const deck = await stepDeck(context)
    await agentOperation(context, 'set_presentation_steps', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
      steps: [{ actions: [{ kind: 'reveal', targets: [deck.groupId, deck.cardIds[2]] }] }],
    })
    const copy = await agentOperation<{ slideId: string }>(context, 'duplicate_slide', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
    })
    const copied = await inspect(context, { ...deck, slideId: copy.slideId })
    const targets = copied.presentationSteps.steps[0].actions[0]
    if (targets.kind === 'clear-highlight') throw new Error('Uventet handling.')
    const validIds = [
      ...copied.presentationSteps.targets.elements.map((element) => element.targetId),
      ...copied.presentationSteps.targets.groups.map((group) => group.targetId),
    ]
    expect(targets.targets).toHaveLength(2)
    for (const target of targets.targets) {
      expect(validIds).toContain(target)
      expect([deck.groupId, ...deck.cardIds]).not.toContain(target)
    }
  })
})

describe('trinn i inspect_slide, validate_slide og render_slide_preview', () => {
  it('step utenfor sekvensen er STEP_NOT_FOUND med antallet', async () => {
    const context = testAgentContext()
    const deck = await stepDeck(context)
    await agentOperation(context, 'set_presentation_steps', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
      steps: [{ actions: [{ kind: 'reveal', targets: [deck.groupId] }] }],
    })
    const error = await agentRefusal(context, 'inspect_slide', { presentationId: deck.presentationId, slideId: deck.slideId, step: 2 })
    expect(error.code).toBe('STEP_NOT_FOUND')
    expect(error.details).toMatchObject({ stepCount: 1 })
    const front = await agentRefusal(context, 'inspect_slide', { presentationId: deck.presentationId, slideId: deck.frontSlideId, step: 0 })
    expect(front.code).toBe('STEP_NOT_FOUND')
  })

  it('validate_slide gir domenets trinnvarsler uten å gjøre sliden ugyldig', async () => {
    const context = testAgentContext()
    const deck = await stepDeck(context)
    // Skjul et element som aldri vises igjen, og avdekk noe som allerede er synlig.
    await agentOperation(context, 'set_presentation_steps', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
      steps: [{ actions: [{ kind: 'hide', targets: [deck.cardIds[0]] }] }],
      initialVisibility: { [deck.cardIds[0]]: 'hidden' },
    })
    const stored = await storedPresentation(context, deck.presentationId)
    const expected = stepWarnings(stored.slides[1])
    expect(expected.length).toBeGreaterThan(0)

    const report = await agentOperation<ValidationReport>(context, 'validate_slide', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
    })
    expect(report.valid).toBe(true)
    expect(report.steps).toEqual([{ slideId: deck.slideId, warnings: expected }])
  })

  it('render_slide_preview gir rendreren tilstanden i trinnet, og ingen uten step', async () => {
    const calls: SlidePreviewRequest[] = []
    const context = testAgentContext({
      preview: (request) => {
        calls.push(request)
        return Promise.resolve({
          ok: true,
          value: {
            image: agentImage({ mimeType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]), width: 16, height: 9 }),
            fontsReady: true,
            warnings: [],
          },
        })
      },
    })
    const deck = await stepDeck(context)
    await agentOperation(context, 'set_presentation_steps', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
      steps: [{ actions: [{ kind: 'reveal', targets: [deck.groupId] }] }],
    })
    const base = { presentationId: deck.presentationId, slideId: deck.slideId, scale: 0.1 }

    const plain = await agentOperation<SlidePreviewView>(context, 'render_slide_preview', base)
    expect(plain.step).toBeUndefined()
    expect(calls[0].pose).toBeUndefined()

    const initial = await agentOperation<SlidePreviewView>(context, 'render_slide_preview', { ...base, step: 0 })
    expect(initial.step).toBe(0)
    const stored = await storedPresentation(context, deck.presentationId)
    expect(calls[1].pose).toEqual(slidePoseAt(stored.slides[1], 0))

    expect((await agentRefusal(context, 'render_slide_preview', { ...base, step: 5 })).code).toBe('STEP_NOT_FOUND')
    expect(calls).toHaveLength(2)
  })
})
