/**
 * Videokommandoer (§ 26.1, 1A.1).
 *
 * Regelen som testes: en video er en referanse som følger med uendret – med nye
 * id-er der det trengs – gjennom kopiering, flytting, sandkasse og angre, og en
 * kommando som setter video kaster aldri annet innhold. Hver avvisning lar
 * presentasjonen være det samme objektet.
 */

import { describe, expect, it } from 'vitest'
import { createContentOfKind, createTitledCard, createVideo } from '../content'
import { availableContentKinds } from '../contentSize'
import { findLeaf, collectLeaves } from '../layout'
import { createPresentation } from '../presentation'
import { paragraphDoc } from '../richdoc'
import { contentAt } from '../testDecks'
import type { Presentation, VideoMedia, VideoSlide } from '../types'
import { videoMedia } from '../video'
import {
  addVideoSlide,
  copyZoneContent,
  deleteSlide,
  duplicateSlide,
  moveSlide,
  moveSlideToSandbox,
  moveZoneContentToSandbox,
  placeSandboxItem,
  setContentKind,
  setVideoSlide,
  setZoneContent,
  setVideoAt,
  setZoneVideo,
  splitLeaf,
  videoAt,
} from './index'
import { authoredPage, autoplayVideoKeys, pageVideos } from '../pages'

const ID = 'M7lc1UVf-VE'

function video(overrides: Partial<VideoMedia['playback']> = {}, label?: string, id = ID): VideoMedia {
  const result = videoMedia({ provider: 'youtube', videoId: id }, overrides, label)
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  return result.value
}

function refusalCode(result: { ok: boolean; error?: { code: string } }): string {
  if (result.ok || !result.error) throw new Error('Forventet en avvisning.')
  return result.error.code
}

function base(): Presentation {
  return createPresentation({ title: 'Video' })
}

function videoSlideAt(presentation: Presentation, index: number): VideoSlide {
  const slide = presentation.slides[index]
  if (slide?.kind !== 'video') throw new Error(`Slide ${index} er ikke en videoslide`)
  return slide
}

/** Dekket med én innholdsslide uten tittel, så hele flaten er én sone. */
function zoneTarget(presentation: Presentation) {
  const slide = contentAt(presentation, 1)
  return { slideId: slide.id, nodeId: slide.root.id }
}

describe('videoslides', () => {
  it('legges til med en gyldig video, aldri foran forsiden', () => {
    const deck = base()
    const next = unwrap(addVideoSlide(deck, { video: video({}, 'Demo') }))
    expect(next.slides).toHaveLength(3)
    expect(videoSlideAt(next, 2).video).toEqual(video({}, 'Demo'))
    expect(refusalCode(addVideoSlide(deck, { video: video(), index: 0 }))).toBe('FIRST_SLIDE_MUST_BE_SECTION')
    const broken = { ...video(), source: { provider: 'youtube' as const, videoId: 'x' } }
    expect(refusalCode(addVideoSlide(deck, { video: broken }))).toBe('INVALID_VIDEO')
  })

  it('endres bare med en gyldig video, og samme verdi er ingen endring', () => {
    const deck = unwrap(addVideoSlide(base(), { video: video() }))
    const slideId = videoSlideAt(deck, 2).id
    expect(unwrap(setVideoSlide(deck, slideId, video()))).toBe(deck)
    const next = unwrap(setVideoSlide(deck, slideId, video({ muted: true })))
    expect(videoSlideAt(next, 2).video.playback.muted).toBe(true)
    const bad = video({ startSeconds: 9 })
    bad.playback.endSeconds = 3
    expect(refusalCode(setVideoSlide(deck, slideId, bad))).toBe('INVALID_VIDEO')
    expect(refusalCode(setVideoSlide(deck, deck.slides[1].id, video()))).toBe('NOT_A_VIDEO_SLIDE')
  })

  it('kopieres, flyttes og slettes som andre slides, med ny id', () => {
    const deck = unwrap(addVideoSlide(base(), { video: video({ startSeconds: 4 }, 'Klipp') }))
    const original = videoSlideAt(deck, 2)
    const copied = unwrap(duplicateSlide(deck, original.id))
    const copy = videoSlideAt(copied, 3)
    expect(copy.id).not.toBe(original.id)
    expect(copy.video).toEqual(original.video)
    expect(copy.video).not.toBe(original.video)

    const moved = unwrap(moveSlide(deck, original.id, 1))
    expect(videoSlideAt(moved, 1).id).toBe(original.id)
    expect(moved.slides[0].kind).toBe('section')
    expect(refusalCode(moveSlide(deck, original.id, 0))).toBe('FIRST_SLIDE_MUST_BE_SECTION')

    expect(unwrap(deleteSlide(deck, original.id)).slides).toHaveLength(2)
  })

  it('kan ikke parkeres som hel slide i sandkassen', () => {
    const deck = unwrap(addVideoSlide(base(), { video: video() }))
    expect(refusalCode(moveSlideToSandbox(deck, videoSlideAt(deck, 2).id))).toBe('NOT_A_CONTENT_SLIDE')
  })
})

