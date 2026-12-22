/**
 * Strukturendringene i `docs/KEYFRAMES_QA.md` gjort gjennom editorens lagrede
 * tilstand (§ 24.2 D): hva nøkkelbildene er etterpå, at angre gir dokumentet
 * tilbake felt for felt, at gjør om gir endringen igjen, og at den tåler lagring.
 *
 * Svarene er regnet for hånd fra testpresentasjonen (`e2e/keyframesDeck.ts`).
 * Reglene hver for seg prøves i `domain/keyframes/integrity.test.ts`.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { KEYFRAMES_DECK_PAGES, buildKeyframesDeck, type AuthoredPage, type KeyframesDeck } from '../../e2e/keyframesDeck'
import { clearLayoutNode, deleteLayoutNode, duplicateLayoutNode, moveZoneContent, setContentKind, setTheme, setZoneContent, splitLeaf } from '../domain/commands'
import { setSplitWeightsByHand } from '../domain/commands/manualLayout'
import type { KeyframedSlide } from '../domain/keyframes/elements'
import { elementFrames, frameGeometry } from '../domain/keyframes/offsets'
import { resolvePose, slidePoseAt } from '../domain/keyframes/pose'
import type { ElementId, ElementState } from '../domain/keyframes/types'
import { cloneContentWithNewIds, collectLeaves } from '../domain/layout'
import { geometryForDeck } from '../domain/logo'
import { migratePresentation } from '../domain/migrations'
import type { ContentSlide, Presentation } from '../domain/types'
import { useEditorStore } from './store'

type States = Record<ElementId, ElementState>

const asJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const store = () => useEditorStore.getState()
const now = (): Presentation => store().presentation!
const slideOn = (deck: Presentation, page: AuthoredPage) => deck.slides[KEYFRAMES_DECK_PAGES[page] - 1] as ContentSlide
/** Sonen innholdet står i. */
const zoneOf = (deck: Presentation, page: AuthoredPage, contentId: string) =>
  collectLeaves(slideOn(deck, page).root).find(({ content }) => content?.id === contentId)!
const emptyZone = (deck: Presentation, page: AuthoredPage) => collectLeaves(slideOn(deck, page).root).find(({ content }) => !content)!
/** Tilstandene i hvert nøkkelbilde på siden. */
const statesOn = (deck: Presentation, page: AuthoredPage): States[] => slideOn(deck, page).keyframes!.map(({ elements }) => elements ?? {})
/** Tilstandene der hvert element som ikke er i `ids`, er tatt bort. */
const only = (states: States[], ids: readonly ElementId[]) => states.map((each) => Object.fromEntries(Object.entries(each).filter(([id]) => ids.includes(id))))
const without = (states: States[], ids: readonly ElementId[]) => states.map((each) => Object.fromEntries(Object.entries(each).filter(([id]) => !ids.includes(id))))

function open(): KeyframesDeck {
  const built = buildKeyframesDeck()
  store().setPresentation(built.deck)
  return built
}

/**
 * Gjør `edit` som ett angresteg, og prøv angre, gjør om og innlasting. `after`
 * får dokumentet i hver av tilstandene endringen skal være den samme.
 */
function verify(edit: () => boolean, after: (deck: Presentation) => void): void {
  const step = (direction: 'undo' | 'redo'): void => {
    store()[direction]()
    store().settleHistory()
  }
  const content = (deck: Presentation) => asJson({ slides: deck.slides, theme: deck.theme })
  const before = content(now())
  expect(edit()).toBe(true)
  const edited = content(now())
  expect(edited).not.toEqual(before)
  after(now())
  step('undo')
  expect(content(now())).toEqual(before)
  step('redo')
  expect(content(now())).toEqual(edited)
  const loaded = migratePresentation(asJson(now()))
  if (!loaded.ok) throw new Error(loaded.error.message)
  expect(content(loaded.value)).toEqual(edited)
}

afterEach(() => store().setPresentation(null))

