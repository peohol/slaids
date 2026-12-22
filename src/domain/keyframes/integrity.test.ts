import { describe, expect, it } from 'vitest'
import { deleteLayoutNode, duplicateLayoutNode, duplicateSlide, moveZoneContent, setContentKind, splitLeaf } from '../commands'
import { cardBodyElementId, cardTitleElementId } from './elementIds'
import { keyframesRefusal, reconcileKeyframes, reconcileSlideKeyframes, remapKeyframes, type SlideBefore } from './integrity'
import { createTitledCard } from '../content'
import { collectLeaves, createLeaf, createSplit } from '../layout'
import { createPresentation, createSection, createSlide, defaultTheme } from '../presentation'
import type { Result } from '../result'
import type { ContentSlide, Presentation, TitledCardContent } from '../types'
import { elementFrames, frameGeometry } from './offsets'
import { poseOf, resolvePose } from './pose'
import { keyframeTestDeck, testSlideOf } from './testSlide'
import type { ElementState, Keyframe } from './types'

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.value
}

/** Testdekket med ett nøkkelbilde. `build` får testslidens elementer. */
function deckWith(build: (deck: ReturnType<typeof keyframeTestDeck>) => Record<string, ElementState>) {
  const made = keyframeTestDeck()
  const slide: ContentSlide = { ...made.slide, keyframes: [{ id: 'k1', elements: build(made) }] }
  const deck: Presentation = { ...made.deck, slides: [made.deck.slides[0], slide] }
  return { ...made, deck, slide }
}

/** Sliden slik den ble tegnet før kommandoen, i standardtemaet. */
const drawn = (slide: ContentSlide): SlideBefore => ({ slide, geometry: frameGeometry(defaultTheme()) })

/** Tilstandene i det første nøkkelbildet etter én hel kommando. */
function statesAfter(before: Presentation, after: Presentation) {
  return testSlideOf(reconcileKeyframes(before, after)).keyframes![0].elements
}

describe('keyframesRefusal', () => {
  const { slide, a } = keyframeTestDeck()
  const refusal = (keyframes: Keyframe[]) => keyframesRefusal(slide, keyframes)

  it('godtar en gyldig sekvens', () => {
    expect(refusal([{ id: 'k1', entry: { start: 'auto', waitMs: 100 }, elements: { [a.id]: { x: 'left', motion: { delayMs: 50 } } } }])).toBeNull()
  })

  it('sier hva som er galt, og hvor', () => {
    expect(refusal([])?.message).toMatch(/minst ett/)
    expect(refusal(Array.from({ length: 61 }, (_, i) => ({ id: `k${i}` })))?.message).toMatch(/høyst 60/)
    expect(refusal([{ id: 'k1' }, { id: 'k1' }])).toMatchObject({ keyframeIndex: 1 })
    expect(refusal([{ id: 'k1' }, { id: 'k2', elements: { borte: { opacity: 0 } } }])).toMatchObject({ keyframeIndex: 1, elementId: 'borte' })
    expect(refusal([{ id: 'k1', elements: { [a.id]: { written: false } } }])).toMatchObject({ keyframeIndex: 0, elementId: a.id })
    expect(refusal([{ id: 'k1', elements: { [a.id]: { motion: { durationMs: -1 } } } }])).toMatchObject({ elementId: a.id })
    expect(refusal([{ id: 'k1', entry: { durationMs: 1.5 } }])).toMatchObject({ keyframeIndex: 0 })
  })
})

