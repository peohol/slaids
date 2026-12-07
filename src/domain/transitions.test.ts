import { describe, expect, it } from 'vitest'
import { deckPages } from './pages'
import { createPresentation, createSection, createSlide, createVideoSlide } from './presentation'
import {
  TRANSITION_DEFAULT_MS,
  TRANSITION_MAX_MS,
  TRANSITION_MIN_MS,
  deckTransitions,
  playedTransition,
  sectionTransitionInfo,
  slideTransitionInfo,
  transitionDuration,
  type SlideTransition,
} from './transitions'
import { videoMedia } from './video'
import type { DeckSlides, Presentation, SectionSlide, Slide } from './types'

const SHARE_URL = 'https://slaids.example/s/3f2a1b0c-1111-4222-8333-444455556666'

type WithTransitions = { transition?: SlideTransition; sectionTransition?: SlideTransition }

function deckOf(slides: Slide[], transition?: SlideTransition): Presentation {
  const base = createPresentation({ title: 'Overganger' })
  return { ...base, slides: slides as unknown as DeckSlides, ...(transition ? { transition } : {}) } as Presentation
}

function section(settings: WithTransitions = {}): SectionSlide {
  return { ...createSection({ title: 'Del' }), ...settings } as SectionSlide
}

function content(settings: WithTransitions = {}): Slide {
  return { ...createSlide(), ...settings } as Slide
}

function video(): Slide {
  const media = videoMedia({ provider: 'youtube', videoId: 'dQw4w9WgXcQ' }, {})
  if (!media.ok) throw new Error(media.error.message)
  return createVideoSlide(media.value)
}

describe('arven av overganger', () => {
  it('gir ingen overgang på noen side i et dekk uten innstillinger, som før', () => {
    const deck = deckOf([section(), content(), content()])
    const pages = deckPages(deck, { shareUrl: SHARE_URL })
    const transitions = deckTransitions(deck, pages)
    expect(pages.every((page) => transitions.get(page.id)?.kind === 'none')).toBe(true)
    expect(pages.every((page) => transitions.get(page.id)?.source === 'default')).toBe(true)
  })

  it('lar det nærmeste nivået vinne: slide før inndeling før presentasjon', () => {
    const own = content({ transition: { kind: 'none' } })
    const governed = content()
    const second = section({ sectionTransition: { kind: 'fade-through', durationMs: 600 } })
    const afterSecond = content()
    const front = section()
    const deck = deckOf([front, governed, own, second, afterSecond], { kind: 'crossfade' })
    const transitions = deckTransitions(deck, deckPages(deck))

    expect(transitions.get(front.id)).toEqual({ kind: 'crossfade', durationMs: 250, source: 'deck' })
    expect(transitions.get(governed.id)).toEqual({ kind: 'crossfade', durationMs: 250, source: 'deck' })
    // En egen «ingen» er en overstyring, ikke fravær av innstilling.
    expect(transitions.get(own.id)).toEqual({ kind: 'none', durationMs: 0, source: 'slide' })
    // Inndelingen styrer seg selv og sidene etter seg.
    expect(transitions.get(second.id)).toEqual({ kind: 'fade-through', durationMs: 600, source: 'section', sectionId: second.id })
    expect(transitions.get(afterSecond.id)).toEqual({
      kind: 'fade-through',
      durationMs: 600,
      source: 'section',
      sectionId: second.id,
    })
  })

  it('lar en inndelingsslide ha sin egen overgang uavhengig av den den gir videre', () => {
    const part = section({ transition: { kind: 'none' }, sectionTransition: { kind: 'crossfade' } })
    const next = content()
    const deck = deckOf([section(), part, next])
    const transitions = deckTransitions(deck, deckPages(deck))
    expect(transitions.get(part.id)?.kind).toBe('none')
    expect(transitions.get(next.id)).toMatchObject({ kind: 'crossfade', source: 'section', sectionId: part.id })
  })

  it('lar avledede sider arve fra den siste inndelingen', () => {
    const last = section({ sectionTransition: { kind: 'fade-through' } })
    const deck = deckOf([section(), content(), last])
    const pages = deckPages(deck, { shareUrl: SHARE_URL })
    const qr = pages[pages.length - 1]
    expect(qr.kind).toBe('qr')
    expect(deckTransitions(deck, pages).get(qr.id)).toMatchObject({ kind: 'fade-through', source: 'section' })
  })

  it('viser hva en slide og en inndeling arver, og hva de har selv', () => {
    const part = section({ sectionTransition: { kind: 'crossfade', durationMs: 900 } })
    const own = content({ transition: { kind: 'fade-through' } })
    const deck = deckOf([section(), part, own], { kind: 'fade-through', durationMs: 300 })
    expect(slideTransitionInfo(deck, own.id)).toEqual({
      own: { kind: 'fade-through' },
      inherited: { kind: 'crossfade', durationMs: 900, source: 'section', sectionId: part.id },
      effective: { kind: 'fade-through', durationMs: 400, source: 'slide' },
    })
    expect(sectionTransitionInfo(deck, part)).toEqual({
      own: { kind: 'crossfade', durationMs: 900 },
      inherited: { kind: 'fade-through', durationMs: 300, source: 'deck' },
    })
    expect(slideTransitionInfo(deck, 'finnes-ikke')).toBeNull()
  })
})

