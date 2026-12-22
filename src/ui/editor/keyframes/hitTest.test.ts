import { describe, expect, it } from 'vitest'
import type { Rect } from '../../../domain/types'
import { levelsAt, pressSelection, shiftPressSelection, type HitElement, type HitScene } from './hitTest'

const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height })

/** Tittel øverst, et bilde til venstre og et kort med tittel til høyre, de to siste i en gruppe. */
const elements: HitElement[] = [
  { id: 'title', parentId: null, group: false },
  { id: 'title#text', parentId: 'title', group: false, sameAs: 'title' },
  { id: 'group', parentId: null, group: true },
  { id: 'image', parentId: 'group', group: false },
  { id: 'card', parentId: 'group', group: false },
  { id: 'card#title', parentId: 'card', group: false },
  { id: 'card#title-text', parentId: 'card#title', group: false },
  { id: 'card#body', parentId: 'card', group: false },
]
const frames = new Map<string, Rect>([
  ['title', rect(50, 30, 1500, 80)],
  ['title#text', rect(60, 40, 600, 60)],
  ['group', rect(50, 150, 1500, 700)],
  ['image', rect(50, 150, 700, 700)],
  ['card', rect(800, 150, 750, 700)],
  ['card#title', rect(800, 150, 750, 90)],
  ['card#title-text', rect(820, 160, 400, 60)],
  ['card#body', rect(800, 240, 750, 610)],
])
const scene = (change: Partial<HitScene> = {}): HitScene => ({ elements, frames, hidden: () => false, ...change })

describe('nivåene under pekeren', () => {
  it('går fra kortet til tittelpanelet til teksten, uten gruppen rundt', () => {
    expect(levelsAt(scene(), 900, 190)).toEqual(['card', 'card#title', 'card#title-text'])
    expect(levelsAt(scene(), 1400, 190)).toEqual(['card', 'card#title'])
    expect(levelsAt(scene(), 900, 500)).toEqual(['card', 'card#body'])
  })

  it('gir ett nivå når to er samme visuelle objekt', () => {
    expect(levelsAt(scene(), 100, 60)).toEqual(['title'])
  })

  it('gir gruppen når den og det ene innholdet under den er samme objekt', () => {
    const alone: HitElement[] = [
      { id: 'group', parentId: null, group: true },
      { id: 'image', parentId: 'group', group: false, sameAs: 'group' },
    ]
    expect(levelsAt(scene({ elements: alone }), 100, 300)).toEqual(['group'])
  })

  it('er tomt i mellomrommet mellom sonene og der ingen ramme er kjent', () => {
    expect(levelsAt(scene(), 775, 400)).toEqual([])
    expect(levelsAt(scene({ frames: new Map() }), 100, 300)).toEqual([])
  })

  it('velger det øverste ved overlapp, men det synlige foran det skjulte', () => {
    // Bildet er forskjøvet inn over kortet; kortet tegnes sist og ligger øverst.
    const moved = new Map(frames).set('image', rect(600, 150, 700, 700))
    expect(levelsAt(scene({ frames: moved }), 900, 500)[0]).toBe('card')
    expect(levelsAt(scene({ frames: moved, hidden: (id) => id.startsWith('card') }), 900, 500)).toEqual(['image'])
  })

  it('treffer et skjult element når ingenting synlig ligger der', () => {
    expect(levelsAt(scene({ hidden: () => true }), 100, 300)).toEqual(['image'])
  })
})

describe('valget', () => {
  const levels = ['card', 'card#title', 'card#title-text']

  it('går ett nivå dypere for hvert trykk samme sted, og så tilbake til helheten', () => {
    let selection: string[] = []
    const seen: string[] = []
    for (let press = 0; press < 4; press += 1) {
      selection = pressSelection(levels, selection)
      seen.push(...selection)
    }
    expect(seen).toEqual(['card', 'card#title', 'card#title-text', 'card'])
  })

  it('begynner på helheten når noe annet, flere eller gruppen rundt er valgt', () => {
    expect(pressSelection(levels, ['image'])).toEqual(['card'])
    expect(pressSelection(levels, ['group'])).toEqual(['card'])
    expect(pressSelection(levels, ['card', 'image'])).toEqual(['card'])
  })

  it('tømmes av et trykk utenfor alt, men ikke med Shift', () => {
    expect(pressSelection([], ['card'])).toEqual([])
    expect(shiftPressSelection([], ['card'])).toEqual(['card'])
  })

  it('legger til og tar bort med Shift', () => {
    expect(shiftPressSelection(levels, ['image'])).toEqual(['image', 'card'])
    expect(shiftPressSelection(levels, ['image', 'card'])).toEqual(['image'])
    expect(shiftPressSelection(levels, ['card#title', 'image'])).toEqual(['image'])
  })
})
