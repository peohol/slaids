/**
 * Temaets to utseendevalg – skygger av eller på, og hvordan et kort med tittel
 * tegner tittelen – slik domenet ser dem: lagret, migrert, målt og voktet.
 */

import { boxShadowCss, DEFAULT_BOX_SHADOW } from './boxShadow'
import { describe, expect, it } from 'vitest'
import {
  CARD_RADIUS,
  DEFAULT_TITLED_CARD_STYLE,
  TITLED_CARD_STYLES,
  type TitledCardStyle,
} from './constants'
import { minimumSizeForKind } from './contentSize'
import { CARD_TITLE_PART, estimateFit, estimateFitChecker, estimateTitleFitChecker, subfieldPart } from './fit'
import { advanceRatioFor, themeFont } from './fonts'
import { FONT_SCALE_RANGE, SPACING_RANGE, cardShadow, geometryForTheme, themeMetrics } from './metrics'
import { migratePresentation } from './migrations'
import { createPresentation, defaultTheme } from './presentation'
import { paragraphDoc, titleAlign, titleDoc } from './richdoc'
import { setTheme, setZoneContent } from './commands'
import { computeSlideGeometry } from './geometry'
import { HUMAN_EDIT } from './commands/manualLayout'
import { contentAt } from './testDecks'
import type { Presentation, Rect, TitledCardContent } from './types'

const RECT: Rect = { x: 0, y: 0, width: 600, height: 400 }

function card(title: string, body: string): TitledCardContent {
  return {
    id: 'kort',
    kind: 'titled-card',
    headerColor: null,
    title: titleDoc(title),
    body: { axis: 'y', weights: [1], subfields: [{ id: 'felt', doc: paragraphDoc(body) }] },
  }
}

function overflowUnder(style: TitledCardStyle, content: TitledCardContent, part: string): number {
  return estimateFit(content, RECT, { theme: { ...defaultTheme(), titledCardStyle: style } }).parts[part]
}

describe('tokenene et kortutseende flytter', () => {
  it('gir innholdet ett gap mindre høyde bare når tittelen svever', () => {
    for (const style of TITLED_CARD_STYLES) {
      const tokens = themeMetrics({ titledCardStyle: style })
      const gap = style === 'floating' ? tokens.gap : 0
      expect(tokens.cardBodyOffset, style).toBe(tokens.cardHeaderHeight + gap)
    }
  })

  it('tar én hjørneradius på hver side av tittelens bredde bare for en fane, ved alle innstillinger', () => {
    for (const style of TITLED_CARD_STYLES) {
      for (const spacing of [SPACING_RANGE.min, 2, SPACING_RANGE.max]) {
        for (const fontScale of [FONT_SCALE_RANGE.min, FONT_SCALE_RANGE.max]) {
          // Fanen står aldri inn over innholdets avrundede øvre hjørner, uansett
          // hvor luftig eller stor skriften er: margen er hjørneradiusen.
          expect(themeMetrics({ titledCardStyle: style, spacing, fontScale }).cardTitleInset, style).toBe(
            style === 'tab' ? 2 * CARD_RADIUS : 0,
          )
        }
      }
    }
  })

  it('leser et tema uten valget som det alle dekk så ut som før', () => {
    expect(themeMetrics({}).titledCardStyle).toBe(DEFAULT_TITLED_CARD_STYLE)
    expect(DEFAULT_TITLED_CARD_STYLE).toBe('joined')
  })

  it('endrer ikke hvor lite et kort kan være, så et bytte aldri gjør en sone ulovlig liten', () => {
    for (const kind of ['titled-card', 'titled-image-card'] as const) {
      const sizes = TITLED_CARD_STYLES.map((style) =>
        minimumSizeForKind(kind, themeMetrics({ titledCardStyle: style })),
      )
      for (const size of sizes) expect(size, kind).toEqual(sizes[0])
    }
  })
})

describe('skygger', () => {
  it('er standardskyggen når de er på, og ingen når de er av', () => {
    expect(cardShadow(defaultTheme())).toBe(boxShadowCss(DEFAULT_BOX_SHADOW))
    expect(cardShadow({ ...defaultTheme(), boxShadows: false })).toBe('none')
    // Et tema fra før valget fantes, hadde skygger.
    expect(cardShadow({})).toBe(boxShadowCss(DEFAULT_BOX_SHADOW))
  })
})

