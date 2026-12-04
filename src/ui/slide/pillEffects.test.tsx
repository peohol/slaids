/**
 * Bakgrunnseffekter på tittelpillene og aksentformateringen (§ 14.4) i den
 * ekte slidetegneren: arven fra tittelpillene til aksentformateringen, lagene
 * og variablene pillene tegnes med, teksten valgt mot hele kjeden, og at alt er
 * nøyaktig som før når effektene er nøytrale.
 */

import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { BLACK, WHITE } from '../../domain/color'
import type { Fill } from '../../domain/fill'
import { createUntitledCard } from '../../domain/content'
import { createPresentation } from '../../domain/presentation'
import { titleDoc } from '../../domain/richdoc'
import { surfaceStackTextLook } from '../../domain/surfaceContrast'
import { themeGroupEffect, NEUTRAL_SURFACE_EFFECT, type SurfaceEffect, type ThemeSurfaceEffects } from '../../domain/surfaceEffect'
import type { ContentSlide, PresentationTheme, RichDoc, SectionSlide } from '../../domain/types'
import { pillTokenStyle } from './pillTokens'
import { RichDocView } from './RichDocView'
import { SectionPageView } from './SectionPageView'
import { PageColorsProvider, SlideRenderProvider } from './SlideRenderContext'
import { SlideView } from './SlideView'

const DARK = '#101828'
const ACCENT = '#bfccd9'

function themeWith(effects: Partial<ThemeSurfaceEffects>, extra: Partial<PresentationTheme> = {}): PresentationTheme {
  const { theme } = createPresentation({ title: 'Piller' })
  return { ...theme, ...extra, cardEffects: { ...theme.cardEffects, ...effects } }
}

function provide(theme: PresentationTheme, pageId: string, node: React.ReactNode, background: Fill = DARK): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(
    <SlideRenderProvider
      value={{
        theme,
        numbering: new Map(),
        sectionColors: new Map([[pageId, { accent: ACCENT, background }]]),
        progress: new Map(),
        logo: null,
        isStatic: true,
      }}
    >
      <PageColorsProvider colors={{ accent: ACCENT, background }}>{node}</PageColorsProvider>
    </SlideRenderProvider>,
  )
  return host
}

const headings = (picked: string): RichDoc => ({
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Arvet' }] },
    { type: 'heading', attrs: { level: 1, color: picked }, content: [{ type: 'text', text: 'Valgt' }] },
  ],
})

/** En slide med et kort uten tittel som har to aksentpiller, og en sideside med to pillelinjer – de samme hver gang. */
const deck = createPresentation({ title: 'Piller' })
const section = deck.slides[0] as SectionSlide
const slide = deck.slides[1] as ContentSlide
const card = createUntitledCard('#ffffff')
card.body.subfields[0].doc = headings('#a64d79')
const withCard: ContentSlide = { ...slide, title: titleDoc('Tittel'), root: { ...slide.root, content: card } as ContentSlide['root'] }

function pages(theme: PresentationTheme) {
  return {
    slide: provide(theme, slide.id, <SlideView slide={withCard} />),
    section: provide(theme, section.id, <SectionPageView section={{ ...section, title: titleDoc('Del'), subtitle: titleDoc('Under') }} />),
  }
}

const TRANSLUCENT: SurfaceEffect = { opacity: 0.4, blur: 8, brightness: 1.5 }

describe('tittelpillene', () => {
  it('tegner pillene på inndelingssiden og slidetittelen med temaets effekt', () => {
    const theme = themeWith({ titlePill: TRANSLUCENT }, { slideTitleStyle: 'pill' })
    const { slide, section } = pages(theme)
    const pills = [...section.querySelectorAll('.title-pill'), ...slide.querySelectorAll('.title-pill')]
    expect(pills.length).toBeGreaterThanOrEqual(3)
    for (const pill of pills) {
      expect(pill.classList).toContain('surface--layered')
      expect([...pill.querySelectorAll(':scope > .surface-layer')].map((layer) => layer.className.split(' ').pop())).toEqual([
        'surface-layer--filter',
        'surface-layer--fill',
      ])
    }
  })

  it('velger teksten i en gjennomsiktig pille mot det som synes gjennom', () => {
    // En lys pille, helt gjennomsiktig over mørk bakgrunn: hvit tekst, ikke svart.
    const theme = themeWith({ titlePill: { opacity: 0, blur: 0, brightness: 1 } }, { slideTitleStyle: 'pill' })
    const pill = pages(theme).slide.querySelector<HTMLElement>('.title-pill')!
    expect(pill.style.color).toBe('rgb(255, 255, 255)')
    const opaque = pages(themeWith({}, { slideTitleStyle: 'pill' })).slide.querySelector<HTMLElement>('.title-pill')!
    expect(opaque.style.color).toBe('rgb(0, 0, 0)')
  })

  it('tegner alt nøyaktig som før med nøytrale effekter', () => {
    const neutral = pages(themeWith({}, { slideTitleStyle: 'pill' }))
    const explicit = pages(themeWith({ titlePill: { ...NEUTRAL_SURFACE_EFFECT }, accent: {} }, { slideTitleStyle: 'pill' }))
    expect(explicit.slide.innerHTML).toBe(neutral.slide.innerHTML)
    expect(explicit.section.innerHTML).toBe(neutral.section.innerHTML)
    expect(neutral.slide.innerHTML).not.toContain('surface-layer')
    expect(neutral.slide.innerHTML).not.toContain('data-accent-surface')
    expect(neutral.slide.innerHTML).not.toContain('--slaids-accent')
  })
})