describe('videosoner', () => {
  it('gjør en tom sone til en videosone, fylt eller ufylt', () => {
    const deck = base()
    const target = zoneTarget(deck)
    const filled = unwrap(setZoneVideo(deck, { ...target, video: video() }))
    const leaf = findLeaf(contentAt(filled, 1).root, target.nodeId)
    expect(leaf?.content).toMatchObject({ kind: 'video', video: video() })

    const empty = unwrap(setZoneVideo(deck, { ...target, video: null }))
    expect(findLeaf(contentAt(empty, 1).root, target.nodeId)?.content).toMatchObject({ kind: 'video', video: null })
  })

  it('bytter og fjerner videoen i en videosone uten å bytte innholds-id', () => {
    const deck = base()
    const target = zoneTarget(deck)
    const first = unwrap(setZoneVideo(deck, { ...target, video: video() }))
    const contentId = findLeaf(contentAt(first, 1).root, target.nodeId)?.content?.id
    const second = unwrap(setZoneVideo(first, { ...target, video: video({ autoplay: true }) }))
    const content = findLeaf(contentAt(second, 1).root, target.nodeId)?.content
    expect(content?.id).toBe(contentId)
    expect(content).toMatchObject({ video: { playback: { autoplay: true } } })
    expect(unwrap(setZoneVideo(second, { ...target, video: video({ autoplay: true }) }))).toBe(second)
    const cleared = unwrap(setZoneVideo(second, { ...target, video: null }))
    expect(findLeaf(contentAt(cleared, 1).root, target.nodeId)?.content).toMatchObject({ video: null })
  })

  it('kaster aldri annet innhold', () => {
    const deck = base()
    const target = zoneTarget(deck)
    const card = createTitledCard('Tittel')
    const withCard = unwrap(setZoneContent(deck, { ...target, content: card })).presentation
    const result = setZoneVideo(withCard, { ...target, video: video() })
    expect(refusalCode(result)).toBe('TARGET_OCCUPIED')
    expect(findLeaf(contentAt(withCard, 1).root, target.nodeId)?.content).toBe(card)
  })

  it('avviser ugyldig video før noe skrives', () => {
    const deck = base()
    const broken = { ...video(), playback: { ...video().playback, startSeconds: -1 } }
    expect(refusalCode(setZoneVideo(deck, { ...zoneTarget(deck), video: broken }))).toBe('INVALID_VIDEO')
  })

  it('krever minst 200 × 200 for video, også for mennesker', () => {
    const deck = base()
    const target = zoneTarget(deck)
    const split = unwrap(
      splitLeaf(deck, { ...target, axis: 'x', weights: Array.from({ length: 10 }, () => 1) }),
    ).presentation
    const narrow = collectLeaves(contentAt(split, 1).root)[0]
    const result = setZoneVideo(split, { slideId: target.slideId, nodeId: narrow.id, video: video() })
    expect(refusalCode(result)).toBe('ZONE_TOO_SMALL')
  })

  it('gjør ikke tekst til video eller video til tekst når noe ville gått tapt', () => {
    const deck = base()
    const target = zoneTarget(deck)
    const card = { ...createTitledCard('Tittel') }
    const withCard = unwrap(setZoneContent(deck, { ...target, content: card })).presentation
    expect(refusalCode(setContentKind(withCard, { ...target, kind: 'video' }))).toBe('INVALID_CONTENT')

    const withVideo = unwrap(setZoneVideo(deck, { ...target, video: video() }))
    expect(refusalCode(setContentKind(withVideo, { ...target, kind: 'titled-card' }))).toBe('INVALID_CONTENT')
    expect(refusalCode(setContentKind(withVideo, { ...target, kind: 'negative-space' }))).toBe('INVALID_CONTENT')

    // En sone blir video bare når den er tom: heller ikke et tomt kort, en
    // tom bildesone eller negativt rom gjøres om stille. Én regel for velgeren,
    // agentens inspeksjon og videokommandoen.
    for (const empty of [createTitledCard(''), createContentOfKind('image'), createContentOfKind('negative-space')]) {
      const placed = unwrap(setZoneContent(deck, { ...target, content: empty })).presentation
      expect(refusalCode(setContentKind(placed, { ...target, kind: 'video' })), empty.kind).toBe('INVALID_CONTENT')
      expect(availableContentKinds(null, empty), empty.kind).not.toContain('video')
      expect(refusalCode(setZoneVideo(placed, { ...target, video: video() })), empty.kind).toBe('TARGET_OCCUPIED')
    }
    expect(availableContentKinds(null, null)).toContain('video')

    // En ufylt videoplass har ingenting å miste, og kan bli noe annet.
    const unfilled = unwrap(setZoneVideo(deck, { ...target, video: null }))
    expect(availableContentKinds(null, findLeaf(contentAt(unfilled, 1).root, target.nodeId)?.content ?? null)).toContain('video')
    const back = unwrap(setContentKind(unfilled, { ...target, kind: 'titled-card' }))
    expect(findLeaf(contentAt(back, 1).root, target.nodeId)?.content?.kind).toBe('titled-card')
  })

  it('bevares gjennom kopiering, splitting, sandkasse og slidekopi', () => {
    const deck = base()
    const target = zoneTarget(deck)
    const withVideo = unwrap(setZoneVideo(deck, { ...target, video: video({ startSeconds: 7 }, 'Demo') }))

    const split = unwrap(
      splitLeaf(withVideo, { ...target, axis: 'x', weights: [1, 1], contentTargetIndex: 0 }),
    ).presentation
    const [first, second] = collectLeaves(contentAt(split, 1).root)
    expect(first.content).toMatchObject({ kind: 'video', video: video({ startSeconds: 7 }, 'Demo') })

    const copied = unwrap(
      copyZoneContent(split, { slideId: target.slideId, fromNodeId: first.id, toNodeId: second.id }),
    ).presentation
    const [a, b] = collectLeaves(contentAt(copied, 1).root)
    expect(b.content).toMatchObject({ kind: 'video', video: video({ startSeconds: 7 }, 'Demo') })
    expect(b.content?.id).not.toBe(a.content?.id)

    const parked = unwrap(moveZoneContentToSandbox(copied, { slideId: target.slideId, nodeId: b.id })).presentation
    expect(parked.sandbox.at(-1)?.content).toMatchObject({ kind: 'video' })
    const restored = unwrap(
      placeSandboxItem(parked, { itemId: parked.sandbox.at(-1)!.id, slideId: target.slideId, nodeId: b.id }),
    ).presentation
    expect(collectLeaves(contentAt(restored, 1).root)[1].content).toMatchObject({ kind: 'video' })

    const duplicated = unwrap(duplicateSlide(withVideo, target.slideId))
    const copyLeaf = collectLeaves(contentAt(duplicated, 2).root)[0]
    expect(copyLeaf.content).toMatchObject({ video: video({ startSeconds: 7 }, 'Demo') })
    expect(copyLeaf.content?.id).not.toBe(findLeaf(contentAt(withVideo, 1).root, target.nodeId)?.content?.id)
  })

  it('en ufylt videosone er ikke tom innhold å miste, men en fylt er det', () => {
    expect(createVideo(null).video).toBeNull()
    const deck = base()
    const target = zoneTarget(deck)
    const empty = unwrap(setZoneVideo(deck, { ...target, video: null }))
    expect(unwrap(setContentKind(empty, { ...target, kind: 'negative-space' })).slides).toBeTruthy()
  })
})

