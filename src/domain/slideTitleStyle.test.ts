/**
 * Slidetittelens utseende – ren tekst eller tittelpille – slik domenet ser det:
 * tittelsonens geometri, plassen teksten måles mot, lagring, migrering,
 * temamaler og kommandoen som endrer det.
 */

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SLIDE_TITLE_STYLE,
  SECTION_PILL_PADDING_X_EM,
  SLIDE_TITLE_STYLES,
  TITLE_LINE_HEIGHT,
  titlePillHeightFor,
  titleZoneHeightFor,
  type SlideTitleStyle,
} from './constants'
import { estimateTitleFit, estimateFitChecker, estimateTitleFitChecker, sameFitRelevantTheme } from './fit'
import {
  TITLE_NODE_ID,
  computeMainRect,
  computeSlideGeometry,
  computeTitleLineRect,
  computeTitleRect,
} from './geometry'
import { FONT_SCALE_PRESETS, SPACING_PRESETS, geometryForTheme, themeMetrics } from './metrics'
import { migratePresentation } from './migrations'
import { createPresentation, defaultTheme } from './presentation'
import { titleDoc } from './richdoc'
import { setTheme } from './commands'
import { overflowKey, slideOverflow } from './commands/fitGuard'
import { HUMAN_EDIT } from './commands/manualLayout'
import { fillWarnings } from './fillWarnings'
import { normalizeGradient } from './gradient'
import { parseThemeTemplateContent, themeTemplateContent } from './themeTemplate'
import { contentAt } from './testDecks'
import type { PresentationTheme, Rect } from './types'

/** Hvert tema temaeditoren tilbyr, i hvert av de to utseendene. */
function everyTheme(style: SlideTitleStyle): PresentationTheme[] {
  return SPACING_PRESETS.flatMap((spacing) =>
    FONT_SCALE_PRESETS.map((font) => ({
      ...defaultTheme(),
      spacing: spacing.value,
      fontScale: font.value,
      slideTitleStyle: style,
    })),
  )
}

function inside(inner: Rect, outer: Rect): boolean {
  const e = 1e-9
  return (
    inner.x >= outer.x - e &&
    inner.y >= outer.y - e &&
    inner.x + inner.width <= outer.x + outer.width + e &&
    inner.y + inner.height <= outer.y + outer.height + e
  )
}

describe('valget', () => {
  it('er ren tekst, tittelpille eller kantforankret tittelpille, og ren tekst er standard', () => {
    expect(SLIDE_TITLE_STYLES).toEqual(['text', 'pill', 'edge-pill'])
    expect(DEFAULT_SLIDE_TITLE_STYLE).toBe('text')
    expect(defaultTheme().slideTitleStyle).toBe('text')
    expect(themeMetrics({}).slideTitleStyle).toBe('text')
  })

  it('er relevant for fit, fordi det flytter tittelsonen og bredden teksten får', () => {
    const text = defaultTheme()
    expect(sameFitRelevantTheme(text, { ...text, slideTitleStyle: 'pill' })).toBe(false)
    expect(sameFitRelevantTheme(text, { ...text })).toBe(true)
  })
})