describe('varighet', () => {
  it('bruker typens standard når ingen varighet er lagret', () => {
    expect(transitionDuration({ kind: 'crossfade' })).toBe(TRANSITION_DEFAULT_MS.crossfade)
    expect(transitionDuration({ kind: 'fade-through' })).toBe(TRANSITION_DEFAULT_MS['fade-through'])
    expect(transitionDuration({ kind: 'none', durationMs: 500 })).toBe(0)
  })

  it('holder varigheten innenfor grensene', () => {
    expect(transitionDuration({ kind: 'crossfade', durationMs: 1 })).toBe(TRANSITION_MIN_MS)
    expect(transitionDuration({ kind: 'crossfade', durationMs: 99_999 })).toBe(TRANSITION_MAX_MS)
    expect(transitionDuration({ kind: 'crossfade', durationMs: Number.NaN })).toBe(TRANSITION_MIN_MS)
  })
})

describe('overgangen avspilleren spiller', () => {
  const slides = [section(), content({ transition: { kind: 'crossfade' } }), content({ transition: { kind: 'fade-through' } }), content()]
  const deck = deckOf(slides)
  const pages = deckPages(deck)
  const transitions = deckTransitions(deck, pages)

  it('bruker overgangen inn til den nye siden ved fremover', () => {
    expect(playedTransition(pages, transitions, 0, 1)).toEqual({ kind: 'crossfade', durationMs: 250 })
    expect(playedTransition(pages, transitions, 1, 2)).toEqual({ kind: 'fade-through', durationMs: 400 })
    expect(playedTransition(pages, transitions, 2, 3)).toEqual({ kind: 'none' })
  })

  it('bruker den samme overgangen i motsatt retning ved bakover: den til siden som forlates', () => {
    for (let to = 0; to < pages.length - 1; to += 1) {
      expect(playedTransition(pages, transitions, to + 1, to)).toEqual(playedTransition(pages, transitions, to, to + 1))
    }
  })

  it('skifter momentant ved hopp over flere sider og ved samme side', () => {
    expect(playedTransition(pages, transitions, 0, 2)).toEqual({ kind: 'none' })
    expect(playedTransition(pages, transitions, 3, 1)).toEqual({ kind: 'none' })
    expect(playedTransition(pages, transitions, 1, 1)).toEqual({ kind: 'none' })
  })

  it('skifter momentant til og fra en side med video', () => {
    const withVideo = deckOf([section(), content(), video(), content()], { kind: 'crossfade' })
    const videoPages = deckPages(withVideo)
    const videoTransitions = deckTransitions(withVideo, videoPages)
    expect(playedTransition(videoPages, videoTransitions, 0, 1).kind).toBe('crossfade')
    for (const [from, to] of [
      [1, 2],
      [2, 1],
      [2, 3],
      [3, 2],
    ]) {
      expect(playedTransition(videoPages, videoTransitions, from, to)).toEqual({ kind: 'none' })
    }
  })
})
