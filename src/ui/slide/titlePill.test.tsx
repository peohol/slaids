/**
 * Tittelpillene i den ekte slidetegneren: slidetittelen i pilleformat og
 * pillene på en inndelingsside er den samme komponenten, med polstringen,
 * fyllet og skyggen geometrien regner med, og en inndelingsside tegnes
 * nøyaktig som før.
 */

import { boxShadowCss, DEFAULT_BOX_SHADOW } from '../../domain/boxShadow'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  SECTION_PILL_PADDING_X_EM,
  SECTION_PILL_PADDING_Y_EM,
  SLIDE_TITLE_STYLES,
  TITLE_LINE_HEIGHT,
  type SlideTitleStyle,
} from '../../domain/constants'
import { fillCss, fillTextColor, type Fill } from '../../domain/fill'
import { computeTitleRect } from '../../domain/geometry'
import { geometryForTheme, themeMetrics } from '../../domain/metrics'
import { createPresentation } from '../../domain/presentation'
import { emptyDoc, titleDoc } from '../../domain/richdoc'
import type { ContentSlide, PresentationTheme, SectionSlide, TextAlign } from '../../domain/types'
import { SectionPageView } from './SectionPageView'
import { SlideRenderProvider } from './SlideRenderContext'
import { SlideView } from './SlideView'

const GRADIENT: Fill = {
  type: 'linear',
  angle: 90,
  stops: [
    { color: '#0b3d91', start: 0, end: 0 },
    { color: '#1b6fd8', start: 100, end: 100 },
  ],
  midpoints: [50],
  aspectRatio: null,
}

function deck(style: SlideTitleStyle) {
  const presentation = createPresentation({ title: 'Piller' })
  const theme: PresentationTheme = { ...presentation.theme, slideTitleStyle: style }
  const section = presentation.slides[0] as SectionSlide
  const slide = presentation.slides[1] as ContentSlide
  return { theme, section, slide }
}

function render(theme: PresentationTheme, page: SectionSlide | ContentSlide, colors: { accent: Fill; background: Fill }) {
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(
    <SlideRenderProvider
      value={{
        theme,
        numbering: new Map(),
        sectionColors: new Map([[page.id, colors]]),
        progress: new Map(),
        logo: null,
        isStatic: true,
      }}
    >
      {page.kind === 'section' ? <SectionPageView section={page} /> : <SlideView slide={page} />}
    </SlideRenderProvider>,
  )
  return host
}

/** En verdi slik nettleseren (jsdom) skriver den tilbake i en stil. */
function css(property: 'background' | 'color', value: string): string {
  const probe = document.createElement('div')
  probe.style[property] = value
  return probe.style[property]
}

function aligned(text: string, align: TextAlign) {
  const doc = titleDoc(text)
  doc.content![0].attrs = { textAlign: align }
  return doc
}

describe('slidetittelen som tittelpille', () => {
  it('er en pille i aksenten, med polstringen og bredden geometrien regner med', () => {
    const { theme, slide } = deck('pill')
    const host = render(theme, { ...slide, title: titleDoc('Tittel') }, { accent: GRADIENT, background: '#ffffff' })
    const zone = host.querySelector<HTMLElement>('.slide-title-zone')!
    const pill = zone.querySelector<HTMLElement>('.slide-title.slide-title--pill.title-pill')!
    const font = themeMetrics(theme).titleFontSize
    const rect = computeTitleRect('center', geometryForTheme(theme))!

    expect(zone.style.height).toBe(`${rect.height}px`)
    expect(zone.style.width).toBe(`${rect.width}px`)
    // Bredden er tekstens, uten polstringen: resten av sonen.
    expect(pill.style.boxSizing).toBe('content-box')
    expect(pill.style.maxWidth).toBe(`${rect.width - 2 * font * SECTION_PILL_PADDING_X_EM}px`)
    expect(pill.style.padding).toBe(`${font * SECTION_PILL_PADDING_Y_EM}px ${font * SECTION_PILL_PADDING_X_EM}px`)
    expect(pill.style.lineHeight).toBe(`${font * TITLE_LINE_HEIGHT}px`)
    // Fyllet er aksenten, også en gradient, og teksten følger kontrasten mot den.
    expect(pill.style.background).toBe(css('background', fillCss(GRADIENT)))
    expect(pill.style.color).toBe(css('color', fillTextColor(GRADIENT)))
    expect(pill.style.boxShadow).toBe(boxShadowCss(DEFAULT_BOX_SHADOW))
  })

  it('står der tittelens justering sier', () => {
    const { theme, slide } = deck('pill')
    const expected: Record<TextAlign, string> = { left: 'flex-start', center: 'center', right: 'flex-end' }
    for (const align of ['left', 'center', 'right'] as const) {
      const host = render(theme, { ...slide, title: aligned('Tittel', align) }, { accent: '#33475b', background: '#ffffff' })
      expect(host.querySelector<HTMLElement>('.slide-title-zone')!.style.justifyContent, align).toBe(expected[align])
    }
  })

  it('tegner ingen tom pille i den ferdige sliden', () => {
    const { theme, slide } = deck('pill')
    const host = render(theme, { ...slide, title: emptyDoc() }, { accent: '#33475b', background: '#ffffff' })
    expect(host.querySelector('.slide-title-zone')).not.toBeNull()
    expect(host.querySelector('.slide-title')).toBeNull()
  })

  it('er ren tekst uten pille når temaet sier det', () => {
    const { theme, slide } = deck('text')
    const host = render(theme, { ...slide, title: titleDoc('Tittel') }, { accent: '#33475b', background: '#ffffff' })
    expect(host.querySelector('.slide-title-zone')).toBeNull()
    const title = host.querySelector<HTMLElement>('.slide-title')!
    expect(title.classList.contains('title-pill')).toBe(false)
    expect(title.style.background).toBe('')
    expect(title.style.color).toBe(css('color', fillTextColor('#ffffff')))
  })
})

describe('pillene på en inndelingsside', () => {
  it('tegnes nøyaktig som før, uansett slidetittelens utseende', () => {
    for (const style of SLIDE_TITLE_STYLES) {
      const { theme, section } = deck(style)
      const colored = { ...section, accentColor: GRADIENT, backgroundColor: '#ffffff' }
      const host = render(theme, colored, { accent: GRADIENT, background: '#ffffff' })
      const pill = host.querySelector<HTMLElement>('.section-pill--title')!
      const font = themeMetrics(theme).titleFontSize
      expect(pill.classList.contains('title-pill')).toBe(true)
      expect(pill.classList.contains('surface--layered')).toBe(false)
      expect(pill.querySelector('.surface-layer')).toBeNull()
      expect(pill.style.background).toBe(css('background', fillCss(GRADIENT)))
      expect(pill.style.color).toBe(css('color', fillTextColor(GRADIENT)))
      expect(pill.style.boxShadow).toBe(boxShadowCss(DEFAULT_BOX_SHADOW))
      expect(pill.style.padding).toBe(`${font * SECTION_PILL_PADDING_Y_EM}px ${font * SECTION_PILL_PADDING_X_EM}px`)
    }
  })
})
