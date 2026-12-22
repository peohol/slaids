import { describe, expect, it } from 'vitest'
import {
  copyZoneContent,
  deleteKeyframe,
  duplicateKeyframe,
  insertKeyframe,
  moveKeyframe,
  setElementMotion,
  setElementValues,
  setKeyframeEntry,
  setKeyframes,
  setPresentationSteps,
} from '.'
import { createLeaf } from '../layout'
import { keyframeTestDeck, testSlideOf } from '../keyframes/testSlide'
import type { Keyframe } from '../keyframes/types'
import { createInteractiveSlide, createSlide } from '../presentation'
import type { Result } from '../result'
import type { Presentation } from '../types'

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.value
}

const keyframesOf = (result: Result<Presentation>) => testSlideOf(unwrap(result)).keyframes
const codeOf = (result: Result<unknown>) => (result.ok ? null : result.error.code)

/** Tre nøkkelbilder der kort A er skjult, dempet og flyttet, med egen timing i det andre. */
function sequence() {
  const made = keyframeTestDeck()
  const keyframes: Keyframe[] = [
    { id: 'k1', elements: { [made.a.id]: { opacity: 0 } } },
    { id: 'k2', entry: { durationMs: 800 }, elements: { [made.a.id]: { opacity: 0.5, motion: { delayMs: 200 } } } },
    { id: 'k3', entry: { start: 'auto', waitMs: 400 }, elements: { [made.a.id]: { x: 50 } } },
  ]
  const slide = { ...made.slide, keyframes }
  const deck: Presentation = { ...made.deck, slides: [made.deck.slides[0], slide] }
  return { ...made, deck, slide, slideId: slide.id, keyframes }
}

describe('insertKeyframe', () => {
  it('kopierer tilstanden til det foregående, uten overgang og egen timing', () => {
    const { deck, slideId, a } = sequence()
    const next = keyframesOf(insertKeyframe(deck, { slideId, after: 'k2', id: 'ny' }))
    expect(next?.map((keyframe) => keyframe.id)).toEqual(['k1', 'k2', 'ny', 'k3'])
    expect(next?.[2]).toEqual({ id: 'ny', elements: { [a.id]: { opacity: 0.5 } } })
  })

  it('settes sist uten plass, og før det første med null', () => {
    const { deck, slideId, a } = sequence()
    expect(keyframesOf(insertKeyframe(deck, { slideId, id: 'ny' }))?.[3]).toEqual({ id: 'ny', elements: { [a.id]: { x: 50 } } })
    expect(keyframesOf(insertKeyframe(deck, { slideId, after: null, id: 'ny' }))?.[0]).toEqual({ id: 'ny', elements: { [a.id]: { opacity: 0 } } })
  })

  it('gir ett ordinært nøkkelbilde på en slide uten, også på en inndeling', () => {
    const { deck, slide } = keyframeTestDeck()
    expect(keyframesOf(insertKeyframe(deck, { slideId: slide.id, id: 'ny' }))).toEqual([{ id: 'ny' }])
    const cover = unwrap(insertKeyframe(deck, { slideId: deck.slides[0].id, id: 'ny' })).slides[0]
    expect(cover).toMatchObject({ kind: 'section', keyframes: [{ id: 'ny' }] })
  })

  it('avviser ukjent plass, ukjent slide, brukt id, for mange og slidetyper uten nøkkelbilder', () => {
    const { deck, slideId, slide } = sequence()
    expect(codeOf(insertKeyframe(deck, { slideId, after: 'borte' }))).toBe('KEYFRAME_NOT_FOUND')
    expect(codeOf(insertKeyframe(deck, { slideId: 'borte' }))).toBe('SLIDE_NOT_FOUND')
    expect(codeOf(insertKeyframe(deck, { slideId, id: 'k1' }))).toBe('INVALID_KEYFRAMES')
    const full = { ...slide, keyframes: Array.from({ length: 60 }, (_, i) => ({ id: `k${i}` })) }
    expect(codeOf(insertKeyframe({ ...deck, slides: [deck.slides[0], full] }, { slideId }))).toBe('INVALID_KEYFRAMES')
    const app = createInteractiveSlide({ name: 'App', fileName: 'a.html', html: '<p></p>' })
    expect(codeOf(insertKeyframe({ ...deck, slides: [deck.slides[0], app] }, { slideId: app.id }))).toBe('INVALID_KEYFRAMES')
  })
})

