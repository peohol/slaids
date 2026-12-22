import { describe, expect, it } from 'vitest'
import { TITLE_NODE_ID } from '../../../domain/geometry'
import { cardTitleElementId, cardTitleTextElementId, fieldElementId, titleTextElementId } from '../../../domain/keyframes/elementIds'
import { slideElements } from '../../../domain/keyframes/elements'
import { frameGeometry } from '../../../domain/keyframes/offsets'
import { poseOf } from '../../../domain/keyframes/pose'
import { keyframeTestDeck, testSlideOf } from '../../../domain/keyframes/testSlide'
import type { Keyframe } from '../../../domain/keyframes/types'
import type { Result } from '../../../domain/result'
import type { Presentation } from '../../../domain/types'
import {
  childrenOf,
  common,
  currentValues,
  entryCommand,
  forEach,
  levelMotion,
  motionCommand,
  motionElements,
  ownOffset,
  ownersOf,
  pathTo,
  selectedLevels,
  valuesCommand,
} from './keyframeEdits'

/** Kort A alene i venstre halvdel, og en gruppe med B og C til høyre. Kortene har ett delfelt hver. */
function fixture(keyframes?: Keyframe[]) {
  const fix = keyframeTestDeck(keyframes)
  const elements = slideElements(fix.slide, fix.deck.theme)
  const target = (keyframeId: string | null) => ({ slideId: fix.slide.id, keyframeId })
  return { ...fix, elements, target, levels: (...ids: string[]) => selectedLevels(elements, ids) }
}
function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}
const framesOf = (deck: Parameters<typeof testSlideOf>[0]) => testSlideOf(deck).keyframes!

describe('det som er valgt', () => {
  it('skriver hver egenskap på elementet som bærer den', () => {
    const { levels, a } = fixture()
    const title = levels(TITLE_NODE_ID)
    expect(ownersOf(title, 'opacity')!.map(({ id }) => id)).toEqual([TITLE_NODE_ID])
    expect(ownersOf(title, 'written')!.map(({ id }) => id)).toEqual([titleTextElementId(TITLE_NODE_ID)])
    expect(ownersOf(levels(a.id), 'written')).toBeNull()
  })

  it('har bare egenskapene alle har', () => {
    const { levels, a, b } = fixture()
    expect(ownersOf(levels(a.id, b.id), 'x')).toHaveLength(2)
    expect(ownersOf(levels(a.id, cardTitleElementId(b.id)), 'x')).toBeNull()
    expect(ownersOf([], 'opacity')).toBeNull()
  })

  it('skiller ulike verdier fra en felles', () => {
    expect(common([0.5, 0.5])).toBe(0.5)
    expect(common([0.5, 1])).toBeUndefined()
    expect(common([null, null])).toBeNull()
    expect(common([])).toBeUndefined()
  })

  it('vet hvor langt et element ved en kant er flyttet', () => {
    const { slide, deck, elements, a } = fixture()
    const pose = poseOf(slide, { elements: { [a.id]: { x: 'left', y: 40 } } })
    const element = elements.find(({ id }) => id === a.id)!
    // Kortet står på x 48, er 728 bredt og har 16 px skygge til høyre.
    expect(ownOffset({ slide, geometry: frameGeometry(deck.theme), pose }, new Map(), element)).toEqual({ x: -792, y: 40 })
  })

  it('regner kanten til en tittel fra bredden den er tegnet med', () => {
    const { slide, deck, elements } = fixture()
    const pose = poseOf(slide, { elements: { [TITLE_NODE_ID]: { x: 'left' } } })
    const title = elements.find(({ id }) => id === TITLE_NODE_ID)!
    const drawn = new Map([[TITLE_NODE_ID, { x: 600, y: 40, width: 400, height: 60 }]])
    const at = (measured: typeof drawn) => ownOffset({ slide, geometry: frameGeometry(deck.theme), pose }, measured, title).x
    expect(at(drawn)).toBe(-1000)
    expect(at(new Map())).toBeLessThan(at(drawn))
  })

  it('viser stien og nivåene under, uten dem som er samme objekt', () => {
    const { elements, group, root, b, c } = fixture()
    const text = cardTitleTextElementId(b.id)
    expect(pathTo(elements, text).map(({ id }) => id)).toEqual([root.id, group.id, b.id, cardTitleElementId(b.id), text])
    expect(childrenOf(elements, group.id).map(({ id }) => id)).toEqual([b.id, c.id])
    // Det enslige delfeltet er det samme som beholderen det ligger i.
    expect(childrenOf(elements, b.id).map(({ id }) => id)).not.toContain(fieldElementId(b.id, b.body.subfields[0].id))
  })
})

