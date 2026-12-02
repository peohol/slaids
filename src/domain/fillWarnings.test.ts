import { describe, expect, it } from 'vitest'
import { normalizeGradient, type Gradient } from './gradient'
import { fillWarnings } from './fillWarnings'
import { BUILT_IN_GRADIENTS } from './gradientLibrary'
import { createPresentation } from './presentation'
import type { ContentSlide, Presentation, SectionSlide, ZoneContent } from './types'

function gradient(colors: string[]): Gradient {
  const result = normalizeGradient({ type: 'linear', stops: colors.map((color) => ({ color })) })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

/** Svart til hvitt: verken svart eller hvit tekst kan leses over hele flaten. */
const UNREADABLE = gradient(['#000000', '#ffffff'])
const READABLE = BUILT_IN_GRADIENTS[0].gradient

function deck(): { presentation: Presentation; front: SectionSlide; slide: ContentSlide } {
  const presentation = createPresentation({ title: 'Kontrast' })
  const front = presentation.slides[0] as SectionSlide
  const slide = presentation.slides.find((entry) => entry.kind === 'content') as ContentSlide
  return { presentation, front, slide }
}

function withContent(slide: ContentSlide, content: unknown): void {
  if (slide.root.kind !== 'leaf') throw new Error('Ventet én sone')
  slide.root.content = content as ZoneContent
}

describe('fillWarnings', () => {
  it('sier ingenting om heldekkende farger og lesbare gradienter', () => {
    const { presentation, front, slide } = deck()
    expect(fillWarnings(presentation, front.id)).toEqual([])
    front.backgroundColor = READABLE
    front.accentColor = READABLE
    expect(fillWarnings(presentation, front.id)).toEqual([])
    expect(fillWarnings(presentation, slide.id)).toEqual([])
  })

  it('finner bakgrunnen og aksenten på en inndeling, og bakgrunnen på slidene etter den', () => {
    const { presentation, front, slide } = deck()
    front.backgroundColor = UNREADABLE
    front.accentColor = UNREADABLE
    expect(fillWarnings(presentation, front.id)).toEqual(['background', 'accent'])
    // Aksenten tegnes bare der noe bruker den; den tomme sliden har bare bakgrunnen.
    expect(fillWarnings(presentation, slide.id)).toEqual(['background'])
  })

  it('finner kort, korttitler og overskrifter – med arvet eller egen farge', () => {
    const { presentation, front, slide } = deck()
    withContent(slide, { id: 'c', kind: 'untitled-card', backgroundColor: UNREADABLE, body: { fields: [] } })
    expect(fillWarnings(presentation, slide.id)).toEqual(['card'])

    // En korttittel uten egen farge arver aksenten, og en overskrift i kortet arver tittelen.
    front.accentColor = UNREADABLE
    withContent(slide, {
      id: 'c',
      kind: 'titled-card',
      headerColor: null,
      title: { type: 'doc', content: [] },
      body: { fields: [{ doc: { type: 'doc', content: [{ type: 'heading', attrs: {} }] } }] },
    })
    expect(fillWarnings(presentation, slide.id)).toEqual(['cardTitle', 'heading'])

    // En egen, lesbar farge på overskriften: bare tittelen er igjen.
    withContent(slide, {
      id: 'c',
      kind: 'titled-card',
      headerColor: null,
      title: { type: 'doc', content: [] },
      body: { fields: [{ doc: { type: 'doc', content: [{ type: 'heading', attrs: { color: '#123456' } }] } }] },
    })
    expect(fillWarnings(presentation, slide.id)).toEqual(['cardTitle'])
  })

  it('kjenner ikke en slide som ikke finnes', () => {
    expect(fillWarnings(deck().presentation, 'borte')).toEqual([])
  })
})
