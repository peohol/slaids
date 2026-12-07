import { describe, expect, it } from 'vitest'
import { TRANSITION_DEFAULT_MS } from './constants'
import { deckPages } from './pages'
import { createPresentation, createSection, createSlide, createVideoSlide } from './presentation'
import {
  deckTransitions,
  playedTransition,
  resolveSlideTransition,
  slideTransitionLevels,
  transitionDuration,
} from './transitions'
import { videoMedia } from './video'
import type { Presentation, SectionSlide, Slide, SlideTransition } from './types'

const SHARE_URL = 'https://slaids.example/s/3f2a1b0c-1111-4222-8333-444455556666'

function deckOf(slides: [SectionSlide, ...Slide[]], transition?: SlideTransition): Presentation {
  const base = createPresentation({ title: 'Overganger' })
  return { ...base, slides, ...(transition ? { transition } : {}) }
}

function section(settings: Pick<SectionSlide, 'transition' | 'sectionTransition'> = {}): SectionSlide {
  return { ...createSection({ title: 'Del' }), ...settings }
}

function content(transition?: SlideTransition): Slide {
  return { ...createSlide(), ...(transition ? { transition } : {}) }
}

function video(): Slide {
  const media = videoMedia({ provider: 'youtube', videoId: 'dQw4w9WgXcQ' }, {})
  if (!media.ok) throw new Error(media.error.message)
  return createVideoSlide(media.value)
}

/** Oppløsningen side for side, med begge inngangene, som må være enige. */
function resolvedAll(deck: Presentation, shareUrl: string | null = null) {
  const pages = deckPages(deck, { shareUrl })
  const map = deckTransitions(deck, pages)
  return pages.map((page, index) => {
    const one = resolveSlideTransition(deck, pages, index)
    expect(map.get(page.id)).toEqual(one)
    return one
  })
}

describe('arven av overganger (§ 24.1 B)', () => {
  it('gir ingen overgang på noen side i et dekk uten innstillinger, som før', () => {
    const all = resolvedAll(deckOf([section(), content(), section(), content()]), SHARE_URL)
    expect(all).toHaveLength(5)
    for (const each of all) expect(each).toEqual({ transition: { kind: 'none', durationMs: 0 }, source: 'default' })
  })

  it('lar det nærmeste nivået vinne: siden før inndelingen før dekket', () => {
    const front = section()
    const second = section({ sectionTransition: { kind: 'fade-through', durationMs: 600 } })
    const deck = deckOf([front, content(), content({ kind: 'none' }), second, content()], { kind: 'crossfade' })
    expect(resolvedAll(deck)).toEqual([
      { transition: { kind: 'crossfade', durationMs: 250 }, source: 'deck' },
      { transition: { kind: 'crossfade', durationMs: 250 }, source: 'deck' },
      // En egen «ingen» er en overstyring, ikke fravær av innstilling.
      { transition: { kind: 'none', durationMs: 0 }, source: 'slide' },
      // Inndelingen styrer seg selv og sidene etter seg.
      { transition: { kind: 'fade-through', durationMs: 600 }, source: 'section', sectionId: second.id },
      { transition: { kind: 'fade-through', durationMs: 600 }, source: 'section', sectionId: second.id },
    ])
  })

  it('skiller en inndelings egen overgang fra den den gir videre', () => {
    const part = section({ transition: { kind: 'none' }, sectionTransition: { kind: 'crossfade' } })
    const deck = deckOf([section(), part, content()])
    const [, own, next] = resolvedAll(deck)
    expect(own).toMatchObject({ transition: { kind: 'none' }, source: 'slide' })
    expect(next).toEqual({ transition: { kind: 'crossfade', durationMs: 250 }, source: 'section', sectionId: part.id })
  })

  it('lar avledede sider arve fra den siste inndelingen', () => {
    const last = section({ sectionTransition: { kind: 'fade-through' } })
    const all = resolvedAll(deckOf([section(), content(), last]), SHARE_URL)
    expect(all.at(-1)).toEqual({ transition: { kind: 'fade-through', durationMs: 400 }, source: 'section', sectionId: last.id })
  })

  it('gir standarden for en indeks utenfor dekket', () => {
    const deck = deckOf([section()], { kind: 'crossfade' })
    expect(resolveSlideTransition(deck, deckPages(deck), 5).source).toBe('default')
  })
})