describe('duplicateKeyframe, moveKeyframe og deleteKeyframe', () => {
  it('kopierer alt, rett etter', () => {
    const { deck, slideId, keyframes } = sequence()
    const next = keyframesOf(duplicateKeyframe(deck, { slideId, keyframeId: 'k2', id: 'kopi' }))
    expect(next?.[2]).toEqual({ ...keyframes[1], id: 'kopi' })
    expect(next).toHaveLength(4)
  })

  it('lar tilstanden og overgangen til de andre stå', () => {
    const { deck, slideId, keyframes } = sequence()
    const [k1, k2, k3] = keyframes
    expect(keyframesOf(moveKeyframe(deck, { slideId, keyframeId: 'k3', index: 0 }))).toEqual([k3, k1, k2])
    expect(keyframesOf(moveKeyframe(deck, { slideId, keyframeId: 'k1', index: 2 }))).toEqual([k2, k3, k1])
    expect(keyframesOf(deleteKeyframe(deck, { slideId, keyframeId: 'k2' }))).toEqual([k1, k3])
    expect(codeOf(moveKeyframe(deck, { slideId, keyframeId: 'k1', index: 3 }))).toBe('INVALID_ARGUMENT')
    expect(codeOf(deleteKeyframe(deck, { slideId, keyframeId: 'borte' }))).toBe('KEYFRAME_NOT_FOUND')
  })

  it('gir samme objekt når rekkefølgen er den samme', () => {
    const { deck, slideId } = sequence()
    expect(unwrap(moveKeyframe(deck, { slideId, keyframeId: 'k2', index: 1 }))).toBe(deck)
  })

  it('fjerner feltet når det siste slettes', () => {
    const { deck, slide } = keyframeTestDeck([{ id: 'k1' }])
    expect('keyframes' in testSlideOf(unwrap(deleteKeyframe(deck, { slideId: slide.id, keyframeId: 'k1' })))).toBe(false)
  })
})

describe('setKeyframeEntry', () => {
  const entryOf = (result: Result<Presentation>, index: number) => keyframesOf(result)?.[index].entry

  it('endrer bare feltene som er oppgitt, og lagrer standardverdier som fravær', () => {
    const { deck, slideId } = sequence()
    expect(entryOf(setKeyframeEntry(deck, { slideId, keyframeId: 'k2', entry: { easing: 'spring' } }), 1)).toEqual({ durationMs: 800, easing: 'spring' })
    expect(entryOf(setKeyframeEntry(deck, { slideId, keyframeId: 'k2', entry: { durationMs: null } }), 1)).toBeUndefined()
    expect(entryOf(setKeyframeEntry(deck, { slideId, keyframeId: 'k2', entry: { durationMs: 300 } }), 1)).toBeUndefined()
  })

  it('fjerner ventetiden når nøkkelbildet starter ved trykk', () => {
    const { deck, slideId } = sequence()
    expect(entryOf(setKeyframeEntry(deck, { slideId, keyframeId: 'k3', entry: { durationMs: 500 } }), 2)).toEqual({ start: 'auto', waitMs: 400, durationMs: 500 })
    expect(entryOf(setKeyframeEntry(deck, { slideId, keyframeId: 'k3', entry: { start: 'click' } }), 2)).toBeUndefined()
    expect(entryOf(setKeyframeEntry(deck, { slideId, keyframeId: 'k3', entry: { start: null, durationMs: 500 } }), 2)).toEqual({ durationMs: 500 })
  })

  it('avviser ventetid uten automatisk start, og verdier utenfor grensene', () => {
    const { deck, slideId } = sequence()
    expect(codeOf(setKeyframeEntry(deck, { slideId, keyframeId: 'k2', entry: { waitMs: 100 } }))).toBe('INVALID_KEYFRAMES')
    expect(codeOf(setKeyframeEntry(deck, { slideId, keyframeId: 'k2', entry: { durationMs: 10_001 } }))).toBe('INVALID_KEYFRAMES')
  })
})

