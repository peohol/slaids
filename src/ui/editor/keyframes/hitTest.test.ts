import { describe, expect, it } from 'vitest'
import { createTitledCard, createUntitledCard } from '../../../domain/content'
import { computeSlideGeometry } from '../../../domain/geometry'
import { frameGeometry } from '../../../domain/keyframes/offsets'
import { poseOf } from '../../../domain/keyframes/pose'
import type { ElementState } from '../../../domain/keyframes/types'
import { createLeaf, createSplit } from '../../../domain/layout'
import { createSlide, defaultTheme } from '../../../domain/presentation'
import { hitTargets, levelsAt, pressSelection, shiftPressSelection, type HitTarget } from './hitTest'

const target = (
  id: string,
  kind: HitTarget['kind'],
  parentId: string | null,
  [x, y, width, height]: [number, number, number, number],
  rest: Partial<HitTarget> = {},
): HitTarget => ({ id, kind, parentId, sameAs: null, box: { x, y, width, height }, home: { x, y, width, height }, name: id, hidden: false, ...rest })

/** Tittel øverst, et bilde til venstre og et kort med tittel til høyre, de to siste i en gruppe. */
const TARGETS: HitTarget[] = [
  target('title', 'title', null, [50, 30, 1500, 80]),
  target('title#text', 'title-text', 'title', [60, 40, 600, 60], { sameAs: 'title' }),
  target('group', 'group', null, [50, 150, 1500, 700]),
  target('image', 'content', 'group', [50, 150, 700, 700]),
  target('card', 'content', 'group', [800, 150, 750, 700]),
  target('card#title', 'card-title', 'card', [800, 150, 750, 90]),
  target('card#title-text', 'card-title-text', 'card#title', [820, 160, 400, 60]),
  target('card#body', 'card-body', 'card', [800, 240, 750, 610]),
]
const changed = (change: (target: HitTarget) => Partial<HitTarget>): HitTarget[] =>
  TARGETS.map((entry) => ({ ...entry, ...change(entry) }))

describe('nivåene under pekeren', () => {
  it('går fra kortet til tittelpanelet til teksten, uten gruppen rundt', () => {
    expect(levelsAt(TARGETS, 900, 190)).toEqual(['card', 'card#title', 'card#title-text'])
    expect(levelsAt(TARGETS, 1400, 190)).toEqual(['card', 'card#title'])
    expect(levelsAt(TARGETS, 900, 500)).toEqual(['card', 'card#body'])
  })

  it('gir ett nivå når to er samme visuelle objekt', () => {
    expect(levelsAt(TARGETS, 100, 60)).toEqual(['title'])
  })

  it('er tomt i mellomrommet mellom sonene', () => {
    expect(levelsAt(TARGETS, 775, 400)).toEqual([])
  })

  it('velger det øverste ved overlapp, men det synlige foran det skjulte', () => {
    // Bildet er forskjøvet inn over kortet; kortet tegnes sist og ligger øverst.
    const box = { x: 600, y: 150, width: 700, height: 700 }
    expect(levelsAt(changed(({ id }) => (id === 'image' ? { box } : {})), 900, 500)[0]).toBe('card')
    const cardHidden = changed(({ id }) => (id === 'image' ? { box } : { hidden: id.startsWith('card') }))
    expect(levelsAt(cardHidden, 900, 500)).toEqual(['image'])
  })

  it('treffer et skjult element når ingenting synlig ligger der', () => {
    expect(levelsAt(changed(() => ({ hidden: true })), 100, 300)).toEqual(['image'])
  })
})

describe('det som kan treffes på en ekte slide', () => {
  const theme = defaultTheme()
  const left = createLeaf(createUntitledCard())
  const right = createLeaf(createTitledCard())
  const slide = { ...createSlide(), title: null, root: createSplit('x', [1, 1], [left, right]) }
  const cards = { left: left.content!.id, right: right.content!.id }
  const zones = computeSlideGeometry(slide, frameGeometry(theme).options).rects
  const zone = zones.get(left.id)!
  const at = (elements: Record<string, ElementState>, x: number, y: number) =>
    levelsAt(hitTargets(slide, theme, frameGeometry(theme), poseOf(slide, { elements })), x, y)

  it('er flaten på hvert kort, ikke skyggen: ytterkanten hører til kortet selv, og mellomrommet til ingen', () => {
    const middle = zone.y + zone.height / 2
    expect(at({}, zone.x + zone.width - 1, middle)[0]).toBe(cards.left)
    expect(at({}, zones.get(right.id)!.x + 1, middle)[0]).toBe(cards.right)
    expect(at({}, (zone.x + zone.width + zones.get(right.id)!.x) / 2, middle)).toEqual([])
  })

  it('følger forskyvningen, også for delene inni', () => {
    const inside = { x: zone.x + 10, y: zone.y + 10 }
    const moved = { [cards.left]: { y: 200 } }
    expect(at(moved, inside.x, inside.y)).toEqual([])
    expect(at(moved, inside.x, inside.y + 200)[0]).toBe(cards.left)
    // Midt i kortet ligger delfeltet under kortet, der det er flyttet til.
    const deep = at(moved, zone.x + zone.width / 2, zone.y + zone.height / 2 + 200)
    expect(deep).toHaveLength(2)
    expect(deep[1]).toContain(`${cards.left}#field:`)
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
