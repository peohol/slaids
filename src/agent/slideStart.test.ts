/** `set_slide_start` (§ 24.3): agenten skriver det samme editoren gjør, og leser hva som gjelder. */

import { afterEach, describe, expect, it } from 'vitest'
import { createPresentation, createSlide } from '../domain/presentation'
import type { PresentationView, SlideInspection } from './operations/deck'
import type { SetSlideStartView } from './operations/slideStart'
import { agentOperation, closeTestDatabases, storedPresentation, testAgentContext } from './testDeck'

afterEach(closeTestDatabases)

async function deck() {
  const base = createPresentation({ title: 'Av seg selv' })
  const presentation = { ...base, slides: [base.slides[0], createSlide(), createSlide()] as typeof base.slides }
  const context = testAgentContext()
  await context.repository.savePresentation(presentation)
  return { context, presentationId: presentation.id, slideId: presentation.slides[2].id }
}

describe('set_slide_start', () => {
  it('setter hele presentasjonen og én slide, og leses tilbake med ventetiden som gjelder', async () => {
    const { context, presentationId, slideId } = await deck()
    await agentOperation(context, 'set_slide_start', { presentationId, scope: 'deck', start: { kind: 'auto' } })
    const written = await agentOperation<SetSlideStartView>(context, 'set_slide_start', {
      presentationId,
      scope: 'slide',
      slideId,
      start: { kind: 'auto', waitMs: 0 },
    })
    expect(written).toMatchObject({
      deck: { kind: 'auto', waitMs: 3000 },
      slide: { own: { kind: 'auto', waitMs: 0 }, effective: { kind: 'auto', waitMs: 0 } },
    })

    const stored = await storedPresentation(context, presentationId)
    expect(stored.slideStart).toEqual({ kind: 'auto' })
    expect(stored.slides.map(({ start }) => start)).toEqual([undefined, undefined, { kind: 'auto', waitMs: 0 }])

    const view = await agentOperation<PresentationView>(context, 'get_presentation', { presentationId })
    expect(view.slideStart).toEqual({ kind: 'auto', waitMs: 3000 })
    expect(view.slides[1].start).toEqual({ own: null, effective: { kind: 'auto', waitMs: 3000 } })

    await agentOperation(context, 'set_slide_start', { presentationId, scope: 'slide', slideId, start: null })
    await agentOperation(context, 'set_slide_start', { presentationId, scope: 'deck', start: null })
    const inspected = await agentOperation<SlideInspection>(context, 'inspect_slide', { presentationId, slideId })
    expect(inspected.start).toEqual({ own: null, effective: { kind: 'click' } })
  })
})
