import { describe, expect, it } from 'vitest'
import { createContainer } from '../content'
import { createLeaf } from '../layout'
import { createSection, createSlide, defaultTheme } from '../presentation'
import { titleDoc } from '../richdoc'
import type { PresentationTheme, TextAlign } from '../types'
import { elementFrames, frameGeometry, isOutsideSlide, offsetInPixels, offsetLimits } from './offsets'
import { poseOf } from './pose'
import { keyframeTestDeck } from './testSlide'

const geometry = (theme: Partial<PresentationTheme> = {}) => frameGeometry({ ...defaultTheme(), ...theme })

describe('elementFrames', () => {
  // Se `testSlide.ts` for målene tallene er regnet av.
  it('er sonen med skyggen, og en gruppes ramme omslutter elementene under den', () => {
    const { slide, a, b, c, group, root } = keyframeTestDeck()
    const frames = elementFrames(slide, geometry(), null)
    expect(frames.get(a.id)).toEqual({ x: 32, y: 152, width: 760, height: 711 })
    expect(frames.get(b.id)).toEqual({ x: 808, y: 152, width: 760, height: 347.5 })
    expect(frames.get(c.id)).toEqual({ x: 808, y: 515.5, width: 760, height: 347.5 })
    expect(frames.get(group.id)).toEqual({ x: 808, y: 152, width: 760, height: 711 })
    expect(frames.get(root.id)).toEqual({ x: 32, y: 152, width: 1536, height: 711 })
  })

  it('er uten skygge når temaet ikke har noen, og alltid for en beholder', () => {
    const { slide, a } = keyframeTestDeck()
    expect(elementFrames(slide, geometry({ boxShadows: false }), null).get(a.id)).toEqual({ x: 48, y: 163, width: 728, height: 679 })
    const container = createContainer()
    const bare = createSlide({ hasTitle: false, root: createLeaf(container) })
    expect(elementFrames(bare, geometry(), null).get(container.id)).toEqual({ x: 48, y: 48, width: 1504, height: 794 })
  })

  it('deler kortet i tittelpanel og innhold', () => {
    const { slide, a } = keyframeTestDeck()
    const frames = elementFrames(slide, geometry({ boxShadows: false }), null)
    expect(frames.get(`${a.id}#title`)).toEqual({ x: 48, y: 163, width: 728, height: 75 })
    expect(frames.get(`${a.id}#body`)).toEqual({ x: 48, y: 238, width: 728, height: 604 })
  })

  it('følger justeringen tittelen har i nøkkelbildet, når pillen går ut til kanten', () => {
    const slide = { ...createSlide(), title: titleDoc('Tittel') }
    const edge = geometry({ slideTitleStyle: 'edge-pill' })
    const aligned = (align: TextAlign) => poseOf(slide, { elements: { __title__: { align } } })
    // Tittelsonen er 48–1552, og pillen kaster skygge 16 px ut på hver side.
    expect(elementFrames(slide, edge, null).get('__title__')).toMatchObject({ x: 32, width: 1536 })
    expect(elementFrames(slide, edge, aligned('left')).get('__title__')).toMatchObject({ x: -16, width: 1584 })
    expect(elementFrames(slide, edge, aligned('right')).get('__title__')).toMatchObject({ x: 32, width: 1584 })
  })

  it('bruker rendrerens mål for tittelpillen og teksten i den, men aldri for innhold', () => {
    const { slide, a } = keyframeTestDeck()
    const measured = new Map([
      ['__title__', { x: 48, y: 50, width: 300, height: 60 }],
      [a.id, { x: 1, y: 1, width: 1, height: 1 }],
    ])
    const frames = elementFrames(slide, geometry(), null, measured)
    expect(frames.get('__title__')).toEqual({ x: 48, y: 50, width: 300, height: 60 })
    expect(frames.get('__title__#text')).toEqual({ x: 48, y: 50, width: 300, height: 60 })
    expect(frames.get(a.id)).toEqual({ x: 32, y: 152, width: 760, height: 711 })
  })

  it('gir en umålt linje i en inndeling hele høyden den kan stå i', () => {
    const section = createSection({ title: 'Del' })
    const frames = elementFrames(section, geometry(), null)
    expect(frames.get('__section_title__')).toEqual({ x: 32, y: 37, width: 1536, height: 826 })
    expect(frames.get('__section_title__#text')).toEqual({ x: 48, y: 48, width: 1504, height: 794 })
  })
})

describe('offsetLimits', () => {
  it('går akkurat til elementet er helt utenfor hver kant, i hele piksler', () => {
    expect(offsetLimits({ x: 32, y: 515.5, width: 760, height: 347.5 })).toEqual({
      x: { min: -792, max: 1568 },
      y: { min: -863, max: 385 },
    })
  })

  it('trekker fra forskyvningen over elementet, men lar alltid 0 stå', () => {
    const frame = { x: 32, y: 152, width: 760, height: 711 }
    expect(offsetLimits(frame, { x: 100, y: -50 })).toEqual({ x: { min: -892, max: 1468 }, y: { min: -813, max: 798 } })
    // Gruppen har alt flyttet elementet forbi høyre kant.
    expect(offsetLimits(frame, { x: 1600, y: 0 }).x).toEqual({ min: -2392, max: 0 })
  })

  it('løser kantnavn til grensen og begrenser tall', () => {
    const limits = { min: -792, max: 1568 }
    expect(['left', 'right', 'top', 'bottom'].map((edge) => offsetInPixels(edge as 'left', limits))).toEqual([-792, 1568, -792, 1568])
    expect([-9999, -5, 0, 5, 9999].map((value) => offsetInPixels(value, limits))).toEqual([-792, -5, 0, 5, 1568])
  })

  it('setter elementet helt utenfor ved grensen, og ikke ett piksel før', () => {
    const frame = { x: 32, y: 515.5, width: 760, height: 347.5 }
    expect(isOutsideSlide(frame, { x: -792, y: 0 })).toBe(true)
    expect(isOutsideSlide(frame, { x: -791, y: 0 })).toBe(false)
    expect(isOutsideSlide(frame, { x: 0, y: 385 })).toBe(true)
    expect(isOutsideSlide(frame, { x: 0, y: 384 })).toBe(false)
  })
})
