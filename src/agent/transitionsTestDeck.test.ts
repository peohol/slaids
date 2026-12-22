/**
 * Overgangene i testpresentasjonen (`e2e/stepsDeck.ts`) skrevet på nytt gjennom
 * Agent Core (§ 24.1 J): det agenten skriver med `set_transition`, er nøyaktig
 * det editoren og nettlesertestene bruker.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { buildStepsDeck, type StepsDeck } from '../../e2e/stepsDeck'
import type { Presentation } from '../domain/types'
import { agentOperation, closeTestDatabases, storedPresentation, testAgentContext } from './testDeck'
import type { SlideInspection } from './operations/deck'
import type { AgentContext } from './types'

afterEach(closeTestDatabases)

/** Presentasjonen uten noen overgang: det agenten starter fra. */
function withoutTransitions(deck: Presentation): Presentation {
  const bare = structuredClone(deck)
  delete bare.transition
  for (const slide of bare.slides) {
    const fields = slide as unknown as Record<string, unknown>
    delete fields.transition
    delete fields.sectionTransition
  }
  return bare
}

/** Skriv alle overgangene i testpresentasjonen med agentens operasjon. */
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
  }
}

async function agentBuiltDeck(): Promise<{ built: StepsDeck; context: AgentContext }> {
  const built = buildStepsDeck()
  const context = testAgentContext()
  await context.repository.savePresentation(withoutTransitions(built.deck))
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
