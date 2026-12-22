import { describe, expect, it } from 'vitest'
import { TITLE_NODE_ID } from '../geometry'
import { describeKeyframe } from './describe'
import { cardTitleElementId, cardTitleTextElementId, titleTextElementId } from './elementIds'
import { keyframeTestDeck } from './testSlide'
import type { ElementState } from './types'

type Made = ReturnType<typeof keyframeTestDeck>

/** Beskrivelsene av sekvensen `build` gir, i standardtemaet eller med tittelpille. */
function described(build: (made: Made) => Record<string, ElementState>[], slideTitleStyle: 'text' | 'pill' = 'text'): string[] {
  const made = keyframeTestDeck()
  const slide = { ...made.slide, keyframes: build(made).map((elements, index) => ({ id: `k${index}`, elements })) }
  return slide.keyframes.map((_, index) => describeKeyframe(slide, index, { slideTitleStyle }))
}

describe('describeKeyframe', () => {
  it('sier hva som er annerledes i det første, og hva som skjer i de neste', () => {
    expect(
      described(({ a, b, c }) => [
        { [b.id]: { opacity: 0 }, [c.id]: { opacity: 0 } },
        { [c.id]: { opacity: 0 } },
        { [a.id]: { opacity: 0.3 }, [b.id]: { opacity: 0.3 } },
        { [a.id]: { opacity: 0.3 }, [b.id]: { opacity: 0.3 } },
      ]),
    ).toEqual([
      'Utgangstilstand: «B» og «C» er skjult',
      'Vis «B»',
      'Sett «A» og «B» til 30 % · Vis «C»',
      'Ingen endring',
    ])
  })

  it('nevner det samme som er helt ordinært', () => {
    expect(described(() => [{}])).toEqual(['Utgangstilstand: alt vises i vanlig utforming'])
  })

  it('dekker forskyvning, kanter, grupper og deler av kort', () => {
    expect(
      described(({ a, group }) => [
        { [a.id]: { y: -30 }, [group.id]: { x: 'right' }, [cardTitleElementId(a.id)]: { panel: 'down' } },
        { [cardTitleTextElementId(a.id)]: { written: false } },
        { [a.id]: { x: 20, y: 5 }, [group.id]: { x: 'left', y: 'top' }, [cardTitleElementId(a.id)]: { align: 'right' } },
      ]),
    ).toEqual([
      'Utgangstilstand: «A» er flyttet til x 0, y -30 · tittelpanelet i «A» er nede · gruppen med «B» og «C» er flyttet utenfor høyre kant',
      'Flytt «A» og gruppen med «B» og «C» på plass · Skyv opp tittelpanelet i «A» · Visk ut tittelteksten i «A»',
      'Flytt «A» til x 20, y 5 · Flytt tittelpanelet i «A» til høyre · Skriv tittelteksten i «A» · Flytt gruppen med «B» og «C» utenfor venstre og øvre kant',
    ])
  })

  it('kaller teksten i slidetittelen for tittelen når den ikke har noen pille', () => {
    const written = () => [{ [titleTextElementId(TITLE_NODE_ID)]: { written: false as const } }, {}]
    expect(described(written)[1]).toBe('Skriv slidetittelen')
    expect(described(written, 'pill')[1]).toBe('Skriv teksten i slidetittelen')
  })
})