describe('setElementValues', () => {
  it('skriver bare de oppgitte egenskapene, i omfanget som er valgt', () => {
    const { deck, slideId, a } = sequence()
    const states = (scope?: 'this' | 'following' | 'all') =>
      keyframesOf(setElementValues(deck, { slideId, keyframeId: 'k2', elements: { [a.id]: { y: 10 } }, scope }))?.map((k) => k.elements?.[a.id])
    const [k1, k2, k3] = [{ opacity: 0 }, { opacity: 0.5, motion: { delayMs: 200 } }, { x: 50 }]
    expect(states()).toEqual([k1, { ...k2, y: 10 }, k3])
    expect(states('following')).toEqual([k1, { ...k2, y: 10 }, { ...k3, y: 10 }])
    expect(states('all')).toEqual([{ ...k1, y: 10 }, { ...k2, y: 10 }, { ...k3, y: 10 }])
  })

  it('går tilbake til det ordinære med null eller den ordinære verdien', () => {
    const { deck, slideId, a } = sequence()
    for (const opacity of [null, 1]) {
      expect(keyframesOf(setElementValues(deck, { slideId, keyframeId: 'k1', elements: { [a.id]: { opacity } } }))?.[0]).toEqual({ id: 'k1' })
    }
  })

  it('tar flere elementer og alle egenskapene deres i én kommando', () => {
    const { deck, slideId, b } = sequence()
    const title = `${b.id}#title`
    const next = keyframesOf(
      setElementValues(deck, { slideId, keyframeId: 'k1', elements: { [title]: { panel: 'down', align: 'right' }, '__title__#text': { written: false } } }),
    )
    expect(next?.[0].elements).toMatchObject({ [title]: { panel: 'down', align: 'right' }, '__title__#text': { written: false } })
    const back = setElementValues(unwrap(setElementValues(deck, { slideId, keyframeId: 'k1', elements: { [title]: { align: 'right' } } })), {
      slideId,
      keyframeId: 'k1',
      elements: { [title]: { align: null } },
    })
    expect(keyframesOf(back)?.[0].elements).not.toHaveProperty([title])
  })

  it('begrenser tall til like utenfor sliden, i hvert nøkkelbilde for seg', () => {
    const { deck, slideId, b, group } = sequence()
    // Kort B med skygge går fra 808 til 1568, så 792 px til høyre er helt utenfor.
    const moved = unwrap(setElementValues(deck, { slideId, keyframeId: 'k2', elements: { [group.id]: { x: 100 } } }))
    const next = keyframesOf(setElementValues(moved, { slideId, keyframeId: 'k1', elements: { [b.id]: { x: 9000 } }, scope: 'all' }))
    expect(next?.map((k) => k.elements?.[b.id]?.x)).toEqual([792, 692, 792])
  })

  it('lagrer kantnavn som de er, og rører ikke tall som ikke ble oppgitt', () => {
    const { deck, slideId, slide, a, b } = sequence()
    expect(keyframesOf(setElementValues(deck, { slideId, keyframeId: 'k1', elements: { [b.id]: { x: 'right' } } }))?.[0].elements?.[b.id]).toEqual({ x: 'right' })
    // Et tall som ble lagret mens geometrien var en annen, blir stående.
    const wide = { ...slide, keyframes: [{ id: 'k1', elements: { [a.id]: { x: 5000 } } }] }
    const next = setElementValues({ ...deck, slides: [deck.slides[0], wide] }, { slideId, keyframeId: 'k1', elements: { [a.id]: { y: 5000 } } })
    expect(keyframesOf(next)?.[0].elements?.[a.id]).toEqual({ x: 5000, y: 748 })
  })

  it('avviser en egenskap elementet ikke har, også når den nullstilles, og ukjente elementer', () => {
    const { deck, slideId, a } = sequence()
    const code = (elements: Parameters<typeof setElementValues>[1]['elements']) =>
      codeOf(setElementValues(deck, { slideId, keyframeId: 'k1', elements }))
    expect(code({ [a.id]: { panel: 'down' } })).toBe('INVALID_KEYFRAMES')
    expect(code({ [a.id]: { panel: null } })).toBe('INVALID_KEYFRAMES')
    expect(code({ borte: { opacity: 0 } })).toBe('INVALID_KEYFRAMES')
    expect(code({ [a.id]: { opacity: 1.2 } })).toBe('INVALID_KEYFRAMES')
  })

  it('gir samme objekt når ingenting endres', () => {
    const { deck, slideId, a } = sequence()
    expect(unwrap(setElementValues(deck, { slideId, keyframeId: 'k1', elements: { [a.id]: { opacity: 0 } } }))).toBe(deck)
  })
})