describe('reconcileKeyframes', () => {
  it('lar innholdet beholde tilstanden når sonen deles, og ta den med seg når det flyttes', () => {
    const { deck, slide, a, leafA } = deckWith(({ a }) => ({ [a.id]: { opacity: 0.5 }, [`${a.id}#title`]: { panel: 'down' } }))
    const states = { [a.id]: { opacity: 0.5 }, [`${a.id}#title`]: { panel: 'down' } }
    const split = unwrap(splitLeaf(deck, { slideId: slide.id, nodeId: leafA.id, axis: 'y', weights: [1, 1] })).presentation
    expect(statesAfter(deck, split)).toEqual(states)
    const leaves = collectLeaves(testSlideOf(split).root)
    const [from, to] = [leaves.find((leaf) => leaf.content?.id === a.id)!, leaves.find((leaf) => !leaf.content)!]
    const moved = unwrap(moveZoneContent(split, { slideId: slide.id, fromNodeId: from.id, toNodeId: to.id })).presentation
    expect(statesAfter(split, moved)).toEqual(states)
  })

  it('fører verdiene til en gruppe som forsvinner, ned på det som står igjen', () => {
    const { deck, slide, b, leafC } = deckWith(({ a, b, group }) => ({
      [a.id]: { opacity: 0.2 },
      [group.id]: { opacity: 0.5, x: 40, y: 'top', motion: { durationMs: 700, delayMs: 100 } },
      [b.id]: { opacity: 0.35, x: 5, motion: { durationMs: 900 } },
    }))
    const deleted = unwrap(deleteLayoutNode(deck, { slideId: slide.id, nodeId: leafC.id, contentDisposition: 'delete' })).presentation
    const states = statesAfter(deck, deleted)
    // 0,5 × 0,35 = 0,175, 40 + 5 = 45, gruppens kant, og kortets egen varighet foran gruppens.
    expect(states?.[b.id]).toEqual({ opacity: 0.175, x: 45, y: 'top', motion: { durationMs: 900, delayMs: 100 } })
    expect(Object.keys(states!)).toHaveLength(2)
  })

  it('lar barnets kantforankring gå foran gruppens piksler', () => {
    const { deck, slide, b, leafC } = deckWith(({ b, group }) => ({ [group.id]: { x: 40, y: 'top' }, [b.id]: { x: 'right', y: 'bottom' } }))
    const deleted = unwrap(deleteLayoutNode(deck, { slideId: slide.id, nodeId: leafC.id, contentDisposition: 'delete' })).presentation
    expect(statesAfter(deck, deleted)).toEqual({ [b.id]: { x: 'right', y: 'bottom' } })
  })

  it('beholder plasseringen når gruppen er forankret til en kant og kortet er forskjøvet i den', () => {
    const { deck, slide, b, leafC } = deckWith(({ b, group }) => ({ [group.id]: { x: 'left', y: 'bottom' }, [b.id]: { x: 100 } }))
    const drawnAt = (at: ContentSlide) => {
      const pose = poseOf(at, at.keyframes![0])
      return resolvePose(at, pose, elementFrames(at, frameGeometry(defaultTheme()), pose)).get(b.id)
    }
    // Gruppen er 808–1568 med skyggen, så venstre kant er −1568, og kortet står på −1468.
    expect(drawnAt(slide)).toMatchObject({ x: -1468 })
    const deleted = unwrap(deleteLayoutNode(deck, { slideId: slide.id, nodeId: leafC.id, contentDisposition: 'delete' })).presentation
    const after = testSlideOf(reconcileKeyframes(deck, deleted))
    // Loddrett er kortet ikke forskjøvet i gruppen, så kanten består.
    expect(after.keyframes![0].elements).toEqual({ [b.id]: { x: -1468, y: 'bottom' } })
    expect(drawnAt(after)).toMatchObject({ x: -1468 })
  })

  it('fører verdiene gjennom flere grupper som forsvinner samtidig', () => {
    const card = createTitledCard('Kort')
    const inner = createSplit('x', [1, 1], [createLeaf(card), createLeaf()])
    const outer = createSplit('y', [1, 1], [inner, createLeaf()])
    const before: ContentSlide = {
      ...createSlide({ root: outer }),
      keyframes: [{ id: 'k1', elements: { [outer.id]: { opacity: 0.5, x: 1 }, [inner.id]: { opacity: 0.5, x: 2 }, [card.id]: { opacity: 0.5, x: 4 } } }],
    }
    const after = reconcileSlideKeyframes(drawn(before), { ...before, root: createLeaf(card) })
    expect(after.keyframes).toEqual([{ id: 'k1', elements: { [card.id]: { opacity: 0.125, x: 7 } } }])
  })

  it('gir ikke innhold som ble flyttet ut av en gruppe, verdiene til gruppen', () => {
    const { slide, a, b, c, leafA, leafB, leafC, group, root } = deckWith(({ group }) => ({ [group.id]: { opacity: 0.5 } }))
    // Kort B flyttes ut til venstre; gruppen står igjen med C.
    const moved = { ...slide, root: { ...root, children: [{ ...leafA, content: b }, { ...group, children: [{ ...leafB, content: a }, leafC] }] } }
    expect(reconcileSlideKeyframes(drawn(slide), moved).keyframes![0].elements).toEqual({ [group.id]: { opacity: 0.5 } })
    // Mister gruppen alt innholdet, men står der fortsatt, forsvinner bare tilstanden dens.
    const emptied = { ...slide, root: { ...root, children: [{ ...leafA, content: c }, { ...group, children: [{ ...leafB, content: null }, { ...leafC, content: null }] }] } }
    expect(reconcileSlideKeyframes(drawn(slide), emptied).keyframes).toEqual([{ id: 'k1' }])
  })

  it('fjerner tilstanden til det som slettes, også tittelen og et delfelt', () => {
    const { slide, a } = deckWith(({ a }) => ({
      __title__: { opacity: 0 },
      '__title__#text': { written: false },
      [`${a.id}#field:${a.body.subfields[0].id}`]: { written: false },
      [a.id]: { opacity: 0.5 },
    }))
    expect(reconcileSlideKeyframes(drawn(slide), { ...slide, title: null }).keyframes![0].elements).toEqual({
      [`${a.id}#field:${a.body.subfields[0].id}`]: { written: false },
      [a.id]: { opacity: 0.5 },
    })
  })

  it('beholder tilstanden for delene som fortsatt finnes etter en konvertering', () => {
    const field = (card: TitledCardContent) => `${card.id}#field:${card.body.subfields[0].id}`
    const { deck, slide, a, leafA } = deckWith(({ a }) => ({
      [a.id]: { opacity: 0.5 },
      [field(a)]: { written: false },
      [cardTitleElementId(a.id)]: { panel: 'down' },
      [cardBodyElementId(a.id)]: { opacity: 0.4 },
    }))
    for (const kind of ['untitled-card', 'container'] as const) {
      const converted = unwrap(setContentKind(deck, { slideId: slide.id, nodeId: leafA.id, kind }))
      expect(statesAfter(deck, converted)).toEqual({ [a.id]: { opacity: 0.5 }, [field(a)]: { written: false } })
    }
  })

  it('er idempotent, og gir samme objekt når ingenting endres', () => {
    const { deck, slide, leafC } = deckWith(({ a, group }) => ({ [a.id]: { opacity: 0.5 }, [group.id]: { opacity: 0.5 } }))
    expect(reconcileKeyframes(deck, deck)).toBe(deck)
    expect(reconcileKeyframes(null, deck)).toBe(deck)
    const deleted = unwrap(deleteLayoutNode(deck, { slideId: slide.id, nodeId: leafC.id, contentDisposition: 'delete' })).presentation
    const once = reconcileKeyframes(deck, deleted)
    expect(reconcileKeyframes(deck, once)).toBe(once)
    expect(reconcileKeyframes(once, once)).toBe(once)
  })

  it('gjelder parkerte slides og inndelinger', () => {
    const { slide } = deckWith(({ a }) => ({ [a.id]: { opacity: 0 } }))
    const parked = { ...slide, keyframes: [{ id: 'k1', elements: { borte: { opacity: 0 } } }] }
    const section = { ...createSection({ title: 'Del' }), keyframes: [{ id: 'k2', elements: { __title__: { opacity: 0 }, __section_title__: { x: 5 } } }] }
    const base = createPresentation({ title: 'x' })
    const deck: Presentation = { ...base, slides: [section], sandboxSlides: [parked] }
    const next = reconcileKeyframes(null, deck)
    expect(next.sandboxSlides?.[0]).toMatchObject({ keyframes: [{ id: 'k1' }] })
    expect(JSON.stringify(next.sandboxSlides)).not.toContain('borte')
    expect(next.slides[0]).toMatchObject({ keyframes: [{ id: 'k2', elements: { __section_title__: { x: 5 } } }] })
    expect(JSON.stringify(next.slides[0])).not.toContain('__title__')
  })
})