describe('tittelsonen', () => {
  it('er nøyaktig som før for ren tekst: én linjeboks, og teksten har hele sonen', () => {
    for (const theme of everyTheme('text')) {
      const metrics = themeMetrics(theme)
      expect(metrics.titleZoneHeight).toBe(titleZoneHeightFor(metrics.titleFontSize))
      expect(metrics.titlePill).toBeNull()
      const options = geometryForTheme(theme)
      expect(computeTitleLineRect('center', options)).toEqual(computeTitleRect('center', options))
    }
  })

  it('rommer hele pillen for en tittelpille, rundet opp til hele piksler', () => {
    for (const theme of everyTheme('pill')) {
      const metrics = themeMetrics(theme)
      const pill = titlePillHeightFor(metrics.titleFontSize)
      expect(metrics.titleZoneHeight).toBeGreaterThanOrEqual(pill)
      expect(metrics.titleZoneHeight - pill).toBeLessThan(1)
      expect(Number.isInteger(metrics.titleZoneHeight)).toBe(true)
      // Høyere enn én linjeboks: pillen har polstring over og under.
      expect(metrics.titleZoneHeight).toBeGreaterThan(titleZoneHeightFor(metrics.titleFontSize))
    }
  })

  it('gir teksten linjen innenfor pillens polstring, midt i sonen', () => {
    for (const theme of everyTheme('pill')) {
      const metrics = themeMetrics(theme)
      const options = geometryForTheme(theme)
      const zone = computeTitleRect('center', options)!
      const line = computeTitleLineRect('center', options)!
      const paddingX = metrics.titleFontSize * SECTION_PILL_PADDING_X_EM
      expect(line.width).toBeCloseTo(zone.width - paddingX * 2, 9)
      expect(line.x - zone.x).toBeCloseTo(paddingX, 9)
      expect(line.height).toBeCloseTo(metrics.titleFontSize * TITLE_LINE_HEIGHT, 9)
      expect(line.y - zone.y).toBeCloseTo(zone.y + zone.height - (line.y + line.height), 9)
      expect(inside(line, zone)).toBe(true)
    }
  })

  it('er den samme linjen hele geometrien gir, og hovedsonen begynner ett gap under pillen', () => {
    const deck = createPresentation({ title: 'Pille' })
    const slide = contentAt(deck, 1)
    for (const theme of everyTheme('pill')) {
      const options = geometryForTheme(theme)
      const geometry = computeSlideGeometry(slide, options)
      expect(geometry.titleLineRect).toEqual(computeTitleLineRect('center', options))
      expect(geometry.mainRect.y).toBe(geometry.titleRect!.y + geometry.titleRect!.height + options.gap)
      expect(geometry.mainRect).toEqual(computeMainRect('center', options))
    }
  })

  it('følger en logo øverst ned, som tittelsonen gjør', () => {
    const theme = { ...defaultTheme(), slideTitleStyle: 'pill' as const }
    const options = { ...geometryForTheme(theme), logo: { edge: 'top' as const, size: 80 } }
    const zone = computeTitleRect('center', options)!
    expect(inside(computeTitleLineRect('center', options)!, zone)).toBe(true)
    expect(zone.y).toBe(options.inset + 80 + options.gap)
  })
})

describe('målingen', () => {
  it('gir en tittel i en pille nøyaktig polstringen mindre bredde', () => {
    const deck = createPresentation({ title: 'Måling' })
    for (const length of [10, 60, 120]) {
      const slide = { ...contentAt(deck, 1), title: titleDoc('A'.repeat(length)) }
      for (const theme of everyTheme('text')) {
        const pill = { ...theme, slideTitleStyle: 'pill' as const }
        const options = { fitsTitle: estimateTitleFitChecker }
        const measure = (t: PresentationTheme) =>
          estimateTitleFit(slide.title, computeTitleLineRect('center', geometryForTheme(t))!, { theme: t })
        // Ingen avrunding på veien: der begge renner over, er forskjellen polstringen.
        const text = measure(theme)
        const inPill = measure(pill)
        if (text.overflow > 0) {
          expect(inPill.overflow - text.overflow).toBeCloseTo(themeMetrics(pill).titlePill!.paddingX * 2, 1)
        }
        expect(inPill.overflow).toBeGreaterThanOrEqual(text.overflow)
        // Fit-vakten måler den samme linjen.
        const guarded = slideOverflow(slide, { theme: pill, numbering: new Map() }, options).get(
          overflowKey(TITLE_NODE_ID),
        )
        expect(guarded).toBe(inPill.overflow)
      }
    }
  })
})

