import { describe, expect, it } from 'vitest'
import { createCaption, createCardBody, createContainer, createImagePanel, createNegativeSpace, createTitledImageCard, createUntitledCard, createVideo } from '../content'
import { createLeaf, createSplit } from '../layout'
import { createInteractiveSlide, createSection, createSlide } from '../presentation'
import type { ContentSlide, LayoutNode } from '../types'
import { slideElements } from './elements'
import { keyframeTestDeck } from './testSlide'

const bare = (root: LayoutNode): ContentSlide => createSlide({ hasTitle: false, root })
const ids = (slide: ContentSlide) => slideElements(slide).map((element) => element.id)

describe('slideElements', () => {
  it('gir hele hierarkiet i lesefølge, hvert element etter det over seg', () => {
    const { slide, a, b, c, group, root } = keyframeTestDeck()
    const card = (content: typeof a, parent: string) => [
      [content.id, 'object', parent],
      [`${content.id}#title`, 'card-title', content.id],
      [`${content.id}#title-text`, 'text', `${content.id}#title`],
      [`${content.id}#body`, 'panel', content.id],
      [`${content.id}#field:${content.body.subfields[0].id}`, 'text', `${content.id}#body`],
    ]
    expect(slideElements(slide).map((e) => [e.id, e.elementClass, e.parentId])).toEqual([
      ['__title__', 'title', null],
      ['__title__#text', 'text', '__title__'],
      [root.id, 'object', null],
      ...card(a, root.id),
      [group.id, 'object', root.id],
      ...card(b, group.id),
      ...card(c, group.id),
    ])
  })

  it('tar ikke med luft, tomme soner eller grupper av bare det, og aldri en endesones node-id', () => {
    const card = createUntitledCard()
    const leaf = createLeaf(card)
    const empty = createSplit('y', [1, 1], [createLeaf(createNegativeSpace()), createLeaf()])
    const root = createSplit('x', [1, 1], [leaf, empty])
    expect(ids(bare(root))).toEqual([root.id, card.id, `${card.id}#field:${card.body.subfields[0].id}`])
  })

  it('tar med video, bilde og bildetekst', () => {
    const image = { ...createTitledImageCard(), image: { ...createImagePanel(), caption: createCaption() } }
    const video = createVideo()
    const slide = bare(createSplit('x', [1, 1], [createLeaf(image), createLeaf(video)]))
    expect(ids(slide).slice(1)).toEqual([image.id, `${image.id}#title`, `${image.id}#title-text`, `${image.id}#body`, `${image.id}#caption`, video.id])
    expect(slideElements(slide).find((e) => e.id === `${image.id}#caption`)?.parentId).toBe(`${image.id}#body`)
  })

  it('sier hvilke nivåer som er samme visuelle objekt', () => {
    const one = createContainer()
    const two = createContainer(createCardBody(2))
    const inner = createSplit('y', [1, 1], [createLeaf(one), createLeaf()])
    const slide = bare(createSplit('x', [1, 1], [inner, createLeaf(two)]))
    const same = new Map(slideElements(slide).map((e) => [e.id, e.sameAs]))
    expect(same.get(inner.id)).toBe(one.id)
    expect(same.get(`${one.id}#field:${one.body.subfields[0].id}`)).toBe(one.id)
    expect(same.get(slide.root.id)).toBeNull()
    for (const field of two.body.subfields) expect(same.get(`${two.id}#field:${field.id}`)).toBeNull()
  })

  it('slår sammen slidetittelen og teksten bare når tittelen er ren tekst', () => {
    const slide = createSlide({ title: 'Hei' })
    const textOf = (style: 'text' | 'pill' | 'edge-pill') =>
      slideElements(slide, { slideTitleStyle: style }).find((e) => e.id === '__title__#text')?.sameAs
    expect(textOf('text')).toBe('__title__')
    expect(textOf('pill')).toBeNull()
    expect(textOf('edge-pill')).toBeNull()
  })

  it('gir en inndeling tittel og undertittel, og andre slidetyper ingenting', () => {
    expect(slideElements(createSection({ title: 'Del' })).map((e) => [e.id, e.elementClass, e.empty])).toEqual([
      ['__section_title__', 'object', false],
      ['__section_title__#text', 'text', false],
      ['__section_subtitle__', 'object', true],
      ['__section_subtitle__#text', 'text', true],
    ])
    expect(slideElements(createInteractiveSlide({ name: 'App', fileName: 'a.html', html: '<p></p>' }))).toEqual([])
  })
})
