/**
 * Begge commit-veiene avstemmer nøkkelbildene (§ 24.2 D): editorens `commit`
 * og Agent Cores `mutatePresentation`. Innlastingen testes i
 * `domain/schemaV32.test.ts`. Samme oppsett som `stepCommitPaths.test.ts`.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { deleteLayoutNode, setElementValues } from '../domain/commands'
import { keyframeTestDeck, testSlideOf } from '../domain/keyframes/testSlide'
import { useEditorStore } from '../state/store'
import { agentOperation, closeTestDatabases, testAgentContext } from './testDeck'

/** Testdekket der gruppen er dempet. Når den kollapser, skal kortet som står igjen, være det. */
function deckWithDimmedGroup() {
  const made = keyframeTestDeck()
  const slide = { ...made.slide, keyframes: [{ id: 'k1' }, { id: 'k2', elements: { [made.group.id]: { opacity: 0.5 } } }] }
  return { ...made, slideId: slide.id, deck: { ...made.deck, slides: [made.deck.slides[0], slide] as typeof made.deck.slides } }
}

afterEach(async () => {
  useEditorStore.getState().setPresentation(null)
  await closeTestDatabases()
})

describe('editorens commit', () => {
  const keyframesNow = () => testSlideOf(useEditorStore.getState().presentation).keyframes

  it('avstemmer etter en strukturendring, og angre gir tilstanden tilbake', () => {
    const { deck, slideId, b, leafC } = deckWithDimmedGroup()
    useEditorStore.getState().setPresentation(deck)
    useEditorStore.getState().runStructural('delete', (p) => deleteLayoutNode(p, { slideId, nodeId: leafC.id, contentDisposition: 'delete' }))
    expect(keyframesNow()).toEqual([{ id: 'k1' }, { id: 'k2', elements: { [b.id]: { opacity: 0.5 } } }])

    useEditorStore.getState().undo()
    useEditorStore.getState().settleHistory()
    expect(keyframesNow()).toEqual(testSlideOf(deck).keyframes)
  })

  it('gjør en endring i flere nøkkelbilder til ett angresteg', () => {
    const { deck, slideId, a } = deckWithDimmedGroup()
    useEditorStore.getState().setPresentation(deck)
    useEditorStore.getState().run('dim', (p) => setElementValues(p, { slideId, keyframeId: 'k1', elements: { [a.id]: { opacity: 0.2 } }, scope: 'all' }))
    expect(keyframesNow()?.map((keyframe) => keyframe.elements?.[a.id])).toEqual([{ opacity: 0.2 }, { opacity: 0.2 }])
    useEditorStore.getState().undo()
    useEditorStore.getState().settleHistory()
    expect(keyframesNow()).toEqual(testSlideOf(deck).keyframes)
  })
})

describe('Agent Core (REST og MCP)', () => {
  it('avstemmer mot dokumentet før operasjonen', async () => {
    const context = testAgentContext()
    const { deck, slideId, b, leafC } = deckWithDimmedGroup()
    await context.repository.savePresentation(deck)
    await agentOperation(context, 'delete_zone', { presentationId: deck.id, slideId, nodeId: leafC.id, contentDisposition: 'delete' })
    const saved = await context.repository.loadPresentation(deck.id)
    expect(testSlideOf(saved).keyframes).toEqual([{ id: 'k1' }, { id: 'k2', elements: { [b.id]: { opacity: 0.5 } } }])
  })
})
