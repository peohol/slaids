/**
 * Når en miniatyr tegnes på nytt: bare når noe som synes i den, er endret.
 */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keyframeTestDeck, testSlideOf } from '../../domain/keyframes/testSlide'
import type { Keyframe } from '../../domain/keyframes/types'
import { authoredPage } from '../../domain/pages'
import type { Presentation, Slide } from '../../domain/types'
import { SlideRenderProvider, usePagePose, useSlideRender, type SlideRenderValue } from '../slide/SlideRenderContext'
import { PagePicture, ThumbRenderScope } from './FilmstripThumb'

const drawn = vi.hoisted(() => ({ slides: [] as string[] }))

/*
 * Innholdet teller, ikke siden selv: React kan kalle en komponent som leser en
 * kontekst, og så la være å tegne det i den når verdien viser seg å være lik.
 */
vi.mock('../slide/SlideView', () => {
  function Content({ name }: { name: string }) {
    drawn.slides.push(name)
    return null
  }
  return {
    SlideView: function SlideView({ slide }: { slide: Slide }) {
      useSlideRender()
      return <Content name={`${slide.id}:${usePagePose() ? 'nøkkelbilde' : 'ordinær'}`} />
    },
  }
})

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  root = createRoot(host)
  drawn.slides = []
})
afterEach(() => act(() => root.unmount()))

/** Tegner sliden, og ett bilde per nøkkelbilde, med det redigeringsflaten gir på nytt for hver endring. */
function draw(deck: Presentation, keyframes: Keyframe[] = []): string[] {
  const slide = testSlideOf(deck)
  const value: SlideRenderValue = {
    theme: structuredClone(deck.theme),
    numbering: new Map(),
    authorYearLabels: new Map(),
    sectionColors: new Map([['s', '#123456']]) as unknown as SlideRenderValue['sectionColors'],
    progress: new Map(),
    logo: null,
    isStatic: false,
  }
  drawn.slides = []
  act(() =>
    root.render(
      <SlideRenderProvider value={value}>
        <ThumbRenderScope>
          <PagePicture page={authoredPage(slide)} />
          {keyframes.map((keyframe) => (
            <PagePicture key={keyframe.id} page={authoredPage(slide)} keyframe={keyframe} />
          ))}
        </ThumbRenderScope>
      </SlideRenderProvider>,
    ),
  )
  return drawn.slides
}

const withSlide = (deck: Presentation, change: Partial<Slide>): Presentation => ({
  ...deck,
  slides: [deck.slides[0], { ...deck.slides[1], ...change } as Slide],
})

describe('miniatyrene', () => {
  const { deck, slide, a } = keyframeTestDeck()
  const keyframes: Keyframe[] = [
    { id: 'en', elements: {} },
    { id: 'to', elements: { [a.id]: { opacity: 0 } } },
  ]
  const ordinary = `${slide.id}:ordinær`
  const posed = `${slide.id}:nøkkelbilde`

  it('står når alt er likt, også med nye objekter for tema og nummerering', () => {
    expect(draw(deck, keyframes)).toEqual([ordinary, posed, posed])
    expect(draw(deck, structuredClone(keyframes))).toEqual([])
  })

  it('endres ett nøkkelbilde, tegnes bare det', () => {
    draw(deck, keyframes)
    const changed = [keyframes[0], { ...keyframes[1], elements: { [a.id]: { opacity: 0.5 } } }]
    expect(draw(withSlide(deck, { keyframes: changed }), changed)).toEqual([posed])
  })

  it('endres bare overgangen inn, tegnes ingen', () => {
    draw(deck, keyframes)
    const timed: Keyframe[] = [keyframes[0], { ...keyframes[1], entry: { ...keyframes[1].entry, durationMs: 900 } as Keyframe['entry'] }]
    expect(draw(withSlide(deck, { keyframes: timed }), timed)).toEqual([])
  })

  it('endres sliden, tegnes alle bildene av den', () => {
    draw(deck, keyframes)
    expect(draw(withSlide(deck, { hasTitle: false } as Partial<Slide>), keyframes)).toEqual([ordinary, posed, posed])
  })

  it('endres bare en skrift i temaet, tegnes alle bildene', () => {
    draw(deck, keyframes)
    const fonts = { ...deck.theme.fonts, base: 'plus-jakarta-sans' }
    expect(fonts).not.toEqual(deck.theme.fonts)
    expect(draw({ ...deck, theme: { ...deck.theme, fonts } }, keyframes)).toEqual([ordinary, posed, posed])
  })
})
