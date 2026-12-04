import { describe, expect, it } from 'vitest'
import { normalizeGradient, type Gradient } from './gradient'
import { fillWarningExplanations, fillWarnings, TRANSLUCENT_CONTRAST_WARNING } from './fillWarnings'
import { BUILT_IN_GRADIENTS } from './gradientLibrary'
import { createInteractiveSlide, createPresentation } from './presentation'
import { createCaption, createImage, createTitledImageCard } from './content'
import { titleDoc } from './richdoc'
import type { SurfaceEffect, SurfaceEffectOverride } from './surfaceEffect'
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

  it('finner bildetekster – med egen farge, eller arvet fra aksenten eller korttittelen', () => {
    const { presentation, front, slide } = deck()
    const image = createImage('a1')
    image.image.caption = { ...createCaption(), color: UNREADABLE }
    withContent(slide, image)
    expect(fillWarnings(presentation, slide.id)).toEqual(['caption'])

    // En lesbar egen farge: ingenting, selv om aksenten ikke er det.
    front.accentColor = UNREADABLE
    image.image.caption = { ...createCaption(), color: READABLE }
    expect(fillWarnings(presentation, slide.id)).toEqual([])
    // Uten egen farge arver den aksenten.
    image.image.caption = createCaption()
    expect(fillWarnings(presentation, slide.id)).toEqual(['caption'])

    // I et kort med bilde arver den tittelens farge, som arver aksenten.
    const card = createTitledImageCard('a1', 'Tittel')
    card.image.caption = createCaption()
    withContent(slide, card)
    expect(fillWarnings(presentation, slide.id)).toEqual(['cardTitle', 'caption'])
    card.headerColor = READABLE
    expect(fillWarnings(presentation, slide.id)).toEqual([])
    // Og bare bildeteksten, når den har en egen.
    card.image.caption = { ...createCaption(), color: UNREADABLE }
    expect(fillWarnings(presentation, slide.id)).toEqual(['caption'])
  })

  it('leser gjennomsiktige kort mot bakgrunnen bak dem', () => {
    const { presentation, front, slide } = deck()
    withContent(slide, { id: 'c', kind: 'untitled-card', backgroundColor: '#ffffff', body: { fields: [] } })
    expect(fillWarnings(presentation, slide.id)).toEqual([])
    // Et nesten usynlig kort over en bakgrunn fra svart til hvitt kan ikke leses overalt.
    front.backgroundColor = UNREADABLE
    presentation.theme.cardEffects = { ...presentation.theme.cardEffects, card: { opacity: 0.1, blur: 0, brightness: 1 } }
    expect(fillWarnings(presentation, slide.id)).toEqual(['background', 'translucentCard'])
    // Kortets eget valg går foran temaet.
    withContent(slide, {
      id: 'c',
      kind: 'untitled-card',
      backgroundColor: '#ffffff',
      body: { fields: [] },
      surfaceEffects: { card: { opacity: 1 } },
    })
    expect(fillWarnings(presentation, slide.id)).toEqual(['background'])
  })

  it('sier ingenting om en miniapp-slide, som fyller hele flaten selv', () => {
    const { presentation: base, front } = deck()
    front.backgroundColor = UNREADABLE
    const app = createInteractiveSlide({ name: 'App', fileName: 'app.html', html: '<p>Hei</p>' })
    const presentation: Presentation = { ...base, slides: [...base.slides, app] }
    expect(fillWarnings(presentation, app.id)).toEqual([])
  })

  it('kjenner ikke en slide som ikke finnes', () => {
    expect(fillWarnings(deck().presentation, 'borte')).toEqual([])
  })
})

