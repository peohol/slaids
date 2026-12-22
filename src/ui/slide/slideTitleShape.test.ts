/**
 * Plassen og formen slidetittelen har i hver justering i et nøkkelbilde
 * (§ 24.2 H). Tallene er regnet ut for hånd: tittelsonen går fra 48 til 1552,
 * teksten er 300 bred, og pillen har 40 polstring.
 */

import { describe, expect, it } from 'vitest'
import { computeSlideGeometry, type GeometryOptions } from '../../domain/geometry'
import { createLeaf } from '../../domain/layout'
import { createUntitledCard } from '../../domain/content'
import { createSlide } from '../../domain/presentation'
import { slideTitleEdge, slideTitleShapes } from './slideTitleShape'

const slide = createSlide({ hasTitle: true, root: createLeaf(createUntitledCard()) })
const pill = (edge: boolean): GeometryOptions => ({ inset: 48, titlePill: { paddingX: 40, lineHeight: 60, edge } })
const ZONE = { x: 48, y: 0, width: 1504, height: 90 }

describe('formen på slidetittelen', () => {
  it('ren tekst og en vanlig pille står inntil sonens kanter, eller midt i', () => {
    expect(computeSlideGeometry(slide, pill(false)).titleRect).toMatchObject({ x: 48, width: 1504 })
    const text = slideTitleShapes(slide, { inset: 48 })!
    expect((['left', 'center', 'right'] as const).map((align) => text(align, 300).left)).toEqual([48, 650, 1252])
    const round = slideTitleShapes(slide, pill(false))!
    expect(round('left', 300)).toEqual({ left: 48, width: 380, paddingLeft: 40, paddingRight: 40, roundLeft: 1, roundRight: 1 })
    expect(round('right', 300).left).toBe(1172)
  })

  it('en kantpille går ut til slidekanten på siden sin, og er en vanlig pille i midten', () => {
    const edge = slideTitleShapes(slide, pill(true))!
    expect(edge('left', 300)).toEqual({ left: 0, width: 388, paddingLeft: 48, paddingRight: 40, roundLeft: 0, roundRight: 1 })
    expect(edge('center', 300)).toEqual({ left: 610, width: 380, paddingLeft: 40, paddingRight: 40, roundLeft: 1, roundRight: 1 })
    expect(edge('right', 300)).toEqual({ left: 1212, width: 388, paddingLeft: 40, paddingRight: 48, roundLeft: 1, roundRight: 0 })
  })

  it('står logoen på den siden, er det ingen kant å gå ut til', () => {
    const { titlePill } = pill(true)
    expect(slideTitleEdge(titlePill, 'left', ZONE, null)).toEqual({ side: 'left', outside: 48 })
    expect(slideTitleEdge(titlePill, 'left', ZONE, 'left')).toBeNull()
    expect(slideTitleEdge(titlePill, 'right', ZONE, 'left')).toEqual({ side: 'right', outside: 48 })
    expect(slideTitleEdge(titlePill, 'center', ZONE, null)).toBeNull()
  })

  it('en slide uten tittel har ingen form', () => {
    expect(slideTitleShapes(createSlide({ hasTitle: false, root: createLeaf(createUntitledCard()) }), pill(true))).toBeNull()
  })
})