describe('setElementMotion', () => {
  const motions = (result: Result<Presentation>, id: string) => keyframesOf(result)?.map((k) => k.elements?.[id]?.motion)

  it('endrer felt for felt, i omfanget som er valgt', () => {
    const { deck, slideId, a } = sequence()
    const input = { slideId, keyframeId: 'k2', elementIds: [a.id] }
    expect(motions(setElementMotion(deck, { ...input, motion: { durationMs: 300 }, scope: 'following' }), a.id)).toEqual([
      undefined,
      { delayMs: 200, durationMs: 300 },
      { durationMs: 300 },
    ])
    expect(motions(setElementMotion(deck, { ...input, motion: { delayMs: null } }), a.id)?.[1]).toBeUndefined()
  })

  it('følger nøkkelbildet igjen med null, og beholder verdiene', () => {
    const { deck, slideId, a } = sequence()
    const next = keyframesOf(setElementMotion(deck, { slideId, keyframeId: 'k2', elementIds: [a.id], motion: null }))
    expect(next?.[1].elements).toEqual({ [a.id]: { opacity: 0.5 } })
  })
})

describe('setKeyframes', () => {
  it('erstatter sekvensen, beholder oppgitte id-er og gir nye til resten', () => {
    const { deck, slideId, b } = sequence()
    const next = keyframesOf(setKeyframes(deck, { slideId, keyframes: [{ id: 'k3' }, { elements: { [b.id]: { opacity: 1, x: 9000 } } }] }))
    expect(next?.[0]).toEqual({ id: 'k3' })
    expect(next?.[1].id).toMatch(/^kf_/)
    expect(next?.[1].elements).toEqual({ [b.id]: { x: 792 } })
  })

  it('begrenser ikke et tall som står der fra før', () => {
    const { deck, slideId, slide, a } = sequence()
    const wide = { ...slide, keyframes: [{ id: 'k1', elements: { [a.id]: { x: 5000 } } }] }
    const stored = { ...deck, slides: [deck.slides[0], wide] } as Presentation
    const next = setKeyframes(stored, { slideId, keyframes: [{ id: 'k1', elements: { [a.id]: { x: 5000, opacity: 0.5 } } }] })
    expect(keyframesOf(next)?.[0].elements?.[a.id]).toEqual({ opacity: 0.5, x: 5000 })
  })

  it('er atomisk, og en tom liste fjerner nøkkelbildene', () => {
    const { deck, slideId } = sequence()
    expect(codeOf(setKeyframes(deck, { slideId, keyframes: [{ id: 'k1' }, { elements: { borte: {} } }] }))).toBe('INVALID_KEYFRAMES')
    expect('keyframes' in testSlideOf(unwrap(setKeyframes(deck, { slideId, keyframes: [] })))).toBe(false)
  })
})

