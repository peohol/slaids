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
  isActiveSurfaceValue,
  linkedSurfaceProperties,
  SURFACE_PROPERTIES,
  SURFACE_STEPS,
  themeSurfaceChoiceRefusal,
  THEME_SURFACE_GROUPS,
  themeCardSurfaceEffects,
  themeGroupEffect,
  themeSurfaceEffectsOrNeutral,
  titlePillEffect,
  withSharedSurfaceValue,
  withSurfaceOverrides,
  withThemeSurfaceValue,
  type CardSurfaceEffects,
  type SurfaceEffect,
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
    const neutral = NEUTRAL_SURFACE_EFFECT
    const first = patchSurfaceOverride(titled(), 'card', { opacity: 0.3, blur: 8 }, neutral)
    if (!first.ok) throw new Error(first.error.message)
    const kept = patchSurfaceOverride(first.value, 'card', { blur: null }, neutral)
    if (!kept.ok) throw new Error(kept.error.message)
    expect(kept.value.surfaceEffects).toEqual({ card: { opacity: 0.3 } })
    const cleared = patchSurfaceOverride(kept.value, 'card', { opacity: null }, neutral)
    if (!cleared.ok) throw new Error(cleared.error.message)
    expect(cleared.value.surfaceEffects).toBeUndefined()

    expect(patchSurfaceOverride(createTitledImageCard(null, 'Bilde'), 'card', { opacity: 0.5 }, neutral).ok).toBe(false)
    expect(patchSurfaceOverride(createImage(), 'cardTitle', { opacity: 0.5 }, neutral).ok).toBe(false)
    for (const bad of [-0.1, 1.1, Number.NaN]) expect(patchSurfaceOverride(titled(), 'card', { opacity: bad }, neutral).ok).toBe(false)
    expect(patchSurfaceOverride(titled(), 'card', { blur: SURFACE_BLUR_RANGE.max + 0.5 }, neutral).ok).toBe(false)
  })

  it('tar nye valg bare på trinnene, men lar kortet beholde eller overta en eldre verdi det viser', () => {
    const neutral = NEUTRAL_SURFACE_EFFECT
    // Hvert trinn er et lovlig nytt valg; et tall mellom trinnene er det ikke.
    for (const property of SURFACE_PROPERTIES) {
      for (const step of SURFACE_STEPS[property]) {
        expect(patchSurfaceOverride(titled(), 'card', { [property]: step }, neutral).ok, `${property} ${step}`).toBe(true)
      }
    }
    for (const [property, value] of [['opacity', 0.35], ['blur', 12], ['brightness', 0.8], ['brightness', 2.5]] as const) {
      const refused = patchSurfaceOverride(titled(), 'card', { [property]: value }, neutral)
      expect(refused.ok, `${property} ${value}`).toBe(false)
      if (!refused.ok) expect(refused.error.message).toContain('trinnene')
    }
    // Et kort med en eldre egen verdi kan sende den samme verdien igjen (en rundtur) …
    const legacy = withSurfaceOverrides(titled(), { card: { blur: 12 } })
    expect(patchSurfaceOverride(legacy, 'card', { blur: 12, opacity: 0.5 }, neutral).ok).toBe(true)
    // … og et kort som arver en eldre verdi fra temaet, kan gjøre den til sin egen uten å endre utseendet.
    const inheritedLegacy = { ...neutral, brightness: 0.8 }
    const own = patchSurfaceOverride(titled(), 'card', { brightness: 0.8 }, inheritedLegacy)
    if (!own.ok) throw new Error(own.error.message)
    expect(own.value.surfaceEffects).toEqual({ card: { brightness: 0.8 } })
    expect(patchSurfaceOverride(titled(), 'card', { brightness: 0.9 }, inheritedLegacy).ok).toBe(false)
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
    // Fellesverdien er den hyppigste verdien; avvikene er frikoblet med sin verdi.
    expect(migrated.value.theme.cardEffects).toEqual({
      shared: NEUTRAL_SURFACE_EFFECT,
      card: { opacity: 0.4, blur: 10 },
      cardTitle: { opacity: 0.7 },
      titlePill: {},
      accent: {},
    })
    expect(validatePresentation(migrated.value).ok).toBe(true)
  })

  it('lar setTheme bare ta gyldige effekter', () => {
    const deck = createPresentation({ title: 'Tema' })
    const effects: ThemeSurfaceEffects = {
      shared: { opacity: 0.8, blur: 4, brightness: 1 },
      card: { opacity: 0.5 },
      cardTitle: {},
      titlePill: { opacity: 0.6, blur: 8, brightness: 1.4 },
      accent: { brightness: 2 },
    }
    const themed = setTheme(deck, { cardEffects: effects })
    if (!themed.ok) throw new Error(themed.error.message)
    expect(themed.value.theme.cardEffects).toEqual(effects)
    expect(setTheme(deck, { cardEffects: { ...effects, card: { blur: 99 } } }).ok).toBe(false)
    expect(setTheme(deck, { cardEffects: { ...effects, shared: { opacity: 1, blur: 0 } as never } }).ok).toBe(false)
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

describe('fellesverdi og kobling per gruppe og egenskap (§ 15.6 D)', () => {
  const pill = { opacity: 0.5, blur: 6, brightness: 1.5 }
  const effects: ThemeSurfaceEffects = { ...NEUTRAL_THEME_SURFACE_EFFECTS, titlePill: pill, accent: { blur: 4 } }

  it('tegner hver gruppe med egne valg over fellesverdien', () => {
    expect(titlePillEffect({ cardEffects: effects })).toEqual(pill)
    expect(accentEffect({ cardEffects: effects })).toEqual({ opacity: 1, blur: 4, brightness: 1 })
    expect(themeGroupEffect(effects, 'card')).toBe(NEUTRAL_SURFACE_EFFECT)
    expect(themeCardSurfaceEffects({ cardEffects: effects })).toEqual({ card: NEUTRAL_SURFACE_EFFECT, cardTitle: NEUTRAL_SURFACE_EFFECT })
    expect(linkedSurfaceProperties(effects, 'accent')).toEqual({ opacity: true, blur: false, brightness: true })
    // Et tema uten effektene (som i målingen) tegnes nøytralt.
    expect(accentEffect({})).toEqual(NEUTRAL_SURFACE_EFFECT)
  })

  it('lar fellesjusteringen endre bare koblede verdier', () => {
    const shared = withSharedSurfaceValue(effects, 'blur', 16)
    expect(themeGroupEffect(shared, 'card').blur).toBe(16)
    expect(themeGroupEffect(shared, 'cardTitle').blur).toBe(16)
    // Frikoblede grupper står fast.
    expect(themeGroupEffect(shared, 'titlePill').blur).toBe(6)
    expect(themeGroupEffect(shared, 'accent').blur).toBe(4)
    // Fellesverdien kopieres aldri inn i gruppene.
    expect(shared.card).toEqual({})
    expect(effects.shared.blur).toBe(0)
  })

  it('frikobler med et tall og kobler igjen med null, uten å røre andre grupper', () => {
    const unlinked = withThemeSurfaceValue(effects, 'card', 'opacity', 0.7)
    expect(unlinked.card).toEqual({ opacity: 0.7 })
    const relinked = withThemeSurfaceValue(unlinked, 'card', 'opacity', null)
    expect(relinked.card).toEqual({})
    expect(themeGroupEffect(relinked, 'card')).toEqual(NEUTRAL_SURFACE_EFFECT)
    expect(relinked.titlePill).toBe(pill)
    expect(effects.card).toEqual({})
  })

  it('har trinn for nye valg, men beholder eldre verdier utenfor trinnene', () => {
    expect(SURFACE_STEPS.opacity).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1])
    expect(SURFACE_STEPS.blur).toEqual([0, 1, 2, 4, 8, 16, 32])
    expect(SURFACE_STEPS.brightness).toEqual([1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2])
    expect(isActiveSurfaceValue('opacity', 0.3)).toBe(true)
    expect(isActiveSurfaceValue('opacity', 0.35)).toBe(false)
    expect(isActiveSurfaceValue('blur', 12)).toBe(false)
    expect(isActiveSurfaceValue('brightness', 0.8)).toBe(false)
    // Det feltet allerede viser, kan alltid beholdes: frikobling på en eldre fellesverdi.
    expect(isActiveSurfaceValue('blur', 12, 12)).toBe(true)
    expect(isActiveSurfaceValue('brightness', 0.8, 0.8)).toBe(true)
    // Lagrede data kan ha alt innenfor de videre grensene.
    expect(SURFACE_BLUR_RANGE.max).toBe(32)
    expect(SURFACE_BRIGHTNESS_RANGE).toEqual({ min: 0, max: 3 })
  })

  it('godtar som nytt valg bare trinn, eller det feltet viste før endringen', () => {
    const legacy: ThemeSurfaceEffects = {
      ...NEUTRAL_THEME_SURFACE_EFFECTS,
      shared: { opacity: 1, blur: 12, brightness: 0.8 },
      titlePill: { opacity: 0.35 },
    }
    // Ingen endring og frikobling på det feltet viser (også eldre verdier) er lov.
    expect(themeSurfaceChoiceRefusal(legacy, legacy)).toBeNull()
    expect(themeSurfaceChoiceRefusal(legacy, withThemeSurfaceValue(legacy, 'card', 'blur', 12))).toBeNull()
    expect(themeSurfaceChoiceRefusal(legacy, withThemeSurfaceValue(legacy, 'accent', 'brightness', 0.8))).toBeNull()
    // Kobling er alltid lov, også bort fra en eldre egen verdi.
    expect(themeSurfaceChoiceRefusal(legacy, withThemeSurfaceValue(legacy, 'titlePill', 'opacity', null))).toBeNull()
    // Trinn er lov i fellesverdien og i hver gruppe.
    for (const property of SURFACE_PROPERTIES) {
      for (const step of SURFACE_STEPS[property]) {
        expect(themeSurfaceChoiceRefusal(legacy, withSharedSurfaceValue(legacy, property, step))).toBeNull()
        for (const group of THEME_SURFACE_GROUPS) {
          expect(themeSurfaceChoiceRefusal(legacy, withThemeSurfaceValue(legacy, group, property, step))).toBeNull()
        }
      }
    }
    // Nye verdier mellom trinnene avvises, i fellesverdien og i gruppene.
    expect(themeSurfaceChoiceRefusal(legacy, withSharedSurfaceValue(legacy, 'blur', 13))).toContain('trinnene')
    expect(themeSurfaceChoiceRefusal(legacy, withSharedSurfaceValue(legacy, 'brightness', 0.9))).toContain('trinnene')
    expect(themeSurfaceChoiceRefusal(legacy, withThemeSurfaceValue(legacy, 'card', 'opacity', 0.35))).toContain('card:')
    // En frikoblet gruppe kan ikke ta en annen gruppes eldre verdi.
    expect(themeSurfaceChoiceRefusal(legacy, withThemeSurfaceValue(legacy, 'cardTitle', 'opacity', 0.35))).toContain('cardTitle:')
  })

  it('lar setTheme avvise nye verdier mellom trinnene, men bevare eldre verdier', () => {
    const deck = createPresentation({ title: 'Trinn' })
    const legacyDeck = {
      ...deck,
      theme: { ...deck.theme, cardEffects: { ...deck.theme.cardEffects, shared: { opacity: 1, blur: 12, brightness: 0.8 } } },
    }
    const effects = legacyDeck.theme.cardEffects
    const refused = setTheme(legacyDeck, { cardEffects: withSharedSurfaceValue(effects, 'blur', 10) })
    expect(refused.ok).toBe(false)
    const unlinked = setTheme(legacyDeck, { cardEffects: withThemeSurfaceValue(effects, 'card', 'blur', 12) })
    if (!unlinked.ok) throw new Error(unlinked.error.message)
    expect(unlinked.value.theme.cardEffects.card).toEqual({ blur: 12 })
    // En annen endring i temaet rører ikke de eldre verdiene.
    const spaced = setTheme(unlinked.value, { boxShadows: false })
    if (!spaced.ok) throw new Error(spaced.error.message)
    expect(spaced.value.theme.cardEffects.shared).toEqual({ opacity: 1, blur: 12, brightness: 0.8 })
  })

  it('reparerer lagrede effekter i dagens form', () => {
    expect(themeSurfaceEffectsOrNeutral(undefined)).toEqual(NEUTRAL_THEME_SURFACE_EFFECTS)
    expect(
      themeSurfaceEffectsOrNeutral({
        shared: { opacity: 0.4, blur: 'mye' },
        card: { blur: 8, glow: 1 },
        titlePill: { opacity: 7 },
        accent: 'ingen',
      }),
    ).toEqual({ shared: { opacity: 0.4, blur: 0, brightness: 1 }, card: { blur: 8 }, cardTitle: {}, titlePill: {}, accent: {} })
  })
})

