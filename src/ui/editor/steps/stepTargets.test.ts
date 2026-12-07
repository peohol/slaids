import { describe, expect, it } from 'vitest'
import { createImage, createUntitledCard, createVideo } from '../../../domain/content'
import type { ContentSlide, LayoutNode, ZoneContent } from '../../../domain/types'
import { enclosingGroup, groupHasVideo, isGroupTarget, nodeOfTarget, targetOfLeaf } from './stepTargets'

const leaf = (id: string, content: ZoneContent | null): LayoutNode => ({ id, kind: 'leaf', content })
const split = (id: string, children: LayoutNode[]): LayoutNode => ({
  id,
  kind: 'split',
  axis: 'x',
  weights: children.map(() => 1),
  children,
})

const card = { ...createUntitledCard(), id: 'card' }
const image = { ...createImage(), id: 'image' }
const video = { ...createVideo(), id: 'video' }
const slide: ContentSlide = {
  id: 's',
  kind: 'content',
  title: null,
  root: split('root', [leaf('l-card', card), split('inner', [leaf('l-image', image), leaf('l-video', video)]), leaf('l-empty', null)]),
}

describe('mål sett fra scenen', () => {
  it('gir innholdets id for en endesone med et element, og ingenting for video eller tom sone', () => {
    expect(targetOfLeaf(slide, 'l-card')).toBe('card')
    expect(targetOfLeaf(slide, 'l-image')).toBe('image')
    expect(targetOfLeaf(slide, 'l-video')).toBeNull()
    expect(targetOfLeaf(slide, 'l-empty')).toBeNull()
    expect(targetOfLeaf(slide, 'inner')).toBeNull()
  })

  it('finner noden et mål tegnes i, for elementer og grupper, og aldri for en endesones egen id', () => {
    expect(nodeOfTarget(slide.root, 'image')).toBe('l-image')
    expect(nodeOfTarget(slide.root, 'inner')).toBe('inner')
    expect(nodeOfTarget(slide.root, 'l-image')).toBeNull()
    expect(nodeOfTarget(slide.root, 'gone')).toBeNull()
  })

  it('går ett nivå opp i hierarkiet om gangen, og stopper på hele sliden', () => {
    expect(enclosingGroup(slide, 'image')).toBe('inner')
    expect(enclosingGroup(slide, 'inner')).toBe('root')
    expect(enclosingGroup(slide, 'card')).toBe('root')
    expect(enclosingGroup(slide, 'root')).toBeNull()
  })

  it('kjenner igjen grupper og merker dem som har en video under seg', () => {
    expect(isGroupTarget(slide, 'inner')).toBe(true)
    expect(isGroupTarget(slide, 'card')).toBe(false)
    expect(groupHasVideo(slide, 'inner')).toBe(true)
    expect(groupHasVideo(slide, 'root')).toBe(true)
    expect(groupHasVideo(slide, 'card')).toBe(false)
  })
})
