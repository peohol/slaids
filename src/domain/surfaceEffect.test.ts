import { describe, expect, it } from 'vitest'
import {
  accentEffect,
  drawnSurfaceEffect,
  effectiveSurfaceEffects,
  inheritedSurfaceProperties,
  NEUTRAL_THEME_SURFACE_EFFECTS,
  NEUTRAL_SURFACE_EFFECT,
  patchSurfaceOverride,
  SURFACE_BLUR_RANGE,
  SURFACE_BRIGHTNESS_RANGE,
  backdropFilterCss,
  SURFACE_OPACITY_RANGE,
  surfaceEffectRefusal,
  surfaceLayers,
  surfaceOverridesOf,
  themeGroupEffect,
  themeSurfaceEffectsOrNeutral,
  titlePillEffect,
  withSurfaceOverrides,
  withThemeSurfaceValue,
  type CardSurfaceEffects,
  type ThemeSurfaceEffects,
} from './surfaceEffect'
import { createImage, createTitledCard, createTitledImageCard, createUntitledCard } from './content'
import { convertContentKind, setTheme } from './commands'
import { createPresentation } from './presentation'
import { CURRENT_SCHEMA_VERSION, validatePresentation } from './schema'
import { normalizeGradient } from './gradient'
import { migratePresentation } from './migrations'

describe('surfaceEffectRefusal', () => {
  it('godtar endelige tall innenfor grensene, også begge ytterpunktene', () => {
    for (const opacity of [SURFACE_OPACITY_RANGE.min, 0.5, SURFACE_OPACITY_RANGE.max]) {
      for (const blur of [SURFACE_BLUR_RANGE.min, 12.5, SURFACE_BLUR_RANGE.max]) {
        for (const brightness of [SURFACE_BRIGHTNESS_RANGE.min, 1, 1.85, SURFACE_BRIGHTNESS_RANGE.max]) {
          expect(surfaceEffectRefusal({ opacity, blur, brightness }), `${opacity}/${blur}/${brightness}`).toBeNull()
        }
      }
    }
  })

  it('avviser alt annet', () => {
    const bad: unknown[] = [
      null,
      'tett',
      { opacity: 1 },
      { blur: 0 },
      { opacity: -0.01, blur: 0 },
      { opacity: 1.01, blur: 0 },
      { opacity: Number.NaN, blur: 0 },
      { opacity: 1, blur: -1 },
      { opacity: 1, blur: SURFACE_BLUR_RANGE.max + 1 },
      { opacity: 1, blur: Number.POSITIVE_INFINITY },
      { opacity: '1', blur: 0, brightness: 1 },
      { opacity: 1, blur: 0 },
      { opacity: 1, blur: 0, brightness: -0.01 },
      { opacity: 1, blur: 0, brightness: SURFACE_BRIGHTNESS_RANGE.max + 0.01 },
      { opacity: 1, blur: 0, brightness: Number.NaN },
      { opacity: 1, blur: 0, brightness: '1' },
    ]
    for (const value of bad) expect(surfaceEffectRefusal(value), JSON.stringify(value)).not.toBeNull()
  })
})

describe('surfaceLayers', () => {
  it('tegner en heldekkende flate som før, uansett uskarphet', () => {
    expect(surfaceLayers(NEUTRAL_SURFACE_EFFECT)).toBeNull()
    expect(surfaceLayers({ opacity: 1, blur: SURFACE_BLUR_RANGE.max, brightness: 1 })).toBeNull()
  })

  it('tegner heller ikke lysstyrke under en heldekkende flate, men beholder innstillingen', () => {
    expect(surfaceLayers({ opacity: 1, blur: 0, brightness: 3 })).toBeNull()
  })

  it('gir en gjennomsiktig flate et fyllag med dens dekkevne, og filter bare med uskarphet eller lysstyrke', () => {
    expect(surfaceLayers({ opacity: 0.4, blur: 0, brightness: 1 })).toEqual({ fillOpacity: 0.4, blur: 0, brightness: 1, filtered: false })
    expect(surfaceLayers({ opacity: 0.4, blur: 12, brightness: 1 })).toEqual({ fillOpacity: 0.4, blur: 12, brightness: 1, filtered: true })
    // Lysstyrke virker også uten uskarphet.
    expect(surfaceLayers({ opacity: 0.4, blur: 0, brightness: 1.8 })).toEqual({ fillOpacity: 0.4, blur: 0, brightness: 1.8, filtered: true })
    expect(surfaceLayers({ opacity: 0.4, blur: 0, brightness: 0 })).toMatchObject({ filtered: true })
  })

  it('beholder uskarpheten og lysstyrken når fyllet er usynlig', () => {
    expect(surfaceLayers({ opacity: 0, blur: 20, brightness: 2 })).toEqual({ fillOpacity: 0, blur: 20, brightness: 2, filtered: true })
  })
})

