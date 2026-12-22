import { describe, expect, it } from 'vitest'
import type { ContentSlide, PresentationSteps } from '../types'
import { stepsToKeyframes } from './fromSteps'
import { keyframesRefusal } from './integrity'
import { keyframeTestDeck } from './testSlide'

function converted(build: (ids: Record<'a' | 'b' | 'c' | 'group', string>) => PresentationSteps) {
  const { slide, a, b, c, group } = keyframeTestDeck()
  const ids = { a: a.id, b: b.id, c: c.id, group: group.id }
  const stepped: ContentSlide = { ...slide, presentationSteps: build(ids) }
  return { ids, slide: stepped, keyframes: stepsToKeyframes(stepped) }
}

describe('stepsToKeyframes', () => {
  it('gir utgangstilstanden og ett nøkkelbilde per trinn, med trinnenes id-er', () => {
    const { slide, ids, keyframes } = converted(({ a, group }) => ({
      steps: [
        { id: 's1', actions: [{ kind: 'reveal', targets: [a], durationMs: 300 }] },
        { id: 's2', actions: [{ kind: 'reveal', targets: [group], durationMs: 500 }] },
      ],
    }))
    const { a, b, c } = ids
    expect(keyframes).toEqual([
      { id: `${slide.id}#start`, elements: { [a]: { opacity: 0 }, [b]: { opacity: 0 }, [c]: { opacity: 0 } } },
      // 300 ms er standarden og lagres ikke.
      { id: 's1', elements: { [b]: { opacity: 0 }, [c]: { opacity: 0 } } },
      { id: 's2', entry: { durationMs: 500 } },
    ])
    expect(keyframesRefusal(slide, keyframes)).toBeNull()
  })

  it('beholder nedtoningen nøyaktig, og fører den ned på innholdet', () => {
    const { ids, keyframes } = converted(({ a }) => ({
      steps: [
        { id: 's1', actions: [{ kind: 'highlight', targets: [a], dimOpacity: 0.35, durationMs: 200 }] },
        { id: 's2', actions: [{ kind: 'clear-highlight', durationMs: 200 }] },
      ],
    }))
    expect(keyframes[0]).toEqual({ id: keyframes[0].id })
    expect(keyframes[1]).toEqual({ id: 's1', entry: { durationMs: 200 }, elements: { [ids.b]: { opacity: 0.35 }, [ids.c]: { opacity: 0.35 } } })
    expect(keyframes[2]).toEqual({ id: 's2', entry: { durationMs: 200 } })
  })

  it('gir nøkkelbildet den vanligste varigheten og resten sin egen', () => {
    const { ids, keyframes } = converted(({ a, group }) => ({
      steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [group], durationMs: 400 }, { kind: 'reveal', targets: [a], durationMs: 900 }] }],
    }))
    expect(keyframes[1]).toEqual({ id: 's1', entry: { durationMs: 400 }, elements: { [ids.a]: { motion: { durationMs: 900 } } } })
  })

  it('velger den lengste varigheten når to er like vanlige', () => {
    const { ids, keyframes } = converted(({ a, b }) => ({
      steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [a], durationMs: 400 }, { kind: 'reveal', targets: [b], durationMs: 900 }] }],
    }))
    expect(keyframes[1]).toEqual({ id: 's1', entry: { durationMs: 900 }, elements: { [ids.a]: { motion: { durationMs: 400 } } } })
  })

  it('er deterministisk, og tom uten trinn', () => {
    const { slide, keyframes } = converted(({ a }) => ({ steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [a] }] }] }))
    expect(stepsToKeyframes(structuredClone(slide))).toEqual(keyframes)
    expect(stepsToKeyframes(keyframeTestDeck().slide)).toEqual([])
  })
})