describe('å bytte utseende', () => {
  const checkers = { fits: estimateFitChecker, fitsTitle: estimateTitleFitChecker }

  /** Den lengste tittelen ren tekst får plass til, funnet og ikke antatt. */
  function longestTitle() {
    const deck = createPresentation({ title: 'Lang' })
    const slide = contentAt(deck, 1)
    const line = computeTitleLineRect('center', geometryForTheme(deck.theme))!
    let length = 1
    while (estimateTitleFit(titleDoc('A'.repeat(length + 1)), line, { theme: deck.theme }).fits) length += 1
    return {
      ...deck,
      slides: deck.slides.map((entry) =>
        entry.id === slide.id ? { ...slide, title: titleDoc('A'.repeat(length)) } : entry,
      ) as unknown as typeof deck.slides,
    }
  }

  it('avvises for en agent når tittelen ikke lenger får plass, men går gjennom for en person', () => {
    const deck = longestTitle()
    const refused = setTheme(deck, { slideTitleStyle: 'pill' }, checkers)
    expect(refused.ok).toBe(false)
    if (!refused.ok) {
      expect(refused.error.code).toBe('CONTENT_DOES_NOT_FIT')
      expect(refused.error.details).toMatchObject({ nodeId: TITLE_NODE_ID })
      expect(refused.error.message).toMatch(/slidetittelen/)
    }

    const chosen = setTheme(deck, { slideTitleStyle: 'pill' }, HUMAN_EDIT)
    expect(chosen.ok).toBe(true)
    if (chosen.ok) expect(chosen.value.theme.slideTitleStyle).toBe('pill')
  })

  it('tilbake til ren tekst gir aldri mindre plass, så det avvises aldri', () => {
    const deck = longestTitle()
    const pill = setTheme(deck, { slideTitleStyle: 'pill' }, HUMAN_EDIT)
    if (!pill.ok) throw new Error(pill.error.message)
    const back = setTheme(pill.value, { slideTitleStyle: 'text' }, checkers)
    expect(back.ok).toBe(true)
  })

  it('avviser et utseende temaet ikke kjenner', () => {
    const deck = createPresentation({ title: 'X' })
    const result = setTheme(deck, { slideTitleStyle: 'boks' as SlideTitleStyle })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('INVALID_ARGUMENT')
  })
})

describe('lagring', () => {
  it('gir et dekk lagret før valget fantes ren tekst, slik det så ut', () => {
    const deck = createPresentation({ title: 'Gammel' })
    const { slideTitleStyle: _style, ...theme } = deck.theme
    for (const schemaVersion of [17, 24, 25]) {
      const migrated = migratePresentation({ ...deck, schemaVersion, theme })
      if (!migrated.ok) throw new Error(migrated.error.message)
      expect(migrated.value.theme.slideTitleStyle).toBe('text')
    }
  })

  it('reparerer en verdi temaet ikke kjenner i stedet for å avvise hele dekket', () => {
    const deck = createPresentation({ title: 'Rart' })
    const migrated = migratePresentation({ ...deck, theme: { ...deck.theme, slideTitleStyle: 'boks' } })
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value.theme.slideTitleStyle).toBe('text')
  })

  it('beholder en valgt tittelpille', () => {
    const deck = createPresentation({ title: 'Ny', theme: { ...defaultTheme(), slideTitleStyle: 'pill' } })
    const migrated = migratePresentation(JSON.parse(JSON.stringify(deck)))
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value.theme.slideTitleStyle).toBe('pill')
  })

  it('tas med i en temamal og tilbake, og en mal fra før valget gir ren tekst', () => {
    const deck = createPresentation({ title: 'Mal', theme: { ...defaultTheme(), slideTitleStyle: 'pill' } })
    const { content } = themeTemplateContent(deck)
    expect(content.theme.slideTitleStyle).toBe('pill')
    expect(parseThemeTemplateContent(JSON.parse(JSON.stringify(content)))?.theme.slideTitleStyle).toBe('pill')

    const { slideTitleStyle: _style, ...older } = content.theme
    expect(parseThemeTemplateContent({ ...content, theme: older })?.theme.slideTitleStyle).toBe('text')
  })
})

describe('kontrast', () => {
  const unreadable = normalizeGradient({ type: 'linear', stops: [{ color: '#000000' }, { color: '#ffffff' }] })
  if (!unreadable.ok) throw new Error(unreadable.message)

  it('sier fra om aksenten på en slide med tittelpille (begge slag), ikke med ren tekst', () => {
    for (const style of SLIDE_TITLE_STYLES) {
      const deck = createPresentation({ title: 'Kontrast', theme: { ...defaultTheme(), slideTitleStyle: style } })
      deck.slides[0].accentColor = unreadable.value
      const slide = contentAt(deck, 1)
      expect(fillWarnings(deck, slide.id).includes('accent')).toBe(style !== 'text')
    }
  })
})
