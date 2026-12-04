/**
 * Felles grunnlag for temaarbeidsflaten (§ 15.6): v28 gjør om skriftene,
 * skyggen, bakgrunnseffektene og fremdriftsindikatoren – i dekk, delte
 * snapshots, temamaler og det lokale standardtemaet – slik at alt tegnes
 * nøyaktig som før.
 */

import { describe, expect, it } from 'vitest'
import { boxShadowCss, boxShadowReach, DEFAULT_BOX_SHADOW } from './boxShadow'
import { fontStackFor, themeFont, themeFontsOrDefault, themeFontStacks, THEME_FONT_ROLES, withChosenFont } from './fonts'
import { cardShadow, cardShadowReach, scaledZoneClipMargin } from './metrics'
import { migratePresentation, themeInCurrentShape } from './migrations'
import { createPresentation, defaultTheme } from './presentation'
import { CURRENT_SCHEMA_VERSION, validatePresentation } from './schema'
import { setTheme } from './commands'
import { parseThemeTemplateContent } from './themeTemplate'
import { themeGroupEffect, THEME_SURFACE_GROUPS } from './surfaceEffect'

/** Et dekk slik v27 lagret det: skriftene som to felt, ingen skyggeverdier og ingen indikator. */
function v27Deck(theme: Record<string, unknown> = {}) {
  const deck = JSON.parse(JSON.stringify(createPresentation({ title: 'v27' })))
  const { fonts: _fonts, boxShadow: _shadow, progressIndicator: _progress, ...rest } = deck.theme
  deck.theme = {
    ...rest,
    headingFontFamily: fontStackFor('quicksand'),
    bodyFontFamily: fontStackFor('atkinson'),
    cardEffects: {
      card: { opacity: 1, blur: 0, brightness: 1 },
      cardTitle: { opacity: 1, blur: 0, brightness: 1 },
      titlePill: { opacity: 1, blur: 0, brightness: 1 },
      accent: {},
    },
    ...theme,
  }
  return { ...deck, schemaVersion: 27 }
}

