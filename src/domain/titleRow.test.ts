/**
 * Kantforankrede tittelpiller og logoen på tittelens rad (§ 15.6 E).
 *
 * Reglene: en kantpille gir teksten samme innrykk som ren tekst og polstring
 * bare innvendig; en logo i et øvre hjørne kan dele rad med tittelen, med ett
 * gap mellom dem, og raden er aldri høyere enn det høyeste i den; en
 * kantpille på logoens side, og en slide uten tittel, gir logoen egen stripe.
 */

import { describe, expect, it } from 'vitest'
import {
  LOGO_MIN_HEIGHT,
  LOGO_SLIDE_POSITIONS,
  PROGRESS_BAR_HEIGHT,
  SLIDE_HEIGHT,
  SLIDE_TITLE_STYLES,
  SLIDE_WIDTH,
  type SlideTitleStyle,
} from './constants'
import {
  computeMainRect,
  computeSlideGeometry,
  computeTitleLineRect,
  computeTitleRect,
  edgeTitleSide,
  minimumSizeFor,
  titleLineRectIn,
  titlePlacementOf,
} from './geometry'
import { updateThemeLogo } from './commands'
import { HUMAN_EDIT } from './commands/manualLayout'
import { estimateFitChecker, estimateTitleFit, estimateTitleFitChecker } from './fit'
import { deckLogoLayout, geometryForDeck, logoLimits, slideLogoRect } from './logo'
import { geometryForTheme, themeMetrics } from './metrics'
import { createPresentation, defaultTheme } from './presentation'
import { migratePresentation } from './migrations'
import { titleDoc } from './richdoc'
import { CURRENT_SCHEMA_VERSION } from './schema'
import { parseThemeTemplateContent, themeTemplateContent } from './themeTemplate'
import { contentAt } from './testDecks'
import type { ContentSlide, Presentation, Rect, TextAlign, ThemeLogo, TitleDoc } from './types'

const EPSILON = 1e-6
const ALIGNS: readonly TextAlign[] = ['left', 'center', 'right']

function aligned(text: string, align: TextAlign): TitleDoc {
  const doc = titleDoc(text)
  return { ...doc, content: doc.content?.map((block) => ({ ...block, attrs: { ...block.attrs, textAlign: align } })) }
}

function logo(slides: Partial<ThemeLogo['slides']> = {}, aspect = 2): ThemeLogo {
  return {
    assetId: 'a_logo',
    aspect,
    sections: { visibility: 'none', placement: 'above', height: 120 },
    slides: { visible: true, position: 'top-right', height: 72, titleRow: true, ...slides },
  }
}

/** Et dekk med én slide med tittel justert hver vei, og én uten tittel. */
function deck(style: SlideTitleStyle, value: ThemeLogo | undefined): Presentation {
  const base = createPresentation({ title: 'Rad', theme: { ...defaultTheme(), slideTitleStyle: style } })
  const template = contentAt(base, 1)
  const slides: ContentSlide[] = [
    ...ALIGNS.map((align) => ({ ...template, id: `s_${align}`, title: aligned('Tittel', align) })),
    { ...template, id: 's_none', title: null },
  ]
  return {
    ...base,
    slides: [base.slides[0], ...slides],
    theme: { ...base.theme, ...(value ? { logo: value } : {}) },
  }
}

function slide(presentation: Presentation, id: string): ContentSlide {
  return presentation.slides.find((entry) => entry.id === id) as ContentSlide
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width - EPSILON &&
    b.x < a.x + a.width - EPSILON &&
    a.y < b.y + b.height - EPSILON &&
    b.y < a.y + a.height - EPSILON
  )
}