describe('kommandoene', () => {
  it('endrer bare det valgte nøkkelbildet', () => {
    const { deck, target, levels, a } = fixture([{ id: 'k1' }, { id: 'k2' }])
    const after = unwrap(valuesCommand(target('k2'), forEach(ownersOf(levels(a.id), 'opacity')!, { opacity: 0 }))(deck))
    expect(framesOf(after)).toEqual([{ id: 'k1' }, { id: 'k2', elements: { [a.id]: { opacity: 0 } } }])
  })

  it('bruker verdien i de etterfølgende eller i alle, også når den er den ordinære', () => {
    const { deck: empty, slide, target, levels, a, b } = fixture()
    const keyframes: Keyframe[] = [
      { id: 'k1', elements: { [a.id]: { opacity: 0.2 } } },
      { id: 'k2', elements: { [b.id]: { opacity: 0.5 } } },
      { id: 'k3', elements: { [a.id]: { opacity: 0.4 } } },
    ]
    const deck: Presentation = { ...empty, slides: [empty.slides[0], { ...slide, keyframes }] }
    const pose = poseOf(slide, keyframes[1])
    const values = currentValues(ownersOf(levels(a.id), 'opacity')!, pose, ['opacity'])
    const following = framesOf(unwrap(valuesCommand(target('k2'), values, 'following')(deck)))
    expect(following.map((frame) => frame.elements?.[a.id]?.opacity)).toEqual([0.2, undefined, undefined])
    const all = framesOf(unwrap(valuesCommand(target('k2'), values, 'all')(deck)))
    expect(all.map((frame) => frame.elements?.[a.id]?.opacity)).toEqual([undefined, undefined, undefined])
  })

  it('lager det første nøkkelbildet i samme steg når sliden ikke har noen', () => {
    const { deck, target, a } = fixture()
    const after = framesOf(unwrap(valuesCommand(target(null), { [a.id]: { opacity: 0 } })(deck)))
    expect(after).toHaveLength(1)
    expect(after[0].elements).toEqual({ [a.id]: { opacity: 0 } })
    expect(valuesCommand({ slideId: 'borte', keyframeId: null }, {})(deck).ok).toBe(false)
  })

  it('gir elementet egen bevegelse, og lar det følge nøkkelbildet igjen', () => {
    const { deck, target, levels } = fixture([{ id: 'k1' }, { id: 'k2', entry: { durationMs: 1000 } }])
    const [level] = levels(TITLE_NODE_ID)
    expect(levelMotion(level, framesOf(deck)[1])).toEqual({ own: false, durationMs: 1000, easing: 'ease-in-out', delayMs: 0 })

    const ids = motionElements([level])
    const own = unwrap(motionCommand(target('k2'), ids, { easing: 'spring' })(deck))
    expect(levelMotion(level, framesOf(own)[1])).toEqual({ own: true, durationMs: 1000, easing: 'spring', delayMs: 0 })
    const again = unwrap(motionCommand(target('k2'), ids, null)(own))
    expect(framesOf(again)).toEqual(framesOf(deck))
  })

  it('stiller overgangen inn til nøkkelbildet', () => {
    const { deck, target } = fixture([{ id: 'k1' }, { id: 'k2' }])
    const auto = unwrap(entryCommand(target('k2'), { start: 'auto', waitMs: 500 })(deck))
    expect(framesOf(auto)[1].entry).toEqual({ start: 'auto', waitMs: 500 })
    expect(framesOf(unwrap(entryCommand(target('k2'), { start: 'click' })(auto)))[1].entry).toBeUndefined()
  })
})