describe('nivåene for én slide', () => {
  it('viser hva hvert nivå har selv, hva det arver og hva som gjelder', () => {
    const part = section({ sectionTransition: { kind: 'crossfade', durationMs: 900 } })
    const own = content({ kind: 'fade-through' })
    const deck = deckOf([section(), part, own], { kind: 'fade-through', durationMs: 300 })
    const fromSection = { transition: { kind: 'crossfade', durationMs: 900 }, source: 'section', sectionId: part.id }
    const fromDeck = { transition: { kind: 'fade-through', durationMs: 300 }, source: 'deck' }
    expect(slideTransitionLevels(deck, own.id)).toEqual({
      slide: {
        own: { kind: 'fade-through' },
        inherited: fromSection,
        effective: { transition: { kind: 'fade-through', durationMs: 400 }, source: 'slide' },
      },
      section: { own: { kind: 'crossfade', durationMs: 900 }, inherited: fromDeck, effective: fromSection, sectionId: part.id },
      deck: { own: { kind: 'fade-through', durationMs: 300 }, inherited: null, effective: fromDeck },
    })
  })

  it('lar en inndeling være sin egen styrende inndeling', () => {
    const part = section({ sectionTransition: { kind: 'crossfade' } })
    const levels = slideTransitionLevels(deckOf([section(), part]), part.id)
    expect(levels?.section.sectionId).toBe(part.id)
    expect(levels?.slide.effective.source).toBe('section')
  })

  it('gir null for en slide som ikke finnes', () => {
    expect(slideTransitionLevels(deckOf([section()]), 'finnes-ikke')).toBeNull()
  })
})

describe('varighet', () => {
  it('bruker typens standard når ingen varighet er lagret, og 0 for ingen', () => {
    expect(transitionDuration({ kind: 'crossfade' })).toBe(TRANSITION_DEFAULT_MS.crossfade)
    expect(transitionDuration({ kind: 'fade-through' })).toBe(TRANSITION_DEFAULT_MS['fade-through'])
    expect(transitionDuration({ kind: 'crossfade', durationMs: 700 })).toBe(700)
    expect(transitionDuration({ kind: 'none' })).toBe(0)
  })
})

describe('overgangen avspilleren spiller', () => {
  const deck = deckOf([section(), content({ kind: 'crossfade' }), content({ kind: 'fade-through' }), content()])
  const pages = deckPages(deck)
  const transitions = deckTransitions(deck, pages)

  it('bruker overgangen inn til den nye siden ved fremover', () => {
    expect(playedTransition(pages, transitions, 0, 1)).toEqual({ kind: 'crossfade', durationMs: 250 })
    expect(playedTransition(pages, transitions, 1, 2)).toEqual({ kind: 'fade-through', durationMs: 400 })
    expect(playedTransition(pages, transitions, 2, 3)).toEqual({ kind: 'none' })
  })

  it('bruker den samme overgangen motsatt vei ved bakover: den til siden som forlates', () => {
    for (let at = 0; at < pages.length - 1; at += 1) {
      expect(playedTransition(pages, transitions, at + 1, at)).toEqual(playedTransition(pages, transitions, at, at + 1))
    }
  })

  it('skifter momentant ved hopp over flere sider, til samme side og utenfor dekket', () => {
    expect(playedTransition(pages, transitions, 0, 2)).toEqual({ kind: 'none' })
    expect(playedTransition(pages, transitions, 3, 1)).toEqual({ kind: 'none' })
    expect(playedTransition(pages, transitions, 1, 1)).toEqual({ kind: 'none' })
    expect(playedTransition(pages, transitions, 3, 4)).toEqual({ kind: 'none' })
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