describe('strukturendringer i editoren', () => {
  it('å dele sonen til et kort og flytte det dit lar tilstandene følge kortet', () => {
    const { elements, slideIds } = open()
    const { card } = elements.opacity
    const original = statesOn(now(), 'opacity')
    const slideId = slideIds.opacity
    verify(
      () => store().runStructural('split', (deck) => splitLeaf(deck, { slideId, nodeId: zoneOf(deck, 'opacity', card).id, axis: 'x', weights: [1, 1] })),
      // Den nye, tomme sonen har ingen tilstand.
      (deck) => expect(statesOn(deck, 'opacity')).toEqual(original),
    )
    verify(
      () =>
        store().runStructural('move', (deck) =>
          moveZoneContent(deck, { slideId, fromNodeId: zoneOf(deck, 'opacity', card).id, toNodeId: emptyZone(deck, 'opacity').id }),
        ),
      (deck) => expect(statesOn(deck, 'opacity')).toEqual(original),
    )
  })

  it('å slette søskenet fører gruppens verdier ned på kortet', () => {
    const { elements, slideIds } = open()
    const { card, group, sibling, body, field1 } = elements.opacity
    verify(
      () =>
        store().runStructural('delete', (deck) =>
          deleteLayoutNode(deck, { slideId: slideIds.opacity, nodeId: zoneOf(deck, 'opacity', sibling).id, contentDisposition: 'delete' }),
        ),
      (deck) => {
        expect(statesOn(deck, 'opacity')).toEqual([
          {},
          { [card]: { opacity: 0.25, motion: { durationMs: 800 } }, [body]: { opacity: 0.8 }, [field1]: { opacity: 0.5 } },
          { [card]: { opacity: 0.175 } },
          { [card]: { x: 50 } },
          { [card]: { x: 'left' } },
        ])
        expect(JSON.stringify(deck.slides)).not.toContain(group)
      },
    )
  })

  it('å slette kortet fjerner det og delene av det, og gir søskenet gruppens verdier', () => {
    const { elements, slideIds } = open()
    const { card, sibling } = elements.opacity
    verify(
      () =>
        store().runStructural('delete', (deck) =>
          deleteLayoutNode(deck, { slideId: slideIds.opacity, nodeId: zoneOf(deck, 'opacity', card).id, contentDisposition: 'delete' }),
        ),
      (deck) =>
        expect(statesOn(deck, 'opacity')).toEqual([
          {},
          { [sibling]: { opacity: 0.5, motion: { durationMs: 400 } } },
          { [sibling]: { opacity: 0.5 } },
          { [sibling]: { x: 40 } },
          { [sibling]: { x: 40 } },
        ]),
    )
  })

  it('å tømme en sone fjerner bare tilstandene til det som sto der', () => {
    const { elements, slideIds } = open()
    const { image } = elements.reference
    const original = statesOn(now(), 'reference')
    verify(
      () =>
        store().runStructural('clear', (deck) =>
          clearLayoutNode(deck, { slideId: slideIds.reference, nodeId: zoneOf(deck, 'reference', image).id, contentDisposition: 'delete' }),
        ),
      (deck) => expect(statesOn(deck, 'reference')).toEqual(without(original, [image])),
    )
  })

  it('et kort uten tittel beholder tilstanden, utenom delene som er borte', () => {
    const { elements, slideIds } = open()
    const { card, panel, panelText, body } = elements.reference
    const original = statesOn(now(), 'reference')
    verify(
      () =>
        store().run('kind', (deck) =>
          setContentKind(deck, { slideId: slideIds.reference, nodeId: zoneOf(deck, 'reference', card).id, kind: 'untitled-card' }),
        ),
      (deck) => expect(statesOn(deck, 'reference')).toEqual(without(original, [panel, panelText, body])),
    )
  })

  it('en kopi av en sone på sliden har originalens tilstand i hvert nøkkelbilde', () => {
    const { elements, slideIds } = open()
    const { image } = elements.reference
    const original = statesOn(now(), 'reference')
    const known = Object.values(elements.reference)
    verify(
      () =>
        store().runStructural('duplicate-zone', (deck) =>
          duplicateLayoutNode(deck, { slideId: slideIds.reference, nodeId: zoneOf(deck, 'reference', image).id }),
        ),
      (deck) => {
        const states = statesOn(deck, 'reference')
        expect(only(states, known)).toEqual(original)
        // Bildet er oppe og borte i de tre første, og ordinært etterpå.
        const away = { opacity: 0, y: -30 }
        expect(without(states, known).map((each) => Object.values(each))).toEqual([[away], [away], [away], [], [], [], []])
      },
    )
  })

  it('innhold limt inn på en annen slide er synlig i alle nøkkelbilder', () => {
    const { elements, slideIds } = open()
    const original = statesOn(now(), 'reference')
    const slideId = slideIds.reference
    store().runStructural('split', (deck) =>
      splitLeaf(deck, { slideId, nodeId: zoneOf(deck, 'reference', elements.reference.image).id, axis: 'y', weights: [1, 1] }),
    )
    const pasted = cloneContentWithNewIds(zoneOf(now(), 'automatic', elements.automatic.first).content!)
    verify(
      () => store().runStructural('paste', (deck) => setZoneContent(deck, { slideId, nodeId: emptyZone(deck, 'reference').id, content: pasted })),
      (deck) => {
        expect(zoneOf(deck, 'reference', pasted.id)).toBeDefined()
        expect(statesOn(deck, 'reference')).toEqual(original)
      },
    )
  })

  it('en bredere sone eller et annet tema endrer ingen tall, og det som er forankret til kanten, er fortsatt akkurat utenfor', () => {
    const { elements, slideIds } = open()
    const { both, card } = elements.opacity
    const original = statesOn(now(), 'opacity')
    const xOfCard = (deck: Presentation): number => {
      const slide = slideOn(deck, 'opacity') as KeyframedSlide
      const pose = slidePoseAt(slide, 4)!
      return resolvePose(slide, pose, elementFrames(slide, frameGeometry(deck.theme, geometryForDeck(deck)), pose)).get(card)!.x
    }
    // Sonen er 48–776, og skyggen går 16 px ut.
    expect(xOfCard(now())).toBe(-792)
    verify(
      () => store().runStructural('ratio', (deck) => setSplitWeightsByHand(deck, { slideId: slideIds.opacity, nodeId: both, weights: [3, 1] })),
      (deck) => {
        expect(statesOn(deck, 'opacity')).toEqual(original)
        // Tre firedeler av (1504 − 48) er 1092, så sonen er 48–1140.
        expect(xOfCard(deck)).toBe(-1156)
      },
    )
    verify(
      () => store().run('theme', (deck) => setTheme(deck, { boxShadows: false })),
      (deck) => {
        expect(statesOn(deck, 'opacity')).toEqual(original)
        expect(xOfCard(deck)).toBe(-1140)
      },
    )
  })
})
