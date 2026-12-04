import { describe, expect, it } from 'vitest'
import { FONT_OPTIONS, isGuaranteedFont } from './fonts'
import { FONT_CATEGORIES, FONT_SUBSETS, normalizeFontSearch, searchFonts } from './fontSearch'

describe('søk i fontkatalogen', () => {
  it('har katalogens egne kategorier og tegnsett, de vanligste først', () => {
    expect(FONT_CATEGORIES.slice(0, 5)).toEqual(['sans-serif', 'serif', 'display', 'handwriting', 'monospace'])
    expect(FONT_SUBSETS[0]).toBe('latin')
    expect(FONT_SUBSETS).toContain('cyrillic')
  })

  it('finner navn som begynner med teksten før navn som bare inneholder den', () => {
    const found = searchFonts({ text: 'lato' })
    expect(found[0].label).toBe('Lato')
    expect(found.every((font) => normalizeFontSearch(font.label).includes('lato'))).toBe(true)
    // Store bokstaver, bindestreker og aksenter spiller ingen rolle.
    expect(searchFonts({ text: 'PLAYFAIR-display' })[0].id).toBe('playfair-display')
  })

  it('filtrerer på kategori, tegnsett og garanti, hver for seg og sammen', () => {
    const serifs = searchFonts({ category: 'serif', subset: 'cyrillic', guaranteedOnly: true })
    expect(serifs.length).toBeGreaterThan(10)
    for (const font of serifs) {
      expect(font.category).toBe('serif')
      expect(font.subsets).toContain('cyrillic')
      expect(isGuaranteedFont(font)).toBe(true)
    }
    expect(searchFonts({}).length).toBe(FONT_OPTIONS.length)
  })

  it('sorterer etter popularitet med lokale fonter sist, eller alfabetisk', () => {
    const popular = searchFonts({ sort: 'popularity' })
    const ranks = popular.map((font) => font.popularity ?? Infinity)
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
    expect(popular.at(-1)?.webFont).toBeUndefined()
    const names = searchFonts({ sort: 'alphabetical', category: 'monospace' }).map((font) => font.label)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'nb')))
  })

  it('søker bare i fontene den får, i deres rekkefølge når sorteringen er lik', () => {
    const own = FONT_OPTIONS.filter((font) => ['inter', 'lato', 'roboto'].includes(font.id))
    expect(searchFonts({ text: 'o' }, own).map((font) => font.id).sort()).toEqual(['lato', 'roboto'])
  })
})
