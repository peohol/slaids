/**
 * Trinn fra før v33 som nøkkelbilder (§ 24.2 L). Forventningene er regnet for
 * hånd fra reglene trinnene ble spilt av med. Hele testdekket med trinn prøves i
 * `domain/keyframesTestDeck.test.ts`.
 */

import { describe, expect, it } from 'vitest'
import { keyframesRefusal } from './integrity'
import { stepsToKeyframes, type LegacySteps } from './legacySteps'
import { keyframeTestDeck } from './testSlide'

function converted(build: (ids: Record<'a' | 'b' | 'c' | 'group' | 'root', string>) => LegacySteps) {
  const { slide, a, b, c, group, root } = keyframeTestDeck()
  const ids = { a: a.id, b: b.id, c: c.id, group: group.id, root: root.id }
  const stepped = { ...slide, presentationSteps: build(ids) }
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

  /** Opasiteten til A, B og C i hvert nøkkelbilde. */
  const opacities = (build: Parameters<typeof converted>[0]) => {
    const { ids, keyframes } = converted(build)
    return keyframes.map(({ elements }) => [ids.a, ids.b, ids.c].map((id) => elements?.[id]?.opacity ?? 1))
  }

  it('lar det nærmeste målet gjelde når et trinn både avdekker og skjuler', () => {
    // Hele sliden avdekkes, men gruppen skjules, og C i den avdekkes likevel.
    expect(
      opacities(({ root, group, c }) => ({
        steps: [{ id: 's1', actions: [{ kind: 'hide', targets: [group] }, { kind: 'reveal', targets: [root, c] }] }],
      })),
    ).toEqual([[0, 1, 0], [1, 0, 1]])
  })

  it('følger en egen utgangstilstand, den nærmeste først', () => {
    expect(
      opacities(({ a, b, group }) => ({
        steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [a] }] }],
        initialVisibility: { [a]: 'visible', [group]: 'hidden', [b]: 'visible' },
      })),
    ).toEqual([[1, 1, 0], [1, 1, 0]])
  })

  it('toner ned de andre bare så lenge noe av det fremhevede er synlig', () => {
    expect(
      opacities(({ a, b }) => ({
        steps: [
          { id: 's1', actions: [{ kind: 'highlight', targets: [a] }] },
          { id: 's2', actions: [{ kind: 'hide', targets: [a] }] },
          { id: 's3', actions: [{ kind: 'reveal', targets: [a] }] },
          { id: 's4', actions: [{ kind: 'highlight', targets: [b] }] },
        ],
      })),
    ).toEqual([[1, 1, 1], [1, 0.3, 0.3], [0, 1, 1], [1, 0.3, 0.3], [0.3, 1, 0.3]])
  })

  it('bruker standardvarighetene trinnene hadde, og fremhevingens på det som bare tones', () => {
    const { ids, keyframes } = converted(({ a, b }) => ({
      steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [a] }, { kind: 'highlight', targets: [b] }] }],
    }))
    // A avdekkes (150 ms) og tones ned av fremhevingen; C tones bare ned (200 ms).
    expect(keyframes[1]).toEqual({
      id: 's1',
      entry: { durationMs: 200 },
      elements: { [ids.a]: { opacity: 0.3, motion: { durationMs: 150 } }, [ids.c]: { opacity: 0.3 } },
    })
  })

  it('ser bort fra mål som ikke finnes, og trinn som ikke har noe igjen å gjøre', () => {
    const { ids, keyframes } = converted(({ b }) => ({
      steps: [
        { id: 's1', actions: [{ kind: 'reveal', targets: ['borte'] }] },
        { id: 's2', actions: [{ kind: 'reveal', targets: ['borte', b] }, { kind: 'hide', targets: ['borte'] }] },
      ],
      initialVisibility: { borte: 'hidden' },
    }))
    expect(keyframes.map(({ id, elements }) => [id, elements])).toEqual([
      [expect.stringMatching(/#start$/), { [ids.b]: { opacity: 0 } }],
      ['s2', undefined],
    ])
    expect(converted(() => ({ steps: [{ id: 's1', actions: [{ kind: 'hide', targets: ['borte'] }] }] })).keyframes).toEqual([])
  })

  it('gir ingen nøkkelbilder for noe som ikke er trinn', () => {
    const { slide } = keyframeTestDeck()
    for (const presentationSteps of [null, [], { steps: [{ id: 's1', actions: [{ kind: 'spin', targets: [] }] }] }]) {
      expect(stepsToKeyframes({ ...slide, presentationSteps })).toEqual([])
    }
  })
})