describe('backdropFilterCss', () => {
  it('skriver uskarpheten før lysstyrken, og bare det som har virkning', () => {
    const plan = (blur: number, brightness: number) => surfaceLayers({ opacity: 0.5, blur, brightness })!
    expect(backdropFilterCss(plan(16, 1.8))).toBe('blur(16px) brightness(1.8)')
    expect(backdropFilterCss(plan(0, 1.8))).toBe('brightness(1.8)')
    expect(backdropFilterCss(plan(16, 1))).toBe('blur(16px)')
    expect(backdropFilterCss(plan(0, 1))).toBe('none')
    expect(backdropFilterCss(plan(8, 0))).toBe('blur(8px) brightness(0)')
    expect(backdropFilterCss(plan(8, 2), 'calc(8px / 2)')).toBe('blur(calc(8px / 2)) brightness(2)')
  })
})

describe('temaets effekter og kortets egne valg (etappe 2)', () => {
  const titled = () => createTitledCard('Tittel')
  const theme: CardSurfaceEffects = { card: { opacity: 0.5, blur: 12, brightness: 1 }, cardTitle: { opacity: 0.8, blur: 4, brightness: 1 } }

  it('har én kanonisk form for arv: ingen egne valg er et innhold uten feltet', () => {
    const card = titled()
    expect(withSurfaceOverrides(card, {})).toBe(card)
    expect('surfaceEffects' in withSurfaceOverrides(card, { card: {}, cardTitle: {} })).toBe(false)
    const own = withSurfaceOverrides(card, { card: { opacity: 0.2 }, cardTitle: {} })
    expect(own.surfaceEffects).toEqual({ card: { opacity: 0.2 } })
    // En flate typen ikke har, faller bort.
    expect(withSurfaceOverrides(createUntitledCard(), { cardTitle: { opacity: 0.2 } }).surfaceEffects).toBeUndefined()
  })

  it('løser hver egenskap for seg: eget valg, ellers temaets – også eksplisitt 0', () => {
    const own = withSurfaceOverrides(titled(), { card: { blur: 0 }, cardTitle: { opacity: 0 } })
    expect(effectiveSurfaceEffects(theme, own)).toEqual({
      card: { opacity: 0.5, blur: 0, brightness: 1 },
      cardTitle: { opacity: 0, blur: 4, brightness: 1 },
    })
    expect(effectiveSurfaceEffects(theme, titled())).toEqual(theme)
    expect(inheritedSurfaceProperties(own, 'card')).toEqual({ opacity: true, blur: false, brightness: true })
    const bright = withSurfaceOverrides(titled(), { card: { brightness: 2.5 } })
    expect(effectiveSurfaceEffects(theme, bright).card).toEqual({ opacity: 0.5, blur: 12, brightness: 2.5 })
    expect(inheritedSurfaceProperties(bright, 'card')).toEqual({ opacity: true, blur: true, brightness: false })
  })

  it('endrer, beholder og nullstiller egenskaper, og avviser flater og tall som ikke finnes', () => {
    const first = patchSurfaceOverride(titled(), 'card', { opacity: 0.3, blur: 6 })
    if (!first.ok) throw new Error(first.error.message)
    const kept = patchSurfaceOverride(first.value, 'card', { blur: null })
    if (!kept.ok) throw new Error(kept.error.message)
    expect(kept.value.surfaceEffects).toEqual({ card: { opacity: 0.3 } })
    const cleared = patchSurfaceOverride(kept.value, 'card', { opacity: null })
    if (!cleared.ok) throw new Error(cleared.error.message)
    expect(cleared.value.surfaceEffects).toBeUndefined()

    expect(patchSurfaceOverride(createTitledImageCard(null, 'Bilde'), 'card', { opacity: 0.5 }).ok).toBe(false)
    expect(patchSurfaceOverride(createImage(), 'cardTitle', { opacity: 0.5 }).ok).toBe(false)
    for (const bad of [-0.1, 1.1, Number.NaN]) expect(patchSurfaceOverride(titled(), 'card', { opacity: bad }).ok).toBe(false)
    expect(patchSurfaceOverride(titled(), 'card', { blur: SURFACE_BLUR_RANGE.max + 0.5 }).ok).toBe(false)
  })

  it('tar med effektene for flatene begge typene har ved konvertering', () => {
    const own = withSurfaceOverrides(titled(), { card: { opacity: 0.4 }, cardTitle: { blur: 3 } })
    const overridesAfter = (kind: 'untitled-card' | 'titled-image-card') => surfaceOverridesOf(convertContentKind(own, kind))
    expect(overridesAfter('untitled-card')).toEqual({ card: { opacity: 0.4 } })
    expect(overridesAfter('titled-image-card')).toEqual({ cardTitle: { blur: 3 } })
    expect('surfaceEffects' in convertContentKind(own, 'container')).toBe(false)
  })

  it('lar lagringen godta bare den kanoniske formen', () => {
    const deck = createPresentation({ title: 'Effekter' })
    const withContent = (content: unknown) => {
      const copy = JSON.parse(JSON.stringify(deck))
      copy.slides[1].root = { id: 'leaf', kind: 'leaf', content }
      return validatePresentation(copy).ok
    }
    const card = JSON.parse(JSON.stringify(titled()))
    expect(withContent(card)).toBe(true)
    expect(withContent({ ...card, surfaceEffects: { card: { opacity: 0.5 } } })).toBe(true)
    for (const bad of [{}, { card: {} }, { card: { opacity: 2 } }, { card: { shade: 1 } }, { photo: { opacity: 0.5 } }]) {
      expect(withContent({ ...card, surfaceEffects: bad }), JSON.stringify(bad)).toBe(false)
    }
    const image = JSON.parse(JSON.stringify(createTitledImageCard(null, 'Bilde')))
    expect(withContent({ ...image, surfaceEffects: { card: { opacity: 0.5 } } })).toBe(false)
  })

  it('gir eldre dekk nøytrale temaeffekter, så de ser ut som før', () => {
    const deck = JSON.parse(JSON.stringify(createPresentation({ title: 'Fra før' })))
    delete deck.theme.cardEffects
    const migrated = migratePresentation({ ...deck, schemaVersion: 24 })
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect(migrated.value.theme.cardEffects).toEqual(NEUTRAL_THEME_SURFACE_EFFECTS)
    // Et dekk lagret av en nyere Slaids avvises på versjonen, ikke stille.
    expect(migratePresentation({ ...deck, schemaVersion: CURRENT_SCHEMA_VERSION + 1 }).ok).toBe(false)
  })

  it('gir v25-dekk nøytral lysstyrke og beholder opasitet, uskarphet og kortenes egne valg', () => {
    const deck = JSON.parse(JSON.stringify(createPresentation({ title: 'v25' })))
    deck.theme.cardEffects = { card: { opacity: 0.4, blur: 10 }, cardTitle: { opacity: 0.7, blur: 0 } }
    const migrated = migratePresentation({ ...deck, schemaVersion: 25 })
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value.theme.cardEffects).toEqual({
      card: { opacity: 0.4, blur: 10, brightness: 1 },
      cardTitle: { opacity: 0.7, blur: 0, brightness: 1 },
      titlePill: NEUTRAL_SURFACE_EFFECT,
      accent: {},
    })
    expect(validatePresentation(migrated.value).ok).toBe(true)
  })

  it('lar setTheme bare ta gyldige effekter', () => {
    const deck = createPresentation({ title: 'Tema' })
    const effects = { ...theme, titlePill: { opacity: 0.6, blur: 6, brightness: 1.4 }, accent: { brightness: 0.8 } }
    const themed = setTheme(deck, { cardEffects: effects })
    if (!themed.ok) throw new Error(themed.error.message)
    expect(themed.value.theme.cardEffects).toEqual(effects)
    expect(setTheme(deck, { cardEffects: { ...effects, card: { opacity: 1, blur: 99, brightness: 1 } } }).ok).toBe(false)
    expect(setTheme(deck, { cardEffects: { ...effects, accent: { brightness: 4 } } }).ok).toBe(false)
    expect(setTheme(deck, { cardEffects: { ...effects, accent: { glow: 1 } as never } }).ok).toBe(false)
  })

  it('tegner ikke uskarphet over en ensfarget, heldekkende bakgrunn', () => {
    const effect = { opacity: 0.5, blur: 12, brightness: 1 }
    expect(drawnSurfaceEffect(effect, '#123456')).toEqual({ opacity: 0.5, blur: 0, brightness: 1 })
    expect(drawnSurfaceEffect(effect, '#123456ff')).toEqual({ opacity: 0.5, blur: 0, brightness: 1 })
    // Gjennom en gjennomsiktig farge kan noe synes, og en gradient varierer.
    expect(drawnSurfaceEffect(effect, '#12345600')).toBe(effect)
    const gradient = normalizeGradient({ type: 'linear', stops: [{ color: '#000000' }, { color: '#ffffff' }] })
    if (!gradient.ok) throw new Error(gradient.message)
    expect(drawnSurfaceEffect(effect, gradient.value)).toBe(effect)
  })
})

