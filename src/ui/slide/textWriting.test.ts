/**
 * Stegene i skriveeffekten (§ 24.2 H), regnet ut for hånd fra oppdiktede mål.
 * Målingen av ekte tekst prøves i `e2e/keyframes-writing.spec.ts`.
 */

import { describe, expect, it } from 'vitest'
import { UNWRITTEN_CLIP, WRITTEN_CLIP, blockClips, graphemes, reachedStates, writingClips, writingKeyframes, type WritingStep } from './textWriting'

const step = (left: number, top: number, right: number, bottom: number): WritingStep => ({ rect: { left, top, right, bottom }, edge: right, cell: null })
/** En boks på 200 × 60. Det som stikker ut av den, får 100 på hver side. */
const BOX = { left: 0, top: 0, right: 200, bottom: 60 }

describe('stegene i skriveeffekten', () => {
  it('teller tegn slik et menneske gjør', () => {
    expect(graphemes('Blåbær')).toHaveLength(6)
    expect(graphemes('e\u0301')).toHaveLength(1)
    expect(graphemes('👩‍👩‍👧🇳🇴👍🏽')).toHaveLength(3)
  })

  it('en linje avdekkes til kanten av tegnet, linjen over er hel, og siste steg er alt', () => {
    // To tegn på første linje, det andre hevet, og to på neste. Linjene møtes i 22.
    const clips = writingClips([step(0, 0, 10, 20), step(10, -4, 16, 8), step(0, 24, 10, 44), step(10, 24, 20, 44)], BOX)
    expect(clips).toHaveLength(5)
    expect(clips[0]).toBe(UNWRITTEN_CLIP)
    expect(clips[1]).toBe('path("M-100 -104L10 -104L10 22L-100 22Z")')
    expect(clips[2]).toBe('path("M-100 -104L300 -104L300 22L-100 22Z")')
    expect(clips[3]).toBe('path("M-100 -104L300 -104L300 22L-100 22ZM-100 21.5L10 21.5L10 160L-100 160Z")')
    expect(clips[4]).toBe(WRITTEN_CLIP)
  })

  it('blokkene skrives etter hverandre, og bare den som skrives, har en form, regnet fra sitt eget hjørne', () => {
    const blocks = [
      { box: { left: 0, top: 0, right: 200, bottom: 20 }, steps: [step(0, 0, 10, 20), step(10, 0, 20, 20)] },
      // En tom blokk har ingen steg.
      { box: { left: 0, top: 20, right: 200, bottom: 40 }, steps: [] },
      { box: { left: 4, top: 40, right: 200, bottom: 60 }, steps: [step(4, 40, 10, 60), step(10, 40, 20, 60)] },
    ]
    expect(blockClips(blocks)).toEqual([
      [UNWRITTEN_CLIP, 'path("M-100 -100L10 -100L10 120L-100 120Z")', WRITTEN_CLIP, WRITTEN_CLIP, WRITTEN_CLIP],
      [UNWRITTEN_CLIP, UNWRITTEN_CLIP, WRITTEN_CLIP, WRITTEN_CLIP, WRITTEN_CLIP],
      [UNWRITTEN_CLIP, UNWRITTEN_CLIP, UNWRITTEN_CLIP, 'path("M-100 -100L6 -100L6 120L-100 120Z")', WRITTEN_CLIP],
    ])
  })

  it('rammen til en celle kommer med det første steget i cellen, og alt er nådd til slutt', () => {
    expect(reachedStates(1, 3)).toEqual(['0', '0', '1', '1'])
    // En tom celle til slutt har ingen egne steg.
    expect(reachedStates(3, 3)).toEqual(['0', '0', '0', '1'])
  })

  it('kanten heller med kursiv skrift, om grunnlinjen', () => {
    // Grunnlinjen er 80 % ned, altså i 16 på den første linjen. Kanten der er 10.
    const italic = [step(0, 0, 10, 20), step(10, 0, 20, 20), step(0, 30, 10, 50)].map((one) => ({ ...one, italic: true }))
    const [, first] = writingClips(italic, BOX)
    // Linjen slutter i 25: 9 under grunnlinjen, altså 10 − 9 × 0,22.
    expect(first).toBe('path("M-100 -100L35.52 -100L8.02 25L-100 25Z")')
  })

  it('en tom tekst har ingenting å skrive', () => {
    expect(writingKeyframes(writingClips([], BOX), 0, 1)).toEqual([])
  })

  it('hvert steg står like lenge, og en bevegelse som snus, går fra steget som vises', () => {
    const clips = ['0', '1', '2', '3', '4']
    const shown = (from: number, to: number) => writingKeyframes(clips, from, to).map(({ clipPath }) => clipPath)
    expect(shown(0, 1)).toEqual(['0', '1', '2', '3', '4'])
    expect(writingKeyframes(clips, 0, 1).map(({ offset }) => offset)).toEqual([0, 0.25, 0.5, 0.75, 1])
    expect(shown(1, 0)).toEqual(['4', '3', '2', '1', '0'])
    // Skrevet 2,6 steg: to vises. Visket til 2,6 steg gjenstår: tre vises.
    expect(shown(0.65, 0)).toEqual(['2', '1', '0'])
    expect(shown(0.65, 1)).toEqual(['3', '4'])
  })
})
