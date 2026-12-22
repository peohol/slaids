import { describe, expect, it } from 'vitest'
import { createSection, createSlide, defaultTheme } from '../presentation'
import { titleDoc } from '../richdoc'
import type { ContentSlide } from '../types'
import { elementFrames, frameGeometry } from './offsets'
import { keyframeCount, poseOf, resolvePose, slideKeyframes, slidePoseAt } from './pose'
import { keyframeTestDeck } from './testSlide'
import type { Keyframe } from './types'

const ORDINARY = { opacity: 1, x: 0, y: 0, align: null, panel: 'up', written: true }

function resolve(slide: ContentSlide, elements: Keyframe['elements']) {
  const pose = poseOf(slide, { elements })
  return resolvePose(slide, pose, elementFrames(slide, frameGeometry(defaultTheme()), pose))
}

describe('slidePoseAt', () => {
  it('gir egne verdier med alle felt utfylt, uavhengig av de andre nøkkelbildene', () => {
    const { slide, a, b } = keyframeTestDeck()
    const keyframes: Keyframe[] = [
      { id: 'k1', elements: { [a.id]: { opacity: 0, x: 'left' }, [`${a.id}#title`]: { panel: 'down', align: 'right' } } },
      { id: 'k2', elements: { [b.id]: { y: 40 } } },
    ]
    const with2 = { ...slide, keyframes }
    expect(keyframeCount(with2)).toBe(2)
    expect(slidePoseAt(with2, 0)?.get(a.id)).toEqual({ ...ORDINARY, opacity: 0, x: 'left' })
    expect(slidePoseAt(with2, 0)?.get(`${a.id}#title`)).toEqual({ ...ORDINARY, panel: 'down', align: 'right' })
    expect(slidePoseAt(with2, 1)?.get(a.id)).toEqual(ORDINARY)
    expect(slidePoseAt(with2, 1)?.get(b.id)).toEqual({ ...ORDINARY, y: 40 })
    expect(slidePoseAt(with2, 99)).toEqual(slidePoseAt(with2, 1))
    expect(slidePoseAt(with2, -1)).toEqual(slidePoseAt(with2, 0))
  })

  it('ser bort fra ukjente elementer, og er null uten nøkkelbilder', () => {
    const { slide } = keyframeTestDeck()
    expect(poseOf(slide, { elements: { borte: { opacity: 0 } } }).has('borte')).toBe(false)
    expect(slidePoseAt(slide, 0)).toBeNull()
    expect(keyframeCount(slide)).toBe(0)
  })

  it('regner en justering lik tittelens egen (midtstilt) som ordinær', () => {
    const slide = { ...createSlide(), title: titleDoc('Tittel') }
    expect(poseOf(slide, { elements: { __title__: { align: 'center' } } }).get('__title__')?.align).toBeNull()
    expect(poseOf(slide, { elements: { __title__: { align: 'left' } } }).get('__title__')?.align).toBe('left')
  })

  it('leser eldre trinn som nøkkelbilder, med samme liste hver gang', () => {
    const { slide, a } = keyframeTestDeck()
    const stepped: ContentSlide = { ...slide, presentationSteps: { steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [a.id] }] }] } }
    expect(keyframeCount(stepped)).toBe(2)
    expect(slideKeyframes(stepped)).toBe(slideKeyframes(stepped))
    expect(slidePoseAt(stepped, 0)?.get(a.id)?.opacity).toBe(0)
    expect(slidePoseAt(stepped, 1)?.get(a.id)?.opacity).toBe(1)
  })
})

describe('resolvePose', () => {
  it('ganger opasiteten og legger sammen forskyvningen nedover i hierarkiet', () => {
    const { slide, b, group, root } = keyframeTestDeck()
    const field = `${b.id}#field:${b.body.subfields[0].id}`
    const pose = resolve(slide, {
      [root.id]: { opacity: 0.5, x: 10 },
      [group.id]: { x: -30, y: 5 },
      [b.id]: { opacity: 0.5, x: 7 },
      [`${b.id}#body`]: { opacity: 0.5 },
      [field]: { opacity: 0.5 },
    })
    expect(pose.get(group.id)).toEqual({ opacity: 0.5, x: -20, y: 5, hidden: false })
    expect(pose.get(b.id)).toEqual({ opacity: 0.25, x: -13, y: 5, hidden: false })
    expect(pose.get(`${b.id}#title`)?.opacity).toBe(0.25)
    expect(pose.get(field)).toEqual({ opacity: 0.0625, x: -13, y: 5, hidden: false })
  })

  it('melder skjult når opasiteten er 0 her eller over', () => {
    const { slide, a, b, group } = keyframeTestDeck()
    const pose = resolve(slide, { [group.id]: { opacity: 0 } })
    expect(pose.get(b.id)).toMatchObject({ opacity: 0, hidden: true })
    expect(pose.get(a.id)?.hidden).toBe(false)
  })

  it('løser kantnavn til like utenfor sliden, også når gruppen over er flyttet', () => {
    const { slide, a, root } = keyframeTestDeck()
    // Kortet dekker 32–792 med skyggen.
    expect(resolve(slide, { [a.id]: { x: 'left' } }).get(a.id)).toEqual({ opacity: 1, x: -792, y: 0, hidden: true })
    expect(resolve(slide, { [root.id]: { x: 100 }, [a.id]: { x: 'left' } }).get(a.id)).toMatchObject({ x: -792, hidden: true })
    expect(resolve(slide, { [a.id]: { x: -791 } }).get(a.id)?.hidden).toBe(false)
  })

  it('begrenser et tall som går lenger enn geometrien nå tillater', () => {
    const { slide, a } = keyframeTestDeck()
    expect(resolve(slide, { [a.id]: { x: 5000, y: -5000 } }).get(a.id)).toEqual({ opacity: 1, x: 1568, y: -863, hidden: true })
  })

  it('melder et tittelpanel som er nede, og teksten i det, som skjult – ikke innholdet', () => {
    const { slide, a } = keyframeTestDeck()
    const pose = resolve(slide, { [`${a.id}#title`]: { panel: 'down' } })
    expect(pose.get(`${a.id}#title`)).toMatchObject({ opacity: 1, hidden: true })
    expect(pose.get(`${a.id}#title-text`)?.hidden).toBe(true)
    expect(pose.get(`${a.id}#body`)?.hidden).toBe(false)
  })

  it('virker for en inndeling', () => {
    const section = createSection({ title: 'Del', subtitle: 'Under' })
    const pose = poseOf(section, { elements: { __section_subtitle__: { y: 'bottom' } } })
    const resolved = resolvePose(section, pose, elementFrames(section, frameGeometry(defaultTheme()), pose))
    // Rammen begynner 37 px fra toppen, så 863 px ned er helt utenfor.
    expect(resolved.get('__section_subtitle__')).toEqual({ opacity: 1, x: 0, y: 863, hidden: true })
    expect(resolved.get('__section_title__')?.hidden).toBe(false)
  })
})
