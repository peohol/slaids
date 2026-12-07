/**
 * Testpresentasjonen for overganger og presentasjonstrinn (`e2e/stepsDeck.ts`)
 * bygget på nytt gjennom Agent Core (§ 24.1 J): det agenten skriver med
 * `set_transition` og `set_presentation_steps`, er nøyaktig det editoren og
 * nettlesertestene bruker, og `inspect_slide` med `step` gir de samme
 * tilstandene som presentasjonen viser i hvert trinn.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { STEPS_DECK_PAGES, buildStepsDeck, expectedPositions, type StepsDeck } from '../../e2e/stepsDeck'
import type { Presentation } from '../domain/types'
import { agentOperation, closeTestDatabases, storedPresentation, testAgentContext } from './testDeck'
import type { SlideInspection } from './operations/deck'
import type { AgentContext } from './types'

afterEach(closeTestDatabases)

/** Presentasjonen uten noen overgang eller trinn: det agenten starter fra. */
function withoutTransitionsAndSteps(deck: Presentation): Presentation {
  const bare = structuredClone(deck)
  delete bare.transition
  for (const slide of bare.slides) {
    const fields = slide as unknown as Record<string, unknown>
    delete fields.transition
    delete fields.sectionTransition
    delete fields.presentationSteps
  }
  return bare
}

/** Skriv alle overganger og trinn i testpresentasjonen med agentens operasjoner. */
async function writeThroughAgent(context: AgentContext, deck: Presentation): Promise<void> {
  const presentationId = deck.id
  if (deck.transition) {
    await agentOperation(context, 'set_transition', { presentationId, scope: 'deck', transition: deck.transition })
  }
  for (const slide of deck.slides) {
    if (slide.kind === 'section' && slide.sectionTransition) {
      await agentOperation(context, 'set_transition', {
        presentationId,
        scope: 'section',
        slideId: slide.id,
        transition: slide.sectionTransition,
      })
    }
    if (slide.transition) {
      await agentOperation(context, 'set_transition', {
        presentationId,
        scope: 'slide',
        slideId: slide.id,
        transition: slide.transition,
      })
    }
    if (slide.kind === 'content' && slide.presentationSteps) {
      const { steps, initialVisibility } = slide.presentationSteps
      await agentOperation(context, 'set_presentation_steps', {
        presentationId,
        slideId: slide.id,
        steps: steps.map((step) => ({ id: step.id, actions: step.actions })),
        ...(initialVisibility ? { initialVisibility } : {}),
      })
    }
  }
}

async function agentBuiltDeck(): Promise<{ built: StepsDeck; context: AgentContext }> {
  const built = buildStepsDeck()
  const context = testAgentContext()
  await context.repository.savePresentation(withoutTransitionsAndSteps(built.deck))
  await writeThroughAgent(context, built.deck)
  return { built, context }
}

describe('testpresentasjonen skrevet av agenten', () => {
  it('lagres nøyaktig som presentasjonen editoren og nettlesertestene bruker', async () => {
    const { built, context } = await agentBuiltDeck()
    const stored = await storedPresentation(context, built.deck.id)
    expect(stored.transition).toEqual(built.deck.transition)
    expect(JSON.parse(JSON.stringify(stored.slides))).toEqual(JSON.parse(JSON.stringify(built.deck.slides)))
  })

  it('inspect_slide med trinn gir de samme tilstandene som presentasjonen viser', async () => {
    const { built, context } = await agentBuiltDeck()
    const slideOfPage = new Map<number, string>(
      Object.entries(built.slideIds).map(([name, slideId]) => [STEPS_DECK_PAGES[name as keyof typeof STEPS_DECK_PAGES], slideId]),
    )
    const stepped = expectedPositions(built).filter((position) => position.stepCount > 0)
    expect(new Set(stepped.map((position) => position.page))).toEqual(
      new Set([STEPS_DECK_PAGES.nested, STEPS_DECK_PAGES.backdrop, STEPS_DECK_PAGES.overrides]),
    )
    for (const position of stepped) {
      const inspected = await agentOperation<SlideInspection>(context, 'inspect_slide', {
        presentationId: built.deck.id,
        slideId: slideOfPage.get(position.page),
        step: position.step,
      })
      if (inspected.kind !== 'content') throw new Error(`Side ${position.page} er ikke en innholdsslide.`)
      const steps = inspected.presentationSteps!
      const where = `side ${position.page}, trinn ${position.step}`
      expect(steps.stepCount, where).toBe(position.stepCount)
      const elements = steps.state!.elements
      expect(Object.fromEntries(elements.map((element) => [element.targetId, element.state])), where).toEqual(position.shown)
      expect(Object.fromEntries(elements.map((element) => [element.targetId, element.opacity])), where).toEqual(position.opacity)
    }
  })

  it('inspect_slide oppgir overgangen hver side faktisk får, og hvor den kommer fra', async () => {
    const { built, context } = await agentBuiltDeck()
    const sources: [keyof StepsDeck['slideIds'], string, string][] = [
      ['inherits', 'fade-through', 'section'],
      ['ownCrossfade', 'crossfade', 'slide'],
      ['instant', 'none', 'slide'],
      ['nested', 'crossfade', 'deck'],
    ]
    for (const [name, kind, source] of sources) {
      const inspected = await agentOperation<SlideInspection>(context, 'inspect_slide', {
        presentationId: built.deck.id,
        slideId: built.slideIds[name],
      })
      expect(inspected.transition.effective, name).toMatchObject({ kind, source })
    }
  })
})