describe('fillWarnings for tittelpiller og aksentpiller (§ 14.4)', () => {
  /** Svart til mørk grå: hvit tekst kan leses over hele, til noe gjør den lysere. */
  const DARK = gradient(['#000000', '#555555'])
  const CLEAR = (brightness: number): SurfaceEffect => ({ opacity: 0, blur: 0, brightness })

  function pillDeck(effects: { card?: SurfaceEffect; titlePill?: SurfaceEffect; accent?: SurfaceEffectOverride } = {}) {
    const { presentation, front, slide } = deck()
    front.backgroundColor = DARK
    front.accentColor = '#888888'
    slide.title = titleDoc('Tittel')
    presentation.theme.slideTitleStyle = 'pill'
    // Aksentformateringen frikobles med tittelpillenes verdier, slik den arvet dem før fellesverdien (§ 15.6 D).
    presentation.theme.cardEffects = { ...presentation.theme.cardEffects, ...effects, accent: { ...effects.titlePill, ...effects.accent } }
    return { presentation, front, slide }
  }

  const heading = (color?: unknown) => ({ type: 'doc', content: [{ type: 'heading', attrs: color ? { color } : {} }] })

  it('leser tittelpillene mot det som synes gjennom dem, med lysstyrken', () => {
    // Heldekkende grå pille: lesbar.
    const plain = pillDeck()
    expect(fillWarnings(plain.presentation, plain.slide.id)).toEqual([])
    // Helt gjennomsiktig og 300 % lysere: svart til hvitt bak teksten, også på inndelingssiden.
    const bright = pillDeck({ titlePill: CLEAR(3) })
    expect(fillWarnings(bright.presentation, bright.slide.id)).toEqual(['translucentAccent'])
    expect(fillWarnings(bright.presentation, bright.front.id)).toEqual(['translucentAccent'])
    expect(fillWarningExplanations(['translucentAccent'])).toEqual([TRANSLUCENT_CONTRAST_WARNING])
    // En uleselig aksent som ikke synes (opasitet 0) over en rolig bakgrunn er ikke et funn.
    const hidden = pillDeck({ titlePill: CLEAR(1) })
    hidden.front.backgroundColor = '#101828'
    hidden.front.accentColor = UNREADABLE
    expect(fillWarnings(hidden.presentation, hidden.slide.id)).toEqual([])
    // Heldekkende er det aksentfargen selv, som før.
    hidden.presentation.theme.cardEffects = { ...hidden.presentation.theme.cardEffects, titlePill: { opacity: 1, blur: 0, brightness: 1 } }
    expect(fillWarnings(hidden.presentation, hidden.slide.id)).toEqual(['accent'])
  })

  it('leser aksentpillene mot kortet de står i, med lysstyrkene ganget sammen', () => {
    const card = { id: 'c', kind: 'untitled-card', backgroundColor: '#ffffff', body: { fields: [{ doc: heading() }] } }
    const both = pillDeck({ card: CLEAR(1.6), titlePill: CLEAR(1.6) })
    withContent(both.slide, card)
    // Kortet og pillen hver for seg gjør ikke bakgrunnen lys nok til å bli et problem …
    const cardOnly = pillDeck({ card: CLEAR(1.6), titlePill: { opacity: 1, blur: 0, brightness: 1 } })
    withContent(cardOnly.slide, card)
    expect(fillWarnings(cardOnly.presentation, cardOnly.slide.id)).toEqual([])
    const pillOnly = pillDeck({ card: CLEAR(1), titlePill: CLEAR(1.6) })
    pillOnly.presentation.theme.slideTitleStyle = 'text'
    withContent(pillOnly.slide, card)
    expect(fillWarnings(pillOnly.presentation, pillOnly.slide.id)).toEqual([])
    // … men sammen (256 %) er det som tegnes bak overskriften, for lyst for hvit tekst.
    both.presentation.theme.slideTitleStyle = 'text'
    expect(fillWarnings(both.presentation, both.slide.id)).toEqual(['translucentHeading'])
  })

  it('bruker aksentformateringens egne valg og overskriftens farge, arvet eller egen', () => {
    // Tittelpillene er gjennomsiktige og lesbare, og aksentpillene har de samme verdiene.
    const base = pillDeck({ titlePill: CLEAR(1) })
    base.front.backgroundColor = '#101828'
    base.presentation.theme.slideTitleStyle = 'text'
    // Kortets tittelfarge er uleselig, og overskriften arver den: usynlig i en gjennomsiktig pille.
    withContent(base.slide, {
      id: 'c',
      kind: 'titled-card',
      headerColor: UNREADABLE,
      title: { type: 'doc', content: [] },
      body: { fields: [{ doc: heading() }] },
    })
    expect(fillWarnings(base.presentation, base.slide.id)).toEqual(['cardTitle'])
    // Aksentformateringen overstyrer bare dekkevnen til heldekkende: da er det fargen selv.
    base.presentation.theme.cardEffects = { ...base.presentation.theme.cardEffects, accent: { ...base.presentation.theme.cardEffects.accent, opacity: 1 } }
    expect(fillWarnings(base.presentation, base.slide.id)).toEqual(['cardTitle', 'heading'])

    // En egen farge på overskriften følger de samme reglene, i et helt gjennomsiktig kort.
    const own = pillDeck({ card: CLEAR(1), titlePill: CLEAR(1) })
    own.front.backgroundColor = '#101828'
    own.presentation.theme.slideTitleStyle = 'text'
    withContent(own.slide, { id: 'c', kind: 'untitled-card', backgroundColor: '#ffffff', body: { fields: [{ doc: heading(UNREADABLE) }] } })
    expect(fillWarnings(own.presentation, own.slide.id)).toEqual([])
    own.presentation.theme.cardEffects = { ...own.presentation.theme.cardEffects, accent: { ...own.presentation.theme.cardEffects.accent, opacity: 0.6 } }
    expect(fillWarnings(own.presentation, own.slide.id)).toEqual(['translucentHeading'])
  })
})