describe('tekst rundt video', () => {
  it('lar tekstomforminger være i fred', async () => {
    const { mapPresentationDocs } = await import('../docs')
    const deck = unwrap(addVideoSlide(base(), { video: video({}, 'Demo') }))
    const mapped = mapPresentationDocs(deck, () => paragraphDoc('x'))
    expect(videoSlideAt(mapped, 2)).toBe(videoSlideAt(deck, 2))
  })
})

describe('videoen editoren peker på', () => {
  it('leses og settes likt for videoslide og videosone', () => {
    const deck = unwrap(addVideoSlide(base(), { video: video() }))
    const slideTarget = { kind: 'slide' as const, slideId: videoSlideAt(deck, 2).id }
    const zone = { kind: 'zone' as const, ...zoneTarget(deck) }
    expect(videoAt(deck, slideTarget)).toEqual(video())
    expect(videoAt(deck, zone)).toBeNull()

    const changed = unwrap(setVideoAt(deck, slideTarget, video({ muted: true })))
    expect(videoAt(changed, slideTarget)?.playback.muted).toBe(true)
    const filled = unwrap(setVideoAt(changed, zone, video({}, 'Sone')))
    expect(videoAt(filled, zone)?.label).toBe('Sone')
    expect(videoAt(filled, { kind: 'slide', slideId: 'finnes-ikke' })).toBeNull()
  })
})