function migrated(input: unknown) {
  const result = migratePresentation(input)
  if (!result.ok) throw new Error(result.error.message)
  expect(result.value.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
  expect(validatePresentation(result.value).ok).toBe(true)
  return result.value
}

describe('skriftene (§ 15.6 B)', () => {
  it('gjør overskriftsskriften til den felles og gir brødteksten sin egen når den var en annen', () => {
    const theme = migrated(v27Deck()).theme
    expect(theme.fonts).toEqual({ base: fontStackFor('quicksand'), body: fontStackFor('atkinson') })
    expect(themeFont(theme, 'titles')).toBe(fontStackFor('quicksand'))
    expect(themeFont(theme, 'cardTitles')).toBe(fontStackFor('quicksand'))
    expect(themeFont(theme, 'body')).toBe(fontStackFor('atkinson'))
    expect('headingFontFamily' in theme).toBe(false)
  })

  it('lar alle roller følge den felles når de to var like', () => {
    const stack = fontStackFor('inter')
    expect(migrated(v27Deck({ headingFontFamily: stack, bodyFontFamily: stack })).theme.fonts).toEqual({ base: stack })
  })

  it('beholder en lagret stabel utenfor katalogen og gir manglende verdier standard', () => {
    expect(themeFontsOrDefault({ headingFontFamily: 'Calibri, sans-serif' })).toEqual({
      base: 'Calibri, sans-serif',
      body: defaultTheme().fonts.body,
    })
    expect(themeFontsOrDefault({})).toEqual(defaultTheme().fonts)
    expect(themeFontsOrDefault({ fonts: { base: ' ', titles: 'X', glyph: 'Y' } })).toEqual({
      base: defaultTheme().fonts.base,
      titles: 'X',
    })
  })

  it('laster hver skrift temaet faktisk tegner i, én gang', () => {
    const theme = { fonts: { base: 'A', cardTitles: 'B', body: 'A' } }
    expect(THEME_FONT_ROLES.map((role) => themeFont(theme, role))).toEqual(['A', 'B', 'A'])
    expect(themeFontStacks(theme)).toEqual(['A', 'B'])
  })

  it('lar en velger for én rolle endre den rollen og ikke mer enn den lover', () => {
    const fonts = { base: 'A', body: 'B' }
    // Titlene følger den felles: valget setter den, korttitlene følger med, brødteksten står.
    expect(withChosenFont(fonts, 'titles', 'C', ['cardTitles'])).toEqual({ base: 'C', body: 'B' })
    // En brødtekst som fulgte den felles, holdes fast når titlene byttes.
    expect(withChosenFont({ base: 'A' }, 'titles', 'C', ['cardTitles'])).toEqual({ base: 'C', body: 'A' })
    // Har titlene en egen skrift, endres bare den: korttitlene og den felles står.
    const separate = { base: 'A', titles: 'T', body: 'B' }
    expect(withChosenFont(separate, 'titles', 'C', ['cardTitles'])).toEqual({ base: 'A', titles: 'C', body: 'B' })
    expect(withChosenFont(separate, 'body', 'D')).toEqual({ base: 'A', titles: 'T', body: 'D' })
    // En brødtekst som fulgte den felles, endrer ikke titlene når den velges.
    expect(withChosenFont({ base: 'A', titles: 'T' }, 'body', 'D')).toEqual({ base: 'D', titles: 'T', cardTitles: 'A' })
  })

  it('lar setTheme ta bare gyldige skrifter', () => {
    const deck = createPresentation({ title: 'Skrift' })
    const themed = setTheme(deck, { fonts: { base: fontStackFor('inter'), cardTitles: fontStackFor('merriweather') } })
    if (!themed.ok) throw new Error(themed.error.message)
    expect(themed.value.theme.fonts).toEqual({ base: fontStackFor('inter'), cardTitles: fontStackFor('merriweather') })
    expect(setTheme(deck, { fonts: { base: '' } }).ok).toBe(false)
    expect(setTheme(deck, { fonts: { base: 'A', body: ' ' } }).ok).toBe(false)
    expect(setTheme(deck, { fonts: { base: 'A', heading: 'B' } as never }).ok).toBe(false)
  })
})

describe('skyggen (§ 15.6 C)', () => {
  it('gir gamle dekk nøyaktig skyggen de hadde, og beholder av/på', () => {
    for (const boxShadows of [true, false]) {
      const theme = migrated(v27Deck({ boxShadows })).theme
      expect(theme.boxShadow).toEqual(DEFAULT_BOX_SHADOW)
      expect(theme.boxShadows).toBe(boxShadows)
    }
    expect(cardShadow(defaultTheme())).toBe('0 5px 16px rgba(0, 0, 0, 0.28), 0 1px 3px rgba(0, 0, 0, 0.2)')
    expect(cardShadow({ ...defaultTheme(), boxShadows: false })).toBe('none')
  })

  it('tegner skyggen temaet har, og beholder verdiene når skyggene er av', () => {
    const shadow = { ...DEFAULT_BOX_SHADOW, offsetX: -4, color: '#336699', opacity: 0.5 }
    expect(cardShadow({ ...defaultTheme(), boxShadow: shadow })).toBe(boxShadowCss(shadow))
    const deck = createPresentation({ title: 'Skygge' })
    const off = setTheme(deck, { boxShadow: shadow, boxShadows: false })
    if (!off.ok) throw new Error(off.error.message)
    expect(off.value.theme.boxShadow).toEqual(shadow)
    expect(setTheme(deck, { boxShadow: { ...shadow, blur: 999 } }).ok).toBe(false)
  })
})

describe('hvor langt skyggen når (§ 15.6 C)', () => {
  it('er forskyvningen langs den lengste aksen pluss spredning og uskarphet, i begge retninger', () => {
    expect(boxShadowReach(DEFAULT_BOX_SHADOW)).toBe(5 + 16)
    const sharp = { ...DEFAULT_BOX_SHADOW, blur: 0, spread: 0, opacity: 1 }
    for (const offset of [64, -64]) {
      expect(boxShadowReach({ ...sharp, offsetX: offset, offsetY: 0 })).toBe(64)
      expect(boxShadowReach({ ...sharp, offsetX: 0, offsetY: offset })).toBe(64)
    }
    expect(boxShadowReach({ ...sharp, offsetX: 64, offsetY: -64, spread: 32, blur: 64 })).toBe(160)
    // En negativ spredning gjør skyggen mindre, men aldri lenger.
    expect(boxShadowReach({ ...sharp, offsetY: 10, spread: -8 })).toBe(10)
  })

  it('er 0 når skyggen ikke synes, eller temaet har skrudd av skygger', () => {
    expect(boxShadowReach({ ...DEFAULT_BOX_SHADOW, opacity: 0 })).toBe(0)
    expect(cardShadowReach({ ...defaultTheme(), boxShadows: false })).toBe(0)
    expect(cardShadowReach(defaultTheme())).toBe(boxShadowReach(DEFAULT_BOX_SHADOW))
  })

  it('gir en forminsket sone en klippemargin som rommer skyggen, og aldri mindre enn før', () => {
    expect(scaledZoneClipMargin(defaultTheme())).toBe(24)
    expect(scaledZoneClipMargin({ ...defaultTheme(), boxShadows: false })).toBe(24)
    const far = { ...DEFAULT_BOX_SHADOW, offsetX: -64, blur: 64, spread: 32 }
    expect(scaledZoneClipMargin({ ...defaultTheme(), boxShadow: far })).toBe(160)
  })
})

describe('bakgrunnseffektene (§ 15.6 D)', () => {
  it('tegner hver gruppe som før etter migreringen', () => {
    const titlePill = { opacity: 0.6, blur: 8, brightness: 1.3 }
    const theme = migrated(v27Deck({ cardEffects: { card: titlePill, cardTitle: titlePill, titlePill, accent: { opacity: 1 } } })).theme
    expect(theme.cardEffects.shared).toEqual(titlePill)
    for (const group of THEME_SURFACE_GROUPS.filter((group) => group !== 'accent')) {
      expect(themeGroupEffect(theme.cardEffects, group)).toEqual(titlePill)
    }
    expect(themeGroupEffect(theme.cardEffects, 'accent')).toEqual({ ...titlePill, opacity: 1 })
  })
})

describe('fremdriftsindikatoren (§ 15.6 F)', () => {
  it('er på for nye og gamle dekk, og et lagret valg beholdes', () => {
    expect(defaultTheme().progressIndicator).toBe(true)
    expect(migrated(v27Deck()).theme.progressIndicator).toBe(true)
    const off = setTheme(createPresentation({ title: 'Av' }), { progressIndicator: false })
    if (!off.ok) throw new Error(off.error.message)
    expect(migrated(JSON.parse(JSON.stringify(off.value))).theme.progressIndicator).toBe(false)
  })
})

describe('felles lesing av lagrede temaer', () => {
  it('leser en temamal fra før v28 slik et dekk ville blitt lest', () => {
    const legacy = v27Deck({ boxShadows: false }).theme as Record<string, unknown>
    const { logo: _logo, ...theme } = legacy
    const content = parseThemeTemplateContent({
      theme,
      front: { backgroundColor: '#000000', accentColor: '#ffffff' },
      logo: null,
    })
    expect(content).not.toBeNull()
    const deckTheme = migrated(v27Deck({ boxShadows: false })).theme
    const { logo: _deckLogo, ...expected } = deckTheme
    expect(content!.theme).toEqual(expected)
  })

  it('gir det samme for et tema i dagens form, uansett hvor mange ganger det leses', () => {
    const current = defaultTheme() as unknown as Record<string, unknown>
    expect(themeInCurrentShape(current)).toEqual(current)
    expect(themeInCurrentShape(themeInCurrentShape(current))).toEqual(current)
  })

  it('avviser et dekk lagret av en nyere Slaids på versjonen', () => {
    const deck = JSON.parse(JSON.stringify(createPresentation({ title: 'Ny' })))
    expect(migratePresentation({ ...deck, schemaVersion: CURRENT_SCHEMA_VERSION + 1 }).ok).toBe(false)
  })
})
