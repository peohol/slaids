import { beforeEach, describe, expect, it } from 'vitest'
import { useKeyframeWorkspace, type KeyframeSnapshot } from './keyframeWorkspaceStore'

const ELEMENTS = [
  { id: 'group', parentId: null },
  { id: 'image', parentId: 'group' },
  { id: 'card', parentId: 'group' },
  { id: 'card#title', parentId: 'card' },
  { id: 'card#title-text', parentId: 'card#title' },
]
const slide = (keyframes: string[], elements = ELEMENTS, slideId = 's1'): KeyframeSnapshot => ({ slideId, keyframes, elements })
const without = (...ids: string[]) => ELEMENTS.filter((element) => !ids.includes(element.id))
const state = () => useKeyframeWorkspace.getState()

beforeEach(() => useKeyframeWorkspace.setState(useKeyframeWorkspace.getInitialState(), true))

describe('valgt nøkkelbilde', () => {
  it('er det første på en ny slide, og ingen uten nøkkelbilder', () => {
    state().sync(slide(['a', 'b']))
    expect(state().keyframeId).toBe('a')
    state().sync(slide([], [], 's2'))
    expect(state().keyframeId).toBeNull()
  })

  it('følger nøkkelbildet når rekkefølgen endres', () => {
    state().sync(slide(['a', 'b', 'c']))
    state().selectKeyframe('c')
    state().sync(slide(['c', 'a', 'b']))
    expect(state().keyframeId).toBe('c')
  })

  it('går til det foregående når et nytt nøkkelbilde angres, ellers til det neste', () => {
    state().sync(slide(['a', 'b', 'c']))
    state().selectKeyframe('b')
    state().sync(slide(['a', 'c']))
    expect(state().keyframeId).toBe('a')
    state().sync(slide(['c']))
    expect(state().keyframeId).toBe('c')
  })

  it('holder plassen når hele sekvensen er byttet ut', () => {
    state().sync(slide(['a', 'b', 'c']))
    state().selectKeyframe('c')
    state().sync(slide(['x', 'y']))
    expect(state().keyframeId).toBe('y')
  })

  it('kan velges på en slide som er i ferd med å åpnes', () => {
    state().sync(slide(['a', 'b']))
    state().select(['card'])
    state().selectKeyframe('z', 's0')
    state().sync(slide(['x', 'y', 'z'], ELEMENTS, 's0'))
    expect(state()).toMatchObject({ slideId: 's0', keyframeId: 'z', selection: [] })
  })
})

describe('valgte elementer', () => {
  it('består når nøkkelbildet byttes, men ikke når sliden byttes', () => {
    state().sync(slide(['a', 'b']))
    state().select(['card', 'image', 'card'])
    state().selectKeyframe('b')
    expect(state().selection).toEqual(['card', 'image'])
    state().sync(slide(['q'], ELEMENTS, 's2'))
    expect(state().selection).toEqual([])
  })

  it('går til nivået rundt når elementet forsvinner, uten å velge det to ganger', () => {
    state().sync(slide(['a']))
    state().select(['card#title-text', 'card', 'image'])
    state().sync(slide(['a'], without('card#title', 'card#title-text')))
    expect(state().selection).toEqual(['card', 'image'])
  })

  it('tømmes når verken elementet eller noe rundt det finnes', () => {
    state().sync(slide(['a']))
    state().select(['image'])
    state().sync(slide(['a'], [{ id: 'other', parentId: null }]))
    expect(state().selection).toEqual([])
  })
})

describe('forhåndsvisningen', () => {
  it('stopper når et nøkkelbilde velges, sliden byttes eller nøkkelbildene forsvinner', () => {
    state().sync(slide(['a', 'b']))
    state().play('from-start')
    state().selectKeyframe('b')
    expect(state().preview).toBeNull()
    state().play('from-here')
    state().sync(slide([]))
    expect(state().preview).toBeNull()
    state().sync(slide(['a']))
    state().play('unattended')
    state().sync(null)
    expect(state()).toMatchObject({ slideId: null, keyframeId: null, preview: null })
  })

  it('lar «som publikum» stå fra slide til slide', () => {
    state().sync(slide(['a']))
    state().setAudience(true)
    state().sync(slide(['b'], ELEMENTS, 's2'))
    expect(state().audience).toBe(true)
  })
})