describe('videoene på en side', () => {
  it('følger sonetreets rekkefølge, og lister bare de merkede som kandidater til automatisk start', () => {
    const deck = base()
    const target = zoneTarget(deck)
    const split = unwrap(splitLeaf(deck, { ...target, axis: 'x', weights: [1, 1, 1] })).presentation
    const leaves = collectLeaves(contentAt(split, 1).root)
    let next = split
    next = unwrap(setZoneVideo(next, { slideId: target.slideId, nodeId: leaves[0].id, video: null }))
    next = unwrap(setZoneVideo(next, { slideId: target.slideId, nodeId: leaves[1].id, video: video({ autoplay: true }, 'B') }))
    next = unwrap(setZoneVideo(next, { slideId: target.slideId, nodeId: leaves[2].id, video: video({ autoplay: true }, 'C') }))
    const page = authoredPage(contentAt(next, 1))
    expect(pageVideos(page).map((entry) => entry.video.label)).toEqual(['B', 'C'])
    const ids = [1, 2].map((index) => findLeaf(contentAt(next, 1).root, leaves[index].id)?.content?.id)
    expect(autoplayVideoKeys(page)).toEqual(ids)

    const withSlide = unwrap(addVideoSlide(next, { video: video({ autoplay: true }) }))
    const slide = videoSlideAt(withSlide, 2)
    expect(autoplayVideoKeys(authoredPage(slide))).toEqual([slide.id])
    expect(pageVideos(authoredPage(withSlide.slides[0]))).toEqual([])
  })
})