describe('migrering av effektene til fellesverdi (v27 → v28)', () => {
  const v27 = (cardEffects: unknown) => {
    const deck = JSON.parse(JSON.stringify(createPresentation({ title: 'v27' })))
    deck.theme.cardEffects = cardEffects
    const migrated = migratePresentation({ ...deck, schemaVersion: 27 })
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(validatePresentation(migrated.value).ok).toBe(true)
    return migrated.value.theme.cardEffects
  }
  const legacyGroups = (legacy: { card: SurfaceEffect; cardTitle: SurfaceEffect; titlePill: SurfaceEffect; accent: Partial<SurfaceEffect> }) => ({
    card: legacy.card,
    cardTitle: legacy.cardTitle,
    titlePill: legacy.titlePill,
    accent: { ...legacy.titlePill, ...legacy.accent },
  })

  it('tegner hver gruppe med nøyaktig samme verdi som før, også aksenten som arvet tittelpillene', () => {
    const legacies = [
      { card: NEUTRAL_SURFACE_EFFECT, cardTitle: NEUTRAL_SURFACE_EFFECT, titlePill: { opacity: 0.5, blur: 6, brightness: 1.5 }, accent: { blur: 0 } },
      { card: { opacity: 0.8, blur: 8, brightness: 0.7 }, cardTitle: { opacity: 0.8, blur: 8, brightness: 0.7 }, titlePill: NEUTRAL_SURFACE_EFFECT, accent: {} },
      { card: { opacity: 0.55, blur: 24, brightness: 2.6 }, cardTitle: { opacity: 0.3, blur: 3, brightness: 1 }, titlePill: { opacity: 0.55, blur: 3, brightness: 1 }, accent: { opacity: 0.3 } },
    ]
    for (const legacy of legacies) {
      const migrated = v27(legacy)
      const expected = legacyGroups(legacy)
      for (const group of THEME_SURFACE_GROUPS) {
        expect(themeGroupEffect(migrated, group), `${JSON.stringify(legacy)} ${group}`).toEqual(expected[group])
      }
    }
  })

  it('velger den hyppigste verdien som fellesverdi, nøytral ved likhet, ellers første gruppe', () => {
    const all = (effect: SurfaceEffect) => ({ card: effect, cardTitle: effect, titlePill: effect, accent: {} })
    expect(v27(all({ opacity: 0.8, blur: 8, brightness: 1.2 }))).toEqual({
      shared: { opacity: 0.8, blur: 8, brightness: 1.2 },
      card: {},
      cardTitle: {},
      titlePill: {},
      accent: {},
    })
    // To mot to: nøytral vinner når den er blant de like.
    const neutralTie = v27({ card: NEUTRAL_SURFACE_EFFECT, cardTitle: NEUTRAL_SURFACE_EFFECT, titlePill: { opacity: 0.5, blur: 0, brightness: 1 }, accent: {} })
    expect(neutralTie.shared.opacity).toBe(1)
    expect(neutralTie.titlePill).toEqual({ opacity: 0.5 })
    expect(neutralTie.accent).toEqual({ opacity: 0.5 })
    // To mot to uten nøytral: den første gruppens verdi.
    const firstTie = v27({
      card: { opacity: 0.5, blur: 0, brightness: 1 },
      cardTitle: { opacity: 0.5, blur: 0, brightness: 1 },
      titlePill: { opacity: 0.7, blur: 0, brightness: 1 },
      accent: {},
    })
    expect(firstTie.shared.opacity).toBe(0.5)
    expect(firstTie.titlePill).toEqual({ opacity: 0.7 })
  })

  it('beholder aksentens uttrykkelige valg frikoblet, også når tallet er lik fellesverdien', () => {
    const migrated = v27({
      card: NEUTRAL_SURFACE_EFFECT,
      cardTitle: NEUTRAL_SURFACE_EFFECT,
      titlePill: NEUTRAL_SURFACE_EFFECT,
      accent: { opacity: 1 },
    })
    expect(migrated.shared).toEqual(NEUTRAL_SURFACE_EFFECT)
    expect(migrated.accent).toEqual({ opacity: 1 })
    // En senere fellesjustering endrer gruppene som fulgte, men ikke aksentens valg.
    const adjusted = withSharedSurfaceValue(migrated, 'opacity', 0.5)
    expect(themeGroupEffect(adjusted, 'accent').opacity).toBe(1)
    expect(themeGroupEffect(adjusted, 'titlePill').opacity).toBe(0.5)
    expect(themeGroupEffect(adjusted, 'card').opacity).toBe(0.5)
    // Det aksenten arvet fra tittelpillene, følger fellesverdien.
    expect(themeGroupEffect(adjusted, 'accent').blur).toBe(adjusted.shared.blur)
  })

  it('gir v26-dekk nøytrale tittelpiller og aksent, og vanlige slidetitler', () => {
    const deck = JSON.parse(JSON.stringify(createPresentation({ title: 'v26' })))
    deck.theme.cardEffects = { card: { opacity: 0.4, blur: 10, brightness: 1.2 }, cardTitle: { opacity: 1, blur: 0, brightness: 1 } }
    delete deck.theme.slideTitleStyle
    const migrated = migratePresentation({ ...deck, schemaVersion: 26 })
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect(migrated.value.theme.cardEffects).toEqual({
      shared: NEUTRAL_SURFACE_EFFECT,
      card: { opacity: 0.4, blur: 10, brightness: 1.2 },
      cardTitle: {},
      titlePill: {},
      accent: {},
    })
    expect(migrated.value.theme.slideTitleStyle).toBe('text')
    expect(validatePresentation(migrated.value).ok).toBe(true)
  })
})