describe('kopiering', () => {
  it('gir en kopi av sliden tilstanden på sine egne elementer, med nye nøkkelbilde-id-er', () => {
    const { deck, slide } = deckWith(({ a, b, group }) => ({
      __title__: { opacity: 0.1 },
      [a.id]: { opacity: 0.2 },
      [cardTitleElementId(a.id)]: { panel: 'down' },
      [`${a.id}#field:${a.body.subfields[0].id}`]: { written: false },
      [group.id]: { opacity: 0.3 },
      [b.id]: { opacity: 0.4 },
    }))
    const copy = unwrap(duplicateSlide(deck, slide.id)).slides[2] as ContentSlide
    const [keyframe] = copy.keyframes!
    expect(keyframe.id).not.toBe('k1')
    const root = copy.root
    if (root.kind !== 'split') throw new Error('Forventet en deling')
    const [first, group] = root.children
    if (first.kind !== 'leaf' || group.kind !== 'split' || group.children[0].kind !== 'leaf') throw new Error('Feil form')
    const card = first.content as ReturnType<typeof createTitledCard>
    expect(keyframe.elements).toEqual({
      __title__: { opacity: 0.1 },
      [card.id]: { opacity: 0.2 },
      [`${card.id}#title`]: { panel: 'down' },
      [`${card.id}#field:${card.body.subfields[0].id}`]: { written: false },
      [group.id]: { opacity: 0.3 },
      [group.children[0].content!.id]: { opacity: 0.4 },
    })
    expect(reconcileSlideKeyframes(null, copy)).toBe(copy)
  })

  it('gir en kopi av en sone på samme slide originalens tilstand', () => {
    const { deck, slide, b, c, group } = deckWith(({ b, group }) => ({ [group.id]: { opacity: 0.5 }, [b.id]: { x: 'left' } }))
    const copied = testSlideOf(unwrap(duplicateLayoutNode(deck, { slideId: slide.id, nodeId: group.id })).presentation)
    const states = copied.keyframes![0].elements!
    expect(states[group.id]).toEqual({ opacity: 0.5 })
    expect(states[b.id]).toEqual({ x: 'left' })
    const added = Object.entries(states).filter(([id]) => ![group.id, b.id, c.id].includes(id))
    expect(added.map(([, state]) => state)).toEqual([{ opacity: 0.5 }, { x: 'left' }])
    expect(reconcileSlideKeyframes(drawn(slide), copied)).toBe(copied)
  })

  it('skiller kopier som deler delfelt-id i eldre dekk', () => {
    const { a, b } = keyframeTestDeck()
    const ids = new Map([[a.id, 'z1'], [`${a.id}#field:sf`, 'z1#field:ny']])
    const [keyframe] = remapKeyframes([{ id: 'k', elements: { [`${a.id}#field:sf`]: { opacity: 0 }, [`${b.id}#field:sf`]: { opacity: 1 } } }], ids)
    expect(Object.keys(keyframe.elements!)).toEqual(['z1#field:ny', `${b.id}#field:sf`])
  })
})
