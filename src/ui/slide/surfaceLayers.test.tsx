/**
 * Gjennomsiktige og uskarpe kortflater (§ 14.3) i den ekte slidetegneren:
 * hvilke lag hver flate får, at en heldekkende flate tegnes nøyaktig som før,
 * at et innholds egne valg går foran temaets, og hvilken tekstfarge en
 * gjennomsiktig flate får.
 */

import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CARD_RADIUS, TITLED_CARD_STYLES, type TitledCardStyle } from '../../domain/constants'
import { createTitledCard, createTitledImageCard, createUntitledCard } from '../../domain/content'
import { createPresentation } from '../../domain/presentation'
import { NEUTRAL_CARD_SURFACE_EFFECTS, withSurfaceOverrides, type CardSurfaceEffects } from '../../domain/surfaceEffect'
import type { Fill } from '../../domain/fill'
import type { ZoneContent } from '../../domain/types'
import { PageColorsProvider, SlideRenderProvider } from './SlideRenderContext'
import { ZoneContentView } from './ZoneContentView'

/** En mørk bakgrunn med variasjon, så uskarpheten har noe å vise. */
const DARK_GRADIENT: Fill = {
  type: 'linear',
  angle: 90,
  stops: [
    { color: '#101828', start: 0, end: 0 },
    { color: '#24304a', start: 100, end: 100 },
  ],
  midpoints: [50],
  aspectRatio: null,
}

function render(
  content: ZoneContent,
  cardEffects?: CardSurfaceEffects,
  style: TitledCardStyle = 'joined',
  background: Fill = DARK_GRADIENT,
): HTMLElement {
  const presentation = createPresentation({ title: 'Dekk' })
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(
    <SlideRenderProvider
      value={{
        theme: { ...presentation.theme, titledCardStyle: style, cardEffects: { ...presentation.theme.cardEffects, ...cardEffects } },
        numbering: new Map(),
        sectionColors: new Map(),
        progress: new Map(),
        logo: null,
        isStatic: true,
      }}
    >
      <PageColorsProvider colors={{ accent: '#3d5a80', background }}>
        <ZoneContentView content={content} />
      </PageColorsProvider>
    </SlideRenderProvider>,
  )
  return host
}

const EFFECTS: CardSurfaceEffects = { card: { opacity: 0.5, blur: 12, brightness: 1 }, cardTitle: { opacity: 0.25, blur: 0, brightness: 1 } }

const layersOf = (element: Element | null) =>
  [...(element?.querySelectorAll(':scope > .surface-layer') ?? [])].map((layer) => layer.className)