describe('kantforankret tittelpille', () => {
  const theme = { ...defaultTheme(), slideTitleStyle: 'edge-pill' as const }
  const options = geometryForTheme(theme)
  const pill = themeMetrics(theme).titlePill!

  it('er en pille i geometrien, like høy som den vanlige', () => {
    expect(pill.edge).toBe(true)
    expect(geometryForTheme({ ...theme, slideTitleStyle: 'pill' }).titleHeight).toBe(options.titleHeight)
  })

  it('står ved kanten bare når tittelen er venstre- eller høyrejustert', () => {
    expect(edgeTitleSide(pill, 'left')).toBe('left')
    expect(edgeTitleSide(pill, 'right')).toBe('right')
    expect(edgeTitleSide(pill, 'center')).toBeNull()
    expect(edgeTitleSide(themeMetrics({ slideTitleStyle: 'pill' }).titlePill, 'left')).toBeNull()
  })

  it('gir teksten samme innrykk som ren tekst på kantsiden, og polstring bare innvendig', () => {
    const zone = computeTitleRect('left', options)!
    const plain = computeTitleLineRect('left', geometryForTheme({ ...theme, slideTitleStyle: 'text' }))!
    const left = computeTitleLineRect('left', options)!
    expect(left.x).toBe(plain.x)
    expect(left.width).toBeCloseTo(zone.width - pill.paddingX)
    const right = computeTitleLineRect('right', options)!
    expect(right.x).toBeCloseTo(zone.x + pill.paddingX)
    expect(right.x + right.width).toBeCloseTo(zone.x + zone.width)
  })

  it('er en vanlig pille når tittelen er midtstilt', () => {
    const zone = computeTitleRect('center', options)!
    const free = titleLineRectIn(zone, { ...pill, edge: false }, 'center')
    expect(computeTitleLineRect('center', options)).toEqual(free)
  })

  it('flytter ikke tittelsonen eller hovedsonen i forhold til en vanlig pille', () => {
    const free = geometryForTheme({ ...theme, slideTitleStyle: 'pill' })
    for (const align of ALIGNS) {
      expect(computeTitleRect(align, options)).toEqual(computeTitleRect(align, free))
      expect(computeMainRect(align, options)).toEqual(computeMainRect(align, free))
    }
  })
})