describe('estimatoren', () => {
  // Tekst som renner over i alle utseender, så hver del melder hvor langt.
  const content = card('Tittel '.repeat(40), 'ord '.repeat(3000))

  it('gir en fanetittel to hjørneradier mindre plass enn en tittel over hele kortet', () => {
    const joined = overflowUnder('joined', content, CARD_TITLE_PART)
    expect(overflowUnder('tab', content, CARD_TITLE_PART)).toBeCloseTo(joined + 2 * CARD_RADIUS, 0)
    expect(overflowUnder('floating', content, CARD_TITLE_PART)).toBeCloseTo(joined, 0)
  })

  it('lar en fanetittel få plass i kortbredden minus to hjørneradier og polstringen, uansett justering og bredde', () => {
    const theme = { ...defaultTheme(), titledCardStyle: 'tab' as const }
    const tokens = themeMetrics(theme)
    const perChar = tokens.cardHeaderFontSize * advanceRatioFor(themeFont(theme, 'cardTitles'))
    for (const width of [180, 333, 600, 1400]) {
      const room = width - 2 * CARD_RADIUS - 2 * tokens.cardPadding
      const fits = Math.floor(room / perChar)
      for (const align of ['left', 'center', 'right'] as const) {
        // Akkurat så mange tegn som får plass, og ett til.
        for (const [chars, overflows] of [
          [fits, false],
          [fits + 1, true],
        ] as const) {
          const content = card('x'.repeat(chars), 'Innhold')
          content.title.content![0].attrs = { textAlign: align }
          expect(titleAlign(content.title)).toBe(align)
          const over = estimateFit(content, { ...RECT, width }, { theme }).parts[CARD_TITLE_PART]
          expect(over > 0, `${width} px, ${align}, ${chars} tegn`).toBe(overflows)
        }
      }
    }
  })

  it('gir innholdet ett gap mindre høyde når tittelen svever', () => {
    const part = subfieldPart('felt')
    const joined = overflowUnder('joined', content, part)
    expect(overflowUnder('tab', content, part)).toBeCloseTo(joined, 0)
    expect(overflowUnder('floating', content, part)).toBeCloseTo(joined + themeMetrics().gap, 0)
  })
})

describe('titteljustering', () => {
  it('er tittelens egen, eller midtstilt når den ikke har noen', () => {
    expect(titleAlign(titleDoc('A'))).toBe('center')
    const left = titleDoc('A')
    left.content![0].attrs = { textAlign: 'left' }
    expect(titleAlign(left)).toBe('left')
  })
})

describe('lagring', () => {
  /** Et dekk slik versjon 17 lagret det: ingen utseendevalg i temaet. */
  function storedBeforeLooks(): Record<string, unknown> {
    const deck = createPresentation({ title: 'Gammel' })
    const { boxShadows: _shadows, titledCardStyle: _style, ...theme } = deck.theme
    return { ...deck, schemaVersion: 17, theme }
  }

  it('gir et dekk fra før valgene skygger og tittel i ett kort, slik det så ut', () => {
    const migrated = migratePresentation(storedBeforeLooks())
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value.theme).toMatchObject({ boxShadows: true, titledCardStyle: 'joined' })
  })

  it('reparerer en verdi temaet ikke kjenner i stedet for å avvise hele dekket', () => {
    const deck = createPresentation({ title: 'Rart' })
    const migrated = migratePresentation({
      ...deck,
      theme: { ...deck.theme, boxShadows: 'ja', titledCardStyle: 'sirkel' },
    })
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value.theme).toMatchObject({ boxShadows: true, titledCardStyle: 'joined' })
  })

  it('beholder et valgt utseende', () => {
    const deck = createPresentation({ title: 'Ny' })
    const migrated = migratePresentation({
      ...deck,
      theme: { ...deck.theme, boxShadows: false, titledCardStyle: 'tab' },
    })
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value.theme).toMatchObject({ boxShadows: false, titledCardStyle: 'tab' })
  })
})

describe('å bytte utseende', () => {
  const checkers = { fits: estimateFitChecker, fitsTitle: estimateTitleFitChecker }

  /** Et kort med tittel som fyller sliden, med så mye tekst som får plass i ett stykke. */
  function fullCard(): Presentation {
    const deck = createPresentation({ title: 'Fullt', firstSlideHasTitle: false })
    const slide = contentAt(deck, 1)
    const rect = computeSlideGeometry(slide, geometryForTheme(deck.theme)).rects.get(slide.root.id)
    if (!rect) throw new Error('the zone has no geometry')
    // Den lengste brødteksten estimatoren fortsatt sier får plass, funnet og ikke antatt.
    const withText = (words: number) => card('Tittel', 'ord '.repeat(words))
    let low = 0
    let high = 4000
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2)
      if (estimateFit(withText(middle), rect, { theme: deck.theme }).fits) low = middle
      else high = middle
    }
    const placed = setZoneContent(deck, {
      slideId: slide.id,
      nodeId: slide.root.id,
      content: withText(low),
    })
    if (!placed.ok) throw new Error(placed.error.message)
    return placed.value.presentation
  }

  it('avvises for en agent når det ville skjult tekst, men går gjennom for en person', () => {
    const deck = fullCard()
    const refused = setTheme(deck, { titledCardStyle: 'floating' }, checkers)
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.error.code).toBe('CONTENT_DOES_NOT_FIT')

    const chosen = setTheme(deck, { titledCardStyle: 'floating' }, HUMAN_EDIT)
    expect(chosen.ok).toBe(true)
    if (chosen.ok) expect(chosen.value.theme.titledCardStyle).toBe('floating')
  })

  it('slår av skygger uten å måle noe, fordi en skygge ikke skjuler noe', () => {
    const chosen = setTheme(fullCard(), { boxShadows: false }, HUMAN_EDIT)
    expect(chosen.ok).toBe(true)
    if (chosen.ok) expect(chosen.value.theme.boxShadows).toBe(false)
  })

  it('avviser et utseende temaet ikke kjenner', () => {
    const deck = createPresentation({ title: 'X' })
    const result = setTheme(deck, { titledCardStyle: 'sirkel' as TitledCardStyle })
    expect(result.ok).toBe(false)
  })
})