describe('verdier av feil type, som et kall med JSON kan ha', () => {
  it('avvises av kommandoene, så dokumentet alltid kan åpnes igjen', () => {
    const { deck, slideId, a } = sequence()
    const keyframe = { id: 'k1' }
    const sequences: unknown[] = [
      ...['0.5', null, true, [0.5], Number.NaN].map((opacity) => [{ ...keyframe, elements: { [a.id]: { opacity } } }]),
      ...['5', null, [5], 1.5].map((x) => [{ ...keyframe, elements: { [a.id]: { x } } }]),
      ...[null, 'x', 5, []].map((state) => [{ ...keyframe, elements: { [a.id]: state } }]),
      ...[null, 'x', []].map((motion) => [{ ...keyframe, elements: { [a.id]: { motion } } }]),
      ...[null, 'x', [], { durationMs: '300' }, { easing: null }, { start: null }].map((entry) => [{ ...keyframe, entry }]),
      ...[null, 'x', []].map((elements) => [{ ...keyframe, elements }]),
      ...[5, '', true].map((id) => [{ id }]),
      ...[null, 'x', 5].map((entry) => [entry]),
    ]
    for (const keyframes of sequences) {
      expect({ keyframes, code: codeOf(setKeyframes(deck, { slideId, keyframes: keyframes as Keyframe[] })) }).toEqual({ keyframes, code: 'INVALID_KEYFRAMES' })
    }
    const at = { slideId, keyframeId: 'k1' }
    const loose = <T>(value: unknown) => value as T
    for (const changes of ['0.5', [], null]) {
      expect(codeOf(setElementValues(deck, { ...at, elements: { [a.id]: loose(changes) } }))).toBe('INVALID_KEYFRAMES')
      expect(codeOf(setKeyframeEntry(deck, { ...at, entry: loose(changes) }))).toBe('INVALID_KEYFRAMES')
    }
    expect(codeOf(setElementValues(deck, { ...at, elements: { [a.id]: { opacity: loose('0.5') } } }))).toBe('INVALID_KEYFRAMES')
    expect(codeOf(setElementMotion(deck, { ...at, elementIds: [a.id], motion: loose('x') }))).toBe('INVALID_KEYFRAMES')
    expect(codeOf(setElementMotion(deck, { ...at, elementIds: [a.id], motion: null, scope: loose('alt') }))).toBe('INVALID_ARGUMENT')
    expect(codeOf(insertKeyframe(deck, { slideId, id: loose(5) }))).toBe('INVALID_KEYFRAMES')
    expect(codeOf(insertKeyframe(deck, { slideId, after: loose(5) }))).toBe('KEYFRAME_NOT_FOUND')
  })
})

describe('en slide med presentasjonstrinn', () => {
  function stepped() {
    const made = keyframeTestDeck()
    const slide = { ...made.slide, presentationSteps: { steps: [{ id: 's1', actions: [{ kind: 'reveal' as const, targets: [made.a.id], durationMs: 300 }] }] } }
    return { ...made, slideId: slide.id, deck: { ...made.deck, slides: [made.deck.slides[0], slide] } as Presentation }
  }

  it('får trinnene gjort om til nøkkelbilder av den første kommandoen', () => {
    const { deck, slideId, a } = stepped()
    const slide = testSlideOf(unwrap(insertKeyframe(deck, { slideId, id: 'ny' })))
    expect('presentationSteps' in slide).toBe(false)
    expect(slide.keyframes).toEqual([{ id: `${slideId}#start`, elements: { [a.id]: { opacity: 0 } } }, { id: 's1' }, { id: 'ny' }])
  })

  it('gjøres ikke om av en kommando som ikke endrer noe', () => {
    const { deck, slideId } = stepped()
    expect(unwrap(moveKeyframe(deck, { slideId, keyframeId: 's1', index: 1 }))).toBe(deck)
  })

  it('tar ikke imot trinn når sliden har nøkkelbilder', () => {
    const { deck, slideId } = sequence()
    expect(codeOf(setPresentationSteps(deck, { slideId, steps: [] }))).toBe('INVALID_STEPS')
  })
})

describe('kopiering av en sone', () => {
  it('tar med tilstanden på samme slide, men ikke til en annen', () => {
    const { deck, slideId, a, leafA } = sequence()
    const empty = createLeaf()
    const other = { ...createSlide({ hasTitle: false, root: empty }), keyframes: [{ id: 'z1' }] }
    const slide = testSlideOf(deck)
    if (slide.root.kind !== 'split') throw new Error('Forventet en deling')
    const roomy = { ...slide, root: { ...slide.root, weights: [1, 1, 1], children: [...slide.root.children, createLeaf()] } }
    const target = roomy.root.children[2]
    const wide = { ...deck, slides: [deck.slides[0], roomy, other] } as Presentation

    const same = testSlideOf(unwrap(copyZoneContent(wide, { slideId, fromNodeId: leafA.id, toNodeId: target.id })).presentation)
    const copyId = Object.keys(same.keyframes![0].elements!).find((id) => id !== a.id)!
    expect(same.keyframes!.map((k) => k.elements?.[copyId])).toEqual(same.keyframes!.map((k) => k.elements?.[a.id]))

    const away = unwrap(copyZoneContent(wide, { slideId, fromNodeId: leafA.id, toSlideId: other.id, toNodeId: empty.id })).presentation
    expect(away.slides[2]).toMatchObject({ keyframes: [{ id: 'z1' }] })
    expect(JSON.stringify((away.slides[2] as typeof other).keyframes)).toBe('[{"id":"z1"}]')
  })
})