describe('logoen på tittelens rad', () => {
  for (const style of SLIDE_TITLE_STYLES) {
    for (const position of ['top-left', 'top-right'] as const) {
      const side = position === 'top-left' ? 'left' : 'right'
      it(`${style}, ${position}: deler rad der det går, ellers egen stripe`, () => {
        const presentation = deck(style, logo({ position }))
        const options = geometryForDeck(presentation)
        const { gap, inset, titleHeight } = geometryForTheme(presentation.theme)
        const layout = deckLogoLayout(presentation)!
        const height = layout.slides!.height
        const width = Math.ceil(layout.slides!.width)
        for (const align of ALIGNS) {
          const current = slide(presentation, `s_${align}`)
          const geometry = computeSlideGeometry(current, options)
          const logoRect = slideLogoRect(layout, titlePlacementOf(current), options)!
          const title = geometry.titleRect!
          const conflict = style === 'edge-pill' && align === side
          expect(geometry.titleRow === null).toBe(conflict)
          if (conflict) {
            // Egen stripe: tittelen står under logoen, over hele bredden.
            expect(title.y).toBe(inset + height + gap)
            expect(title.width).toBe(SLIDE_WIDTH - inset * 2)
            continue
          }
          const row = Math.max(titleHeight, height)
          // Raden er det høyeste av de to, og begge står midt i den.
          expect(geometry.mainRect.y).toBe(inset + row + gap)
          expect(title.y + title.height / 2).toBeCloseTo(logoRect.y + logoRect.height / 2)
          // Ett gap mellom logoen og tittelsonen, og tittelen har resten av bredden.
          expect(title.width).toBe(SLIDE_WIDTH - inset * 2 - width - gap)
          const between = side === 'left' ? title.x - (logoRect.x + width) : logoRect.x - (title.x + title.width)
          expect(between).toBeCloseTo(gap)
          expect(overlaps(logoRect, title)).toBe(false)
          expect(overlaps(logoRect, geometry.mainRect)).toBe(false)
        }
        // Uten tittel: dagens stripe øverst.
        const untitled = computeSlideGeometry(slide(presentation, 's_none'), options)
        expect(untitled.titleRow).toBeNull()
        expect(untitled.mainRect.y).toBe(inset + height + gap)
      })
    }
  }

  it('sentrerer en midtstilt tittel i plassen som er igjen, ikke på hele sliden', () => {
    const presentation = deck('pill', logo({ position: 'top-left' }))
    const title = computeSlideGeometry(slide(presentation, 's_center'), geometryForDeck(presentation)).titleRect!
    const { inset } = geometryForTheme(presentation.theme)
    expect(title.x).toBeGreaterThan(inset)
    expect(title.x + title.width).toBe(SLIDE_WIDTH - inset)
  })

  it('gjør raden bare så høy som tittelen når logoen er lavere', () => {
    const presentation = deck('text', logo({ height: LOGO_MIN_HEIGHT }))
    const geometry = computeSlideGeometry(slide(presentation, 's_left'), geometryForDeck(presentation))
    const plain = computeSlideGeometry(slide(deck('text', undefined), 's_left'), geometryForTheme())
    expect(geometry.mainRect).toEqual(plain.mainRect)
  })

  it('gjelder bare øvre hjørner; de andre plassene beholder stripen sin', () => {
    for (const position of LOGO_SLIDE_POSITIONS) {
      if (position === 'top-left' || position === 'top-right') continue
      const presentation = deck('text', logo({ position }))
      const options = geometryForDeck(presentation)
      expect(options.logo?.titleRow).toBeUndefined()
      const withStrip = { ...presentation, theme: { ...presentation.theme, logo: logo({ position, titleRow: false }) } }
      expect(computeSlideGeometry(slide(presentation, 's_left'), options)).toEqual(
        computeSlideGeometry(slide(withStrip, 's_left'), geometryForDeck(withStrip)),
      )
    }
  })

  it('er uendret for dekk som har logoen i egen stripe', () => {
    const presentation = deck('edge-pill', logo({ position: 'top-left', titleRow: false }))
    const options = geometryForDeck(presentation)
    for (const align of ALIGNS) {
      expect(computeSlideGeometry(slide(presentation, `s_${align}`), options).titleRow).toBeNull()
    }
  })

  for (const aspect of [0.1, 0.5, 2, 8, 30]) {
    it(`forhold ${aspect}: tar høyst halve raden, og holder hovedsonens minstemål`, () => {
      const presentation = deck('text', logo({ height: SLIDE_HEIGHT }, aspect))
      const options = geometryForDeck(presentation)
      const layout = deckLogoLayout(presentation)!
      const { gap, inset } = geometryForTheme(presentation.theme)
      const rowWidth = SLIDE_WIDTH - inset * 2
      expect(layout.slides!.width).toBeLessThanOrEqual((rowWidth - gap) / 2 + EPSILON)
      for (const entry of presentation.slides) {
        if (entry.kind !== 'content') continue
        const geometry = computeSlideGeometry(entry, options)
        const rect = slideLogoRect(layout, titlePlacementOf(entry), options)!
        expect(rect.y).toBeGreaterThanOrEqual(inset - EPSILON)
        expect(rect.y + rect.height).toBeLessThanOrEqual(SLIDE_HEIGHT - inset - PROGRESS_BAR_HEIGHT + EPSILON)
        if (geometry.titleRect) expect(overlaps(rect, geometry.titleRect)).toBe(false)
        expect(overlaps(rect, geometry.mainRect)).toBe(false)
        const minimum = minimumSizeFor(entry.root, options)
        expect(geometry.mainRect.height).toBeGreaterThanOrEqual(minimum.height - EPSILON)
      }
      expect(logoLimits(presentation)!.slides).toBeGreaterThanOrEqual(LOGO_MIN_HEIGHT)
    })
  }
})

