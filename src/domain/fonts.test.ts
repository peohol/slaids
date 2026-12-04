import { describe, expect, it } from 'vitest'
import { fontSlug, loadedWeights } from './fontCatalogue'
import {
  CURATED_FONT_OPTIONS,
  DEFAULT_ADVANCE_RATIO,
  FONT_OPTIONS,
  FONT_WEIGHTS,
  SYMBOL_FALLBACK_WEB_FONT,
  advanceRatioFor,
  findFontById,
  findFontByStack,
  fontLabelFor,
  fontStackFor,
  googleFontSampleHref,
  googleFontStack,
  googleFontsHref,
  isGuaranteedFont,
  localFontsFor,
  renderFontStack,
  webFontWeights,
  webFontsFor,
} from './fonts'

const LEGACY_QUICKSAND = "'Quicksand', 'Segoe UI', system-ui, sans-serif"
const SYMBOLS_2_QUICKSAND =
  "'Quicksand', 'Noto Sans Symbols 2', 'Segoe UI', system-ui, sans-serif"

describe('guaranteed web-font stacks', () => {
  it('uses the basic-Arrows symbol face and keeps both older stored stacks compatible', () => {
    const canonical = fontStackFor('quicksand')

    expect(SYMBOL_FALLBACK_WEB_FONT).toBe('Noto Sans Symbols')
    expect(canonical).toContain("'Noto Sans Symbols'")
    for (const legacy of [LEGACY_QUICKSAND, SYMBOLS_2_QUICKSAND]) {
      expect(findFontByStack(legacy)?.id).toBe('quicksand')
      expect(renderFontStack(legacy)).toBe(canonical)
      expect(webFontsFor([legacy])).toEqual(['Quicksand'])
    }
  })

  it('requests the authored family and the symbol fallback from one stylesheet', () => {
    const href = googleFontsHref('Quicksand')

    expect(href).toContain('family=Quicksand:wght@400;600;700')
    expect(href).toContain('family=Noto+Sans+Symbols')
    expect(href).not.toContain('family=Noto+Sans+Symbols+2')
  })

  it('does not turn a local/system stack into a network font', () => {
    const system = "system-ui, 'Segoe UI', Roboto, Arial, sans-serif"
    expect(renderFontStack(system)).toBe(system)
    expect(webFontsFor([system])).toEqual([])
  })
})

describe('the Google Fonts catalogue (§ 15.6 B)', () => {
  it('gives every font one id, and keeps the curated ids, stacks and advances', () => {
    const ids = FONT_OPTIONS.map((font) => font.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(FONT_OPTIONS.length).toBeGreaterThan(1500)
    // Ingen familie står to ganger, verken som kuratert og som Google-familie.
    const families = FONT_OPTIONS.flatMap((font) => (font.webFont ? [font.webFont] : []))
    expect(new Set(families).size).toBe(families.length)
    expect(findFontById('quicksand')).toMatchObject({
      stack: "'Quicksand', 'Noto Sans Symbols', 'Segoe UI', system-ui, sans-serif",
      advance: 0.52,
      curated: true,
    })
    expect(CURATED_FONT_OPTIONS.map((font) => font.id)).toContain('calibri')
  })

  it('names a new family by its slug and stores a self-describing stack', () => {
    const playfair = findFontById('playfair-display')
    expect(playfair).toMatchObject({ label: 'Playfair Display', webFont: 'Playfair Display', category: 'serif' })
    expect(playfair?.stack).toBe(googleFontStack('Playfair Display', 'serif'))
    expect(playfair?.stack).toBe("'Playfair Display', 'Noto Sans Symbols', Georgia, serif")
    expect(findFontByStack(playfair!.stack)?.id).toBe('playfair-display')
    // Den samme familien med andre reservefonter – fra en eldre katalog som
    // plasserte den i en annen kategori – er fortsatt den familien.
    const older = "'Playfair Display', 'Noto Sans Symbols', system-ui, sans-serif"
    expect(findFontByStack(older)?.id).toBe('playfair-display')
    expect(renderFontStack(older)).toBe(playfair?.stack)
    expect(webFontsFor([older])).toEqual(['Playfair Display'])
    expect(fontLabelFor(older)).toBe('Playfair Display')
    expect(fontSlug('M PLUS 1p')).toBe('m-plus-1p')
  })

  it('loads the nearest weights a family really has, so Google never refuses the request', () => {
    for (const font of FONT_OPTIONS.filter((option) => option.webFont)) {
      const weights = webFontWeights(font.webFont!)
      expect(weights.length, font.id).toBeGreaterThan(0)
      for (const weight of weights) expect(font.weights, font.id).toContain(weight)
    }
    expect(webFontWeights('Lobster')).toEqual([400])
    expect(googleFontsHref('Lobster')).toContain('family=Lobster&')
    expect(webFontWeights('Quicksand')).toEqual(FONT_WEIGHTS)
    // Likt avstand velger den tyngste: 400 → 500, 700 → 900.
    expect(loadedWeights([300, 500, 900])).toEqual([500, 900])
    expect(loadedWeights([100, 900])).toEqual([100, 900])
  })

  it('guarantees a font to agents only with a measured advance', () => {
    for (const font of FONT_OPTIONS) {
      expect(isGuaranteedFont(font), font.id).toBe(font.webFont !== undefined && font.advance !== undefined)
      if (font.advance !== undefined) expect(advanceRatioFor(font.stack)).toBe(font.advance)
      else expect(advanceRatioFor(font.stack)).toBe(DEFAULT_ADVANCE_RATIO)
    }
    // Familier som mangler tegn i prøveteksten (æ, ø, å), har ingen målt bredde.
    const unmeasured = FONT_OPTIONS.filter((font) => font.webFont && font.advance === undefined)
    expect(unmeasured.length).toBeGreaterThan(0)
    expect(unmeasured.map((font) => font.id)).toContain('noto-color-emoji')
    // Lokale fonter kan ikke sendes til en rendrer, og nevnes som lokale.
    expect(localFontsFor([fontStackFor('calibri'), fontStackFor('playfair-display')])).toEqual(['Calibri'])
  })

  it('asks for a sample of only the glyphs it shows, in the regular weight', () => {
    const href = googleFontSampleHref('Lobster', 'Blåbær')
    expect(href).toBe('https://fonts.googleapis.com/css2?family=Lobster&text=Bl%C3%A5b%C3%A6r')
    expect(googleFontSampleHref('Lato', 'a')).toBe('https://fonts.googleapis.com/css2?family=Lato&text=a')
    // En familie uten 400 får sin nærmeste vekt.
    expect(googleFontSampleHref('UnifrakturCook', 'a')).toContain('family=UnifrakturCook:wght@700&text=a')
    expect(webFontWeights('Buda')).toEqual([300])
  })
})
