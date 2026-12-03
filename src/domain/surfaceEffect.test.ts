import { describe, expect, it } from 'vitest'
import {
  drawnSurfaceEffect,
  effectiveSurfaceEffects,
  inheritedSurfaceProperties,
  NEUTRAL_CARD_SURFACE_EFFECTS,
  NEUTRAL_SURFACE_EFFECT,
  patchSurfaceOverride,
  SURFACE_BLUR_RANGE,
  SURFACE_OPACITY_RANGE,
  surfaceEffectRefusal,
  surfaceLayers,
  surfaceOverridesOf,
  withSurfaceOverrides,
  type CardSurfaceEffects,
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
        expect(surfaceEffectRefusal({ opacity, blur }), `${opacity}/${blur}`).toBeNull()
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
      { opacity: '1', blur: 0 },
    ]
    for (const value of bad) expect(surfaceEffectRefusal(value), JSON.stringify(value)).not.toBeNull()
  })
})

describe('surfaceLayers', () => {
  it('tegner en heldekkende flate som før, uansett uskarphet', () => {
    expect(surfaceLayers(NEUTRAL_SURFACE_EFFECT)).toBeNull()
    expect(surfaceLayers({ opacity: 1, blur: SURFACE_BLUR_RANGE.max })).toBeNull()
  })

  it('gir en gjennomsiktig flate et fyllag med dens dekkevne, og filter bare når det er uskarphet', () => {
    expect(surfaceLayers({ opacity: 0.4, blur: 0 })).toEqual({ fillOpacity: 0.4, blur: 0 })
    expect(surfaceLayers({ opacity: 0.4, blur: 12 })).toEqual({ fillOpacity: 0.4, blur: 12 })
  })

  it('beholder uskarpheten når fyllet er usynlig', () => {
    expect(surfaceLayers({ opacity: 0, blur: 20 })).toEqual({ fillOpacity: 0, blur: 20 })
  })
})

describe('temaets effekter og kortets egne valg (etappe 2)', () => {
  const titled = () => createTitledCard('Tittel')
  const theme: CardSurfaceEffects = { card: { opacity: 0.5, blur: 12 }, cardTitle: { opacity: 0.8, blur: 4 } }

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
    expect(effectiveSurfaceEffects(theme, own)).toEqual({ card: { opacity: 0.5, blur: 0 }, cardTitle: { opacity: 0, blur: 4 } })
    expect(effectiveSurfaceEffects(theme, titled())).toEqual(theme)
    expect(inheritedSurfaceProperties(own, 'card')).toEqual({ opacity: true, blur: false })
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
    expect(migrated.value.theme.cardEffects).toEqual(NEUTRAL_CARD_SURFACE_EFFECTS)
    // Et dekk lagret av en nyere Slaids avvises på versjonen, ikke stille.
    expect(migratePresentation({ ...deck, schemaVersion: CURRENT_SCHEMA_VERSION + 1 }).ok).toBe(false)
  })

  it('lar setTheme bare ta gyldige effekter', () => {
    const deck = createPresentation({ title: 'Tema' })
    const themed = setTheme(deck, { cardEffects: theme })
    if (!themed.ok) throw new Error(themed.error.message)
    expect(themed.value.theme.cardEffects).toEqual(theme)
    expect(setTheme(deck, { cardEffects: { ...theme, card: { opacity: 1, blur: 99 } } }).ok).toBe(false)
  })

  it('tegner ikke uskarphet over en ensfarget, heldekkende bakgrunn', () => {
    const effect = { opacity: 0.5, blur: 12 }
    expect(drawnSurfaceEffect(effect, '#123456')).toEqual({ opacity: 0.5, blur: 0 })
    expect(drawnSurfaceEffect(effect, '#123456ff')).toEqual({ opacity: 0.5, blur: 0 })
    // Gjennom en gjennomsiktig farge kan noe synes, og en gradient varierer.
    expect(drawnSurfaceEffect(effect, '#12345600')).toBe(effect)
    const gradient = normalizeGradient({ type: 'linear', stops: [{ color: '#000000' }, { color: '#ffffff' }] })
    if (!gradient.ok) throw new Error(gradient.message)
    expect(drawnSurfaceEffect(effect, gradient.value)).toBe(effect)
  })
})