describe('kortflater med gjennomsiktighet og uskarphet', () => {
  it('tegner alt nøyaktig som før når effektene er nøytrale eller utelatt', () => {
    for (const style of TITLED_CARD_STYLES) {
      for (const content of [createUntitledCard('#ffffff'), createTitledCard('Tittel'), createTitledImageCard(null, 'Bilde')]) {
        const before = render(content, undefined, style).innerHTML
        expect(render(content, NEUTRAL_CARD_SURFACE_EFFECTS, style).innerHTML, `${style} ${content.kind}`).toBe(before)
        expect(before).not.toContain('surface-layer')
      }
    }
  })

  it('gir kortet et filterlag bak et fyllag, og lar innholdet stå utenfor begge', () => {
    const card = render(createUntitledCard('#123456'), EFFECTS).querySelector<HTMLElement>('.zone-content--card')!
    expect(card.classList).toContain('surface--layered')
    expect(card.getAttribute('style')).toContain('background:transparent')
    expect(layersOf(card)).toEqual(['surface-layer surface-layer--filter', 'surface-layer surface-layer--fill'])
    const fill = card.querySelector<HTMLElement>('.surface-layer--fill')!
    expect(fill.style.opacity).toBe('0.5')
    expect(fill.style.background).toContain('rgb(18, 52, 86)')
    // Teksten er et søsken av lagene, ikke inni dem.
    expect(card.querySelector('.surface-layer .subfields')).toBeNull()
    expect(card.querySelector(':scope > .subfields')).not.toBeNull()
  })

  it('bruker kortets effekt på innholdet i et kort med tittel og tittelens effekt på tittelplaten', () => {
    for (const style of TITLED_CARD_STYLES) {
      const host = render(createTitledCard('Tittel'), EFFECTS, style)
      const header = host.querySelector('.card-header')
      const body = host.querySelector('.card-body')
      // Tittelen har ingen uskarphet: bare fyllaget.
      expect(layersOf(header).map((c) => c.split(' ').pop()), style).toEqual(['surface-layer--fill'])
      expect(layersOf(body).map((c) => c.split(' ').pop()), style).toEqual(['surface-layer--filter', 'surface-layer--fill'])
      // Ingen innpakning rundt tittel og innhold får filter eller fyll.
      expect(host.querySelector('.zone-content--titled > .surface-layer'), style).toBeNull()
    }
  })

  it('lar et bilde i et kort med tittel være et heldekkende bilde', () => {
    const host = render(createTitledImageCard(null, 'Bilde'), EFFECTS)
    expect(host.querySelector('.card-body--image .surface-layer')).toBeNull()
    expect(layersOf(host.querySelector('.card-header'))).toHaveLength(1)
  })

  it('tegner ikke et usynlig fyll eller et filter uten uskarphet', () => {
    const invisible = render(createUntitledCard('#ffffff'), { ...EFFECTS, card: { opacity: 0, blur: 20, brightness: 1 } })
    expect(layersOf(invisible.querySelector('.zone-content--card'))).toEqual(['surface-layer surface-layer--filter'])
    const sharp = render(createUntitledCard('#ffffff'), { ...EFFECTS, card: { opacity: 0.3, blur: 0, brightness: 1 } })
    expect(layersOf(sharp.querySelector('.zone-content--card'))).toEqual(['surface-layer surface-layer--fill'])
  })

  it('lar en gjennomsiktig fane slutte ved innholdets overkant, med lag som dekker bare fanens egen boks', () => {
    const opaque = render(createTitledCard('Tittel'), undefined, 'tab').querySelector<HTMLElement>('.card-header')!
    const layered = render(createTitledCard('Tittel'), EFFECTS, 'tab').querySelector<HTMLElement>('.card-header')!
    // Den heldekkende fanen går én hjørneradius ned bak innholdet; den gjennomsiktige slutter der innholdet begynner.
    expect(parseFloat(opaque.style.height) - parseFloat(layered.style.height)).toBe(CARD_RADIUS)
    expect(opaque.style.marginBottom).toBe(`-${CARD_RADIUS}px`)
    expect(layered.style.marginBottom).toBe('0px')
    // Fanen står aldri inn over innholdets avrundede hjørner, så lagene trenger ingen maske.
    expect(layersOf(layered)).toEqual(['surface-layer surface-layer--fill'])
    expect(layered.getAttribute('style')).not.toContain('--tab')
    // Samme marg og bredde som den heldekkende fanen.
    expect([layered.style.marginLeft, layered.style.marginRight, layered.style.maxWidth]).toEqual([
      opaque.style.marginLeft,
      opaque.style.marginRight,
      opaque.style.maxWidth,
    ])
    // Skyggen blir på fanen selv.
    expect(layered.style.boxShadow).toBe(opaque.style.boxShadow)
  })

  it('lar også en heldekkende fane slutte ved et gjennomsiktig innholds overkant, med fullt fyll og uten filter', () => {
    const opaque = render(createTitledCard('Tittel'), undefined, 'tab').querySelector<HTMLElement>('.card-header')!
    for (const card of [
      { opacity: 0, blur: 0, brightness: 1 },
      { opacity: 0.5, blur: 0, brightness: 1 },
      { opacity: 0.5, blur: 20, brightness: 1 },
    ]) {
      const header = render(createTitledCard('Tittel'), { card, cardTitle: { opacity: 1, blur: 20, brightness: 1 } }, 'tab').querySelector<HTMLElement>(
        '.card-header',
      )!
      expect(parseFloat(opaque.style.height) - parseFloat(header.style.height), JSON.stringify(card)).toBe(CARD_RADIUS)
      expect(header.style.marginBottom).toBe('0px')
      expect(layersOf(header)).toEqual(['surface-layer surface-layer--fill'])
      expect(header.querySelector<HTMLElement>('.surface-layer--fill')!.style.opacity).toBe('1')
      expect(header.style.boxShadow).toBe(opaque.style.boxShadow)
    }
  })

  it('lar fanen være som før når innholdet er heldekkende, og over et bilde', () => {
    const opaque = render(createTitledCard('Tittel'), undefined, 'tab').querySelector('.card-header')!.outerHTML
    const titleOnlyOpaque = { card: { opacity: 1, blur: 30, brightness: 1 }, cardTitle: { opacity: 1, blur: 0, brightness: 1 } }
    expect(render(createTitledCard('Tittel'), titleOnlyOpaque, 'tab').querySelector('.card-header')!.outerHTML).toBe(opaque)
    const image = (effects?: CardSurfaceEffects) =>
      render(createTitledImageCard(null, 'Bilde'), effects, 'tab').querySelector('.card-header')!.outerHTML
    expect(image({ card: { opacity: 0.4, blur: 10, brightness: 1 }, cardTitle: { opacity: 1, blur: 0, brightness: 1 } })).toBe(image())
  })

  it('lar et innholds egne valg gå foran temaets, egenskap for egenskap', () => {
    const own = withSurfaceOverrides(createUntitledCard('#123456'), { card: { blur: 0 } })
    const card = render(own, EFFECTS).querySelector('.zone-content--card')
    // Dekkevnen arves (0,5), uskarpheten er kortets egen (0).
    expect(layersOf(card)).toEqual(['surface-layer surface-layer--fill'])
    const titled = createTitledCard('Tittel')
    const opaque = withSurfaceOverrides(titled, { card: { opacity: 1 }, cardTitle: { opacity: 1 } })
    expect(render(opaque, EFFECTS).innerHTML).toBe(render(titled).innerHTML)
  })

  it('bruker ikke filter over en ensfarget bakgrunn, men beholder dekkevnen', () => {
    const card = render(createUntitledCard('#123456'), EFFECTS, 'joined', '#101828').querySelector('.zone-content--card')
    expect(layersOf(card)).toEqual(['surface-layer surface-layer--fill'])
  })

  it('velger teksten mot det som synes gjennom en gjennomsiktig flate', () => {
    const textOf = (effects: CardSurfaceEffects) =>
      render(createTitledCard('Tittel'), effects).querySelector<HTMLElement>('.card-body')!.style.color
    // Hvitt innhold er hvitt: svart tekst, som før.
    expect(textOf(NEUTRAL_CARD_SURFACE_EFFECTS)).toBe('rgb(0, 0, 0)')
    // Usynlig hvitt over en mørk bakgrunn: teksten leses mot bakgrunnen.
    expect(textOf({ ...NEUTRAL_CARD_SURFACE_EFFECTS, card: { opacity: 0, blur: 12, brightness: 1 } })).toBe('rgb(255, 255, 255)')
  })
})
