/**
 * Begge commit-veiene avstemmer presentasjonstrinnene (§ 24.1 D): editorens
 * `commit` og Agent Cores `mutatePresentation`. Innlastingen (den tredje veien,
 * `repairPresentation`) testes i `domain/migrations.test.ts`. Se listen i
 * `domain/stepIntegrity.ts`.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { createTitledCard } from '../domain/content'
import { createLeaf, createSplit } from '../domain/layout'
import { createPresentation, createSlide } from '../domain/presentation'
import { deleteLayoutNode, moveZoneContent } from '../domain/commands'
import type { ContentSlide, Presentation } from '../domain/types'
import { useEditorStore } from '../state/store'
import { agentOperation, closeTestDatabases, testAgentContext } from './testDeck'

function deckWithSteps() {
  const a = createTitledCard('A')
  const b = createTitledCard('B')
  const leafA = createLeaf(a)
  const leafB = createLeaf(b)
  const empty = createLeaf()
  const slide: ContentSlide = {
    ...createSlide({ hasTitle: true, root: createSplit('x', [1, 1, 1], [leafA, leafB, empty]) }),
    presentationSteps: { steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [a.id] }] }, { id: 's2', actions: [{ kind: 'reveal', targets: [b.id] }] }] },
  }
  const base = createPresentation({ title: 'Commit' })
  const deck: Presentation = { ...base, slides: [base.slides[0], slide] }
  return { deck, slideId: slide.id, a, b, leafA, leafB, empty }
}

function stepsIn(deck: Presentation | null) {
  return (deck?.slides[1] as ContentSlide).presentationSteps
}

afterEach(async () => {
  useEditorStore.getState().setPresentation(null)
  await closeTestDatabases()
})

describe('editorens commit', () => {
  it('avstemmer etter run og runStructural, og angre gir trinnene tilbake', () => {
    const { deck, slideId, b, leafA, leafB, empty } = deckWithSteps()
    const store = useEditorStore.getState()
    store.setPresentation(deck)

    // Flytting innenfor sliden: kortet følger med, trinnet blir stående.
    expect(store.runStructural('move', (p) => moveZoneContent(p, { slideId, fromNodeId: leafA.id, toNodeId: empty.id }))).toBe(true)
    expect(stepsIn(useEditorStore.getState().presentation)).toEqual(stepsIn(deck))

    // Sletting: trinnet som bare avdekket det slettede kortet, forsvinner.
    useEditorStore.getState().runStructural('delete', (p) => deleteLayoutNode(p, { slideId, nodeId: leafB.id, contentDisposition: 'delete' }))
    const after = stepsIn(useEditorStore.getState().presentation)
    expect(after?.steps.map((step) => step.id)).toEqual(['s1'])
    expect(JSON.stringify(after)).not.toContain(b.id)

    useEditorStore.getState().undo()
    useEditorStore.getState().settleHistory()
    expect(stepsIn(useEditorStore.getState().presentation)).toEqual(stepsIn(deck))
  })
})

describe('Agent Core (REST og MCP)', () => {
  it('avstemmer i mutatePresentation mot dokumentet før operasjonen', async () => {
    // En gruppe som kollapser, erstattes av elementene den hadde – det krever
    // dokumentet før operasjonen. Innlastingen alene (uten «før») ville fjernet
    // trinnet, så testen skiller de to.
    const context = testAgentContext()
    const a = createTitledCard('A')
    const leafB = createLeaf(createTitledCard('B'))
    const group = createSplit('y', [1, 1], [createLeaf(a), leafB])
    const slide: ContentSlide = {
      ...createSlide({ hasTitle: true, root: createSplit('x', [1, 1], [group, createLeaf()]) }),
      presentationSteps: { steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [group.id] }] }] },
    }
    const base = createPresentation({ title: 'Agent' })
    const deck: Presentation = { ...base, slides: [base.slides[0], slide] }
    await context.repository.savePresentation(deck)
    await agentOperation(context, 'delete_zone', {
      presentationId: deck.id,
      slideId: slide.id,
      nodeId: leafB.id,
      contentDisposition: 'delete',
    })
    const saved = await context.repository.loadPresentation(deck.id)
    expect(stepsIn(saved)).toEqual({ steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [a.id] }] }] })
  })
})