describe('aksentformateringen', () => {
  it('følger fellesverdien egenskap for egenskap, og kan frikobles hver for seg', () => {
    const inherited = pages(themeWith({ shared: TRANSLUCENT })).slide.querySelector<HTMLElement>('.slide')!
    expect(inherited.dataset.accentSurface).toBe('filter')
    expect(inherited.style.getPropertyValue('--slaids-accent-opacity')).toBe('0.4')
    expect(inherited.style.getPropertyValue('--slaids-accent-blur')).toBe('8px')
    expect(inherited.style.getPropertyValue('--slaids-accent-brightness')).toBe('1.5')

    // Bare dekkevnen overstyrt: uten uskarphet og lysstyrke trengs bare fyllaget.
    const own = pages(themeWith({ shared: TRANSLUCENT, accent: { blur: 0, brightness: 1 } })).slide
    expect(own.querySelector<HTMLElement>('.slide')!.dataset.accentSurface).toBe('fill')
    // Heldekkende aksentformatering når resten er gjennomsiktig: som før.
    const opaque = pages(themeWith({ shared: TRANSLUCENT, accent: { opacity: 1 } })).slide
    expect(opaque.querySelector<HTMLElement>('.slide')!.dataset.accentSurface).toBeUndefined()
  })

  it('lar en overskrift med egen farge tegne fyllet som variabel, så lagene kan bruke den', () => {
    const host = provide(themeWith({}), 'side', <RichDocView doc={headings('#a64d79')} />)
    const [inherited, picked] = host.querySelectorAll<HTMLElement>('.rd-heading')
    expect(inherited.getAttribute('style')).not.toContain('--slaids-heading-fill')
    expect(picked.style.getPropertyValue('--slaids-heading-fill')).toBe('#a64d79')
    expect(picked.style.background).toBe('')
  })

  it('velger teksten i aksentpillen mot kortet den står i, med effektene ganget sammen', () => {
    const accent = { opacity: 0, blur: 0, brightness: 1.5 }
    const theme = themeWith({ shared: accent, card: { opacity: 0, blur: 0, brightness: 1.5 } })
    const card = pages(theme).slide.querySelector<HTMLElement>('.zone-content--card')!
    // Kortet helt gjennomsiktig og 150 % lysere, pillen det samme igjen: 225 % av den mørke bakgrunnen.
    const expected = surfaceStackTextLook(DARK, [
      { fill: '#ffffff', effect: themeGroupEffect(theme.cardEffects, 'card') },
      { fill: ACCENT, effect: accent },
    ])
    expect(card.style.getPropertyValue('--slaids-heading-pill-text')).toBe(expected.color)
    const picked = card.querySelectorAll<HTMLElement>('.rd-heading')[1]
    const pickedLook = surfaceStackTextLook(DARK, [
      { fill: '#ffffff', effect: themeGroupEffect(theme.cardEffects, 'card') },
      { fill: '#a64d79', effect: accent },
    ])
    expect(picked.style.color).toBe(pickedLook.color === WHITE ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')
  })

  it('følger de vanlige reglene i et heldekkende kort med heldekkende aksent', () => {
    const style = pillTokenStyle(ACCENT, {
      effect: NEUTRAL_SURFACE_EFFECT,
      backdrop: { background: DARK, below: [{ fill: '#ffffff', effect: NEUTRAL_SURFACE_EFFECT }] },
    }) as Record<string, string>
    expect(style).toEqual(pillTokenStyle(ACCENT) as Record<string, string>)
    expect(style['--slaids-heading-pill-text']).toBe(BLACK)
  })
})
