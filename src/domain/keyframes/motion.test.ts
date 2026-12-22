import { describe, expect, it } from 'vitest'
import { createTitledCard } from '../content'
import { createLeaf } from '../layout'
import { createSection, createSlide } from '../presentation'
import type { ContentSlide } from '../types'
import { motionPlan } from './motion'
import type { ElementState, Keyframe, KeyframeEntry } from './types'

const card = createTitledCard('Mål')
const CARD = card.id
const TITLE = '__title__'

type Frame = { entry?: KeyframeEntry; elements?: Record<string, ElementState> }

function slideWith(...frames: Frame[]): ContentSlide {
  const keyframes: Keyframe[] = frames.map((frame, i) => ({ id: `kf-${i + 1}`, ...frame }))
  return { ...createSlide({ title: 'Tittel', root: createLeaf(card) }), keyframes }
}

describe('motionPlan fremover', () => {
  it('gir bare egenskapene som endrer seg, med standardene når ingenting er satt', () => {
    const slide = slideWith({ elements: { [CARD]: { opacity: 0, x: 40, y: -30 } } }, { elements: { [CARD]: { x: 40 } } })
    expect(motionPlan(slide, 0, 1)).toEqual({
      tracks: [
        { elementId: CARD, property: 'opacity', from: 0, to: 1, delayMs: 0, durationMs: 300, easing: 'ease-in-out' },
        { elementId: CARD, property: 'y', from: -30, to: 0, delayMs: 0, durationMs: 300, easing: 'ease-in-out' },
      ],
      totalMs: 300,
    })
  })

  it('bruker nøkkelbildets overgang, og elementets egen timing felt for felt foran den', () => {
    const slide = slideWith(
      { elements: { [TITLE]: { opacity: 0 }, [CARD]: { opacity: 0 }, [`${CARD}#body`]: { opacity: 0.5 } } },
      {
        entry: { durationMs: 500, easing: 'linear' },
        elements: {
          [CARD]: { motion: { durationMs: 900 } },
          [`${CARD}#body`]: { motion: { easing: 'ease-out', delayMs: 700 } },
        },
      },
    )
    const plan = motionPlan(slide, 0, 1)
    const timing = Object.fromEntries(plan.tracks.map((t) => [t.elementId, [t.delayMs, t.durationMs, t.easing]]))
    expect(timing).toEqual({
      [TITLE]: [0, 500, 'linear'],
      [CARD]: [0, 900, 'linear'],
      [`${CARD}#body`]: [700, 500, 'ease-out'],
    })
    // Slutten på det siste sporet: 700 + 500, ikke den lengste varigheten.
    expect(plan.totalMs).toBe(1200)
  })

  it('leser timingen fra målet, aldri fra nøkkelbildet man kommer fra', () => {
    const slide = slideWith(
      { entry: { durationMs: 5000 }, elements: { [CARD]: { opacity: 0, motion: { durationMs: 7000, delayMs: 50 } } } },
      { entry: { durationMs: 0 } },
    )
    const plan = motionPlan(slide, 0, 1)
    expect(plan.tracks.map((t) => [t.delayMs, t.durationMs])).toEqual([[0, 0]])
    expect(plan.totalMs).toBe(0)
  })

  it('lar timing alene ikke lage bevegelse', () => {
    const slide = slideWith({}, { entry: { durationMs: 800 }, elements: { [CARD]: { motion: { durationMs: 900 } } } })
    expect(motionPlan(slide, 0, 1)).toEqual({ tracks: [], totalMs: 0 })
  })

  it('lar sprett gjelde bevegelse, men aldri opasitet og skriving', () => {
    const slide = slideWith(
      {
        elements: {
          [TITLE]: { align: 'right' },
          [`${TITLE}#text`]: { written: false },
          [CARD]: { opacity: 0, x: 'left', y: -30 },
          [`${CARD}#title`]: { panel: 'down' },
        },
      },
      { entry: { easing: 'spring' }, elements: { [TITLE]: { align: 'left' } } },
    )
    const tracks = motionPlan(slide, 0, 1).tracks
    expect(Object.fromEntries(tracks.map((t) => [t.property, [t.from, t.to, t.easing]]))).toEqual({
      align: ['right', 'left', 'spring'],
      written: [false, true, 'ease-out'],
      opacity: [0, 1, 'ease-out'],
      // Kantnavnet står i sporet; rendreren gjør det til piksler.
      x: ['left', 0, 'spring'],
      y: [-30, 0, 'spring'],
      panel: ['down', 'up', 'spring'],
    })
  })

  it('gjelder også inndelinger', () => {
    const section = {
      ...createSection({ title: 'Del', subtitle: 'Under' }),
      keyframes: [{ id: 'a', elements: { __section_subtitle__: { opacity: 0 } } }, { id: 'b' }],
    }
    expect(motionPlan(section, 0, 1).tracks.map((t) => [t.elementId, t.property])).toEqual([
      ['__section_subtitle__', 'opacity'],
    ])
  })
})

describe('motionPlan bakover og ved hopp', () => {
  const slide = slideWith(
    { elements: { [CARD]: { opacity: 0 }, [`${TITLE}#text`]: { written: false } } },
    {
      entry: { durationMs: 200, easing: 'spring' },
      elements: { [CARD]: { motion: { delayMs: 400 } }, [`${TITLE}#text`]: { motion: { durationMs: 2000, easing: 'linear' } } },
    },
    { elements: { [CARD]: { opacity: 0.5 } } },
  )

  it('spiller overgangen til nøkkelbildet man forlater, baklengs, uten forsinkelse og høyst 300 ms', () => {
    const plan = motionPlan(slide, 1, 0)
    expect(Object.fromEntries(plan.tracks.map((t) => [t.elementId, t]))).toEqual({
      [CARD]: { elementId: CARD, property: 'opacity', from: 1, to: 0, delayMs: 0, durationMs: 200, easing: 'ease-in-out' },
      [`${TITLE}#text`]: {
        elementId: `${TITLE}#text`,
        property: 'written',
        from: true,
        to: false,
        delayMs: 0,
        durationMs: 300,
        easing: 'ease-in-out',
      },
    })
    expect(plan.totalMs).toBe(300)
  })

  it('er momentant for alt annet enn naboen, og for nøkkelbilder som ikke finnes', () => {
    for (const [from, to] of [[0, 2], [2, 0], [1, 1], [2, 3], [0, -1]]) {
      expect(motionPlan(slide, from, to)).toEqual({ tracks: [], totalMs: 0 })
    }
    expect(motionPlan(createSlide({ root: createLeaf(card) }), 0, 1)).toEqual({ tracks: [], totalMs: 0 })
  })
})