describe('fit på tittelens rad', () => {
  const checkers = { fits: estimateFitChecker, fitsTitle: estimateTitleFitChecker }

  it('måler titlene på nytt når logoen flyttes inn på raden: agenten avvises, en person slipper gjennom', () => {
    // Den lengste venstrejusterte tittelen som får plass over hele bredden, funnet og ikke antatt.
    const base = deck('text', logo({ titleRow: false }))
    const line = computeTitleLineRect('left', geometryForDeck(base))!
    let length = 1
    while (estimateTitleFit(aligned('A'.repeat(length + 1), 'left'), line, { theme: base.theme }).fits) length += 1
    const full: Presentation = {
      ...base,
      slides: base.slides.map((entry) =>
        entry.id === 's_left' && entry.kind === 'content' ? { ...entry, title: aligned('A'.repeat(length), 'left') } : entry,
      ) as unknown as Presentation['slides'],
    }
    const refused = updateThemeLogo(full, { slides: { titleRow: true } }, checkers)
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.error.code).toBe('CONTENT_DOES_NOT_FIT')
    expect(updateThemeLogo(full, { slides: { titleRow: true } }, HUMAN_EDIT).ok).toBe(true)
  })

  it('godtar valget når titlene får plass ved siden av logoen', () => {
    const result = updateThemeLogo(deck('edge-pill', logo({ titleRow: false })), { slides: { titleRow: true } }, checkers)
    expect(result.ok).toBe(true)
  })
})

describe('migrering til v29', () => {
  /** Et dekk slik v28 lagret det: logoen uten valget om tittelens rad. */
  function v28Deck(style: SlideTitleStyle = 'pill'): Record<string, unknown> {
    const current = deck(style, logo({ position: 'top-left' }))
    const stored = JSON.parse(JSON.stringify(current))
    delete stored.theme.logo.slides.titleRow
    return { ...stored, schemaVersion: 28 }
  }

  it('gir gamle logoer egen stripe og lar tittelens utseende stå', () => {
    const result = migratePresentation(v28Deck())
    if (!result.ok) throw new Error(result.error.message)
    expect(result.value.schemaVersion).toBe(CURRENT_SCHEMA_VERSION)
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(29)
    expect(result.value.theme.logo?.slides.titleRow).toBe(false)
    expect(result.value.theme.slideTitleStyle).toBe('pill')
    // Og geometrien er nøyaktig den gamle stripen.
    const options = geometryForDeck(result.value)
    expect(options.logo?.titleRow).toBeUndefined()
  })

  it('beholder kantpillen og valget om rad gjennom lagring og lesing', () => {
    const current = deck('edge-pill', logo({ position: 'top-left' }))
    const result = migratePresentation(JSON.parse(JSON.stringify(current)))
    if (!result.ok) throw new Error(result.error.message)
    expect(result.value.theme.slideTitleStyle).toBe('edge-pill')
    expect(result.value.theme.logo?.slides.titleRow).toBe(true)
  })

  it('leser en temamal lagret før valget fantes, med logoen i egen stripe', () => {
    const file = { id: 'a_logo', name: 'logo.png', mimeType: 'image/png', byteSize: 1, width: 200, height: 100, isVector: false }
    const current = { ...deck('edge-pill', logo({ position: 'top-left' })), assets: [file] }
    const { content } = themeTemplateContent(current)
    const stored = JSON.parse(JSON.stringify(content))
    expect(stored.logo.settings.slides.titleRow).toBe(true)
    delete stored.logo.settings.slides.titleRow
    const parsed = parseThemeTemplateContent(stored)
    expect(parsed?.theme.slideTitleStyle).toBe('edge-pill')
    expect(parsed?.logo?.settings.slides.titleRow).toBe(false)
  })
})
