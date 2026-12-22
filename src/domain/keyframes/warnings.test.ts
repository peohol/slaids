import { describe, expect, it } from 'vitest'
import { buildKeyframesDeck } from '../../../e2e/keyframesDeck'
import { createTitledCard, createVideo } from '../content'
import { createLeaf, createSplit } from '../layout'
import type { ContentSlide, Presentation } from '../types'
import { videoMedia } from '../video'
import { cardBodyElementId, cardTitleElementId, cardTitleTextElementId } from './elementIds'
import { keyframeTestDeck } from './testSlide'
import type { ElementState } from './types'
import { keyframeWarnings } from './warnings'

type Made = ReturnType<typeof keyframeTestDeck>

function warningsFor(deck: Presentation, slide: ContentSlide, states: Record<string, ElementState>[]) {
  return keyframeWarnings(deck, { ...slide, keyframes: states.map((elements, index) => ({ id: `k${index}`, elements })) })
}

function warnings(build: (made: Made) => Record<string, ElementState>[]) {
  const made = keyframeTestDeck()
  return { made, found: warningsFor(made.deck, made.slide, build(made)) }
}

describe('keyframeWarnings', () => {
  it('sier ingenting om sekvensene i testpresentasjonen, som alle er ment slik de er', () => {
    const { deck } = buildKeyframesDeck()
    expect(deck.slides.flatMap((slide) => keyframeWarnings(deck, slide))).toEqual([])
  })

  it('nevner innhold som aldri vises, én gang, og ikke delene i det', () => {
    const { made, found } = warnings(({ a, group }) => [
      { [a.id]: { opacity: 0 }, [group.id]: { x: 'right' } },
      { [a.id]: { y: 'bottom' }, [group.id]: { opacity: 0 } },
    ])
    expect(found).toEqual([
      { code: 'never-shown', keyframe: null, elementIds: [made.a.id, made.b.id, made.c.id], message: 'Publikum ser aldri «A», «B» og «C».' },
    ])
  })

  it('nevner en del som aldri vises, også en tekst som aldri skrives', () => {
    const { made, found } = warnings(({ a, b }) => [{ [cardTitleTextElementId(a.id)]: { written: false }, [cardTitleElementId(b.id)]: { panel: 'down' } }])
    expect(found.map(({ code, elementIds }) => [code, elementIds])).toEqual([
      ['never-shown', [cardTitleTextElementId(made.a.id), cardTitleElementId(made.b.id)]],
    ])
  })

  it('nevner et nøkkelbilde som er likt det forrige', () => {
    const { found } = warnings(({ a }) => [{}, { [a.id]: { opacity: 0.5 } }, { [a.id]: { opacity: 0.5 } }])
    expect(found.map(({ code, keyframe }) => [code, keyframe])).toEqual([['no-change', 3]])
  })

  it('nevner en endring på noe som er skjult av et element over det, og hva som skjuler det', () => {
    const { made, found } = warnings(({ a, b, group }) => [
      { [group.id]: { opacity: 0 }, [b.id]: { opacity: 0 }, [a.id]: { opacity: 0 }, [cardBodyElementId(a.id)]: { opacity: 0 } },
      { [group.id]: { opacity: 0 }, [a.id]: { opacity: 0 }, [cardBodyElementId(a.id)]: { opacity: 0.5 } },
      {},
    ])
    expect(found).toEqual([
      {
        code: 'change-hidden',
        keyframe: 2,
        elementIds: [cardBodyElementId(made.a.id)],
        message: 'Nøkkelbilde 2 endrer innholdet i «A», men publikum ser det ikke, fordi «A» er skjult.',
      },
      {
        code: 'change-hidden',
        keyframe: 2,
        elementIds: [made.b.id],
        message: 'Nøkkelbilde 2 endrer «B», men publikum ser det ikke, fordi gruppen med «B» og «C» er skjult.',
      },
    ])
  })

  it('godtar at kortet og en del av det kommer frem samtidig', () => {
    const { found } = warnings(({ a }) => [{ [a.id]: { opacity: 0 }, [cardBodyElementId(a.id)]: { opacity: 0 } }, {}])
    expect(found).toEqual([])
  })
})

describe('noe som dekker en video', () => {
  const media = videoMedia({ provider: 'youtube', videoId: 'dQw4w9WgXcQ' }, {}, 'Opptak')
  if (!media.ok) throw new Error('ugyldig video')
  const video = createVideo(media.value)
  const before = createTitledCard('Før')
  const after = createTitledCard('Etter')
  const { deck, slide } = keyframeTestDeck()
  // Tre like brede soner. En forskyvning på 500 px legger et kort over naboen.
  const row = { ...slide, root: createSplit('x', [1, 1, 1], [createLeaf(before), createLeaf(video), createLeaf(after)]) }
  const found = (...states: Record<string, ElementState>[]) =>
    warningsFor(deck, row, states).map(({ code, keyframe, elementIds }) => [code, keyframe, elementIds])

  it('varsler der dekkingen begynner, om det som tegnes over videoen', () => {
    expect(found({}, { [after.id]: { x: -500 } }, { [after.id]: { x: -480 } })).toEqual([['covers-video', 2, [after.id, video.id]]])
  })

  it('varsler ikke om det som ligger under, er skjult eller bare står ved siden av', () => {
    expect(found({}, { [before.id]: { x: 500 } })).toEqual([])
    expect(found({}, { [after.id]: { x: -500, opacity: 0 } })).toEqual([])
    expect(found({}, { [after.id]: { y: 100 } })).toEqual([])
    expect(found({ [after.id]: { x: -500 }, [video.id]: { opacity: 0 } }, {})).toEqual([])
  })

  it('varsler når videoen selv er flyttet inn under noe', () => {
    expect(found({}, { [video.id]: { x: 500 } })).toEqual([['covers-video', 2, [after.id, video.id]]])
  })
})