describe('tittelpillene og aksentformateringen i temaet (§ 14.4)', () => {
  const pill = { opacity: 0.5, blur: 6, brightness: 1.5 }
  const effects: ThemeSurfaceEffects = { ...NEUTRAL_THEME_SURFACE_EFFECTS, titlePill: pill, accent: { blur: 0 } }

  it('lar aksentformateringen arve tittelpillene egenskap for egenskap', () => {
    expect(titlePillEffect({ cardEffects: effects })).toEqual(pill)
    expect(accentEffect({ cardEffects: effects })).toEqual({ opacity: 0.5, blur: 0, brightness: 1.5 })
    expect(themeGroupEffect(effects, 'accent')).toEqual(accentEffect({ cardEffects: effects }))
    expect(themeGroupEffect(effects, 'titlePill')).toBe(pill)
    // Et tema uten effektene (som i målingen) tegnes nøytralt.
    expect(accentEffect({})).toEqual(NEUTRAL_SURFACE_EFFECT)
  })

  it('overstyrer og nullstiller aksentens egenskaper, men aldri de andre gruppenes', () => {
    const brighter = withThemeSurfaceValue(effects, 'accent', 'brightness', 0.8)
    expect(brighter.accent).toEqual({ blur: 0, brightness: 0.8 })
    expect(withThemeSurfaceValue(brighter, 'accent', 'blur', null).accent).toEqual({ brightness: 0.8 })
    expect(withThemeSurfaceValue(effects, 'titlePill', 'opacity', 0.2).titlePill).toEqual({ ...pill, opacity: 0.2 })
    expect(withThemeSurfaceValue(effects, 'card', 'blur', null)).toBe(effects)
    // Endringen lager nye objekter og lar det gamle temaet stå.
    expect(effects.accent).toEqual({ blur: 0 })
  })

  it('reparerer lagrede effekter gruppe for gruppe', () => {
    expect(themeSurfaceEffectsOrNeutral(undefined)).toEqual(NEUTRAL_THEME_SURFACE_EFFECTS)
    expect(
      themeSurfaceEffectsOrNeutral({
        card: { opacity: 0.4, blur: 3, brightness: 2 },
        titlePill: { opacity: 7 },
        accent: { opacity: 0.3, blur: 'mye', glow: 1 },
      }),
    ).toEqual({
      card: { opacity: 0.4, blur: 3, brightness: 2 },
      cardTitle: NEUTRAL_SURFACE_EFFECT,
      titlePill: NEUTRAL_SURFACE_EFFECT,
      accent: { opacity: 0.3 },
    })
  })

  it('gir v26-dekk nøytrale tittelpiller og aksent, og vanlige slidetitler', () => {
    const deck = JSON.parse(JSON.stringify(createPresentation({ title: 'v26' })))
    deck.theme.cardEffects = { card: { opacity: 0.4, blur: 10, brightness: 1.2 }, cardTitle: { opacity: 1, blur: 0, brightness: 1 } }
    delete deck.theme.slideTitleStyle
    const migrated = migratePresentation({ ...deck, schemaVersion: 26 })
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect(migrated.value.theme.cardEffects).toEqual({
      card: { opacity: 0.4, blur: 10, brightness: 1.2 },
      cardTitle: NEUTRAL_SURFACE_EFFECT,
      titlePill: NEUTRAL_SURFACE_EFFECT,
      accent: {},
    })
    expect(migrated.value.theme.slideTitleStyle).toBe('text')
    expect(validatePresentation(migrated.value).ok).toBe(true)
  })
})
