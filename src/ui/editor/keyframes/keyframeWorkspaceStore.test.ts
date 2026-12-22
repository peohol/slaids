import { beforeEach, describe, expect, it } from 'vitest'
import { createContainer } from '../../../domain/content'
import { createLeaf } from '../../../domain/layout'
import { createInteractiveSlide, createSection, createSlide, defaultTheme } from '../../../domain/presentation'
import { keyframeSnapshot, useKeyframeWorkspace, type KeyframeSnapshot } from './keyframeWorkspaceStore'

const ELEMENTS = [
  { id: 'group', parentId: null, sameAs: null },
  { id: 'image', parentId: 'group', sameAs: null },
  { id: 'card', parentId: 'group', sameAs: null },
  { id: 'card#title', parentId: 'card', sameAs: null },
  { id: 'card#title-text', parentId: 'card#title', sameAs: null },
]
const slide = (keyframes: string[], elements: KeyframeSnapshot['elements'] = ELEMENTS, slideId = 's1'): KeyframeSnapshot => ({ slideId, keyframes, elements })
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

  it('går til det som vises når elementet er blitt samme objekt som et annet', () => {
    state().sync(slide(['a']))
    state().select(['group', 'image'])
    // Kortet er borte, så gruppen har bare bildet igjen.
    const alone = [
      { id: 'group', parentId: null, sameAs: 'image' },
      { id: 'image', parentId: 'group', sameAs: null },
    ]
    state().sync(slide(['a'], alone))
    expect(state().selection).toEqual(['image'])
  })

  it('tømmes når verken elementet eller noe rundt det finnes', () => {
    state().sync(slide(['a']))
    state().select(['image'])
    state().sync(slide(['a'], [{ id: 'other', parentId: null, sameAs: null }]))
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

  it('følger nøkkelbildet den er kommet til, som blir valgt når den stoppes der', () => {
    state().sync(slide(['a', 'b', 'c']))
    state().play('from-start')
    state().reach('b')
    expect(state()).toMatchObject({ keyframeId: 'a', previewKeyframeId: 'b' })
    state().stop()
    expect(state()).toMatchObject({ preview: null, previewKeyframeId: null, keyframeId: 'a' })
    state().play('from-start')
    state().reach('c')
    state().stop(true)
    expect(state()).toMatchObject({ preview: null, previewKeyframeId: null, keyframeId: 'c' })
    // En melding fra en avspiller som er stoppet, gjør ingenting.
    state().reach('b')
    expect(state().previewKeyframeId).toBeNull()
  })

  it('stopper når sliden endres, og begynner ikke uten nøkkelbilder', () => {
    state().sync(slide(['a', 'b']))
    state().play('from-start')
    state().sync(slide(['a', 'b']))
    expect(state().preview).toBeNull()
    state().sync(slide([]))
    state().play('from-start')
    expect(state().preview).toBeNull()
  })

  it('lar «som publikum» stå fra slide til slide', () => {
    state().sync(slide(['a']))
    state().setAudience(true)
    state().sync(slide(['b'], ELEMENTS, 's2'))
    expect(state().audience).toBe(true)
  })
})

describe('sliden slik valget ser den', () => {
  it('har nøkkelbildene i rekkefølge og hierarkiet, med ett nivå for en beholder med ett felt', () => {
    const container = createContainer()
    const slide = { ...createSlide({ root: createLeaf(container) }), keyframes: [{ id: 'k1' }, { id: 'k2' }] }
    state().sync(keyframeSnapshot(slide, defaultTheme()))
    expect(state()).toMatchObject({ slideId: slide.id, keyframeId: 'k1' })
    // Delfeltet er samme objekt som beholderen, så et valg av det blir beholderen.
    state().select([`${container.id}#field:${container.body.subfields[0].id}`])
    state().sync(keyframeSnapshot({ ...slide }, defaultTheme()))
    expect(state().selection).toEqual([container.id])
  })

  it('finnes for slides uten nøkkelbilder og for inndelinger, men ikke for miniapper', () => {
    expect(keyframeSnapshot(createSlide(), defaultTheme())?.keyframes).toEqual([])
    expect(keyframeSnapshot(createSection(), defaultTheme())?.elements.length).toBeGreaterThan(0)
    expect(keyframeSnapshot(createInteractiveSlide({ name: 'Miniapp', fileName: 'app.html', html: '<p>Hei</p>' }), defaultTheme())).toBeNull()
  })
})
