/**
 * Fremdriftsindikatoren som temavalg (§ 15.6 F): plassen den reserverer, at
 * avledede sider aldri reserverer noe, og at å slå den på er en temaendring
 * som måles mot hele dekket.
 */

import { describe, expect, it } from 'vitest'
import { PROGRESS_BAR_HEIGHT } from './constants'
import { createContainer } from './content'
import { computeMainRect, computeSectionGeometry } from './geometry'
import { createLeaf, createSplit } from './layout'
import { geometryForDeck } from './logo'
import {
  DERIVED_PAGE_GEOMETRY,
  geometryForTheme,
  progressReservation,
  sectionGeometryForTheme,
  SPACING_RANGE,
} from './metrics'
import { setTheme } from './commands'
import { createUntitledCard } from './content'
import { estimateFitChecker, estimateTitleFitChecker } from './fit'
import { paragraphDoc } from './richdoc'
import { defaultTheme, createPresentation } from './presentation'
import { contentAt, sectionAt } from './testDecks'
import type { Presentation, PresentationTheme } from './types'

const on: PresentationTheme = { ...defaultTheme(), progressIndicator: true }
const off: PresentationTheme = { ...defaultTheme(), progressIndicator: false }

describe('plassen indikatoren tar', () => {
  it('er stripen når den er på, og ingenting når den er av', () => {
    expect(progressReservation(on)).toBe(PROGRESS_BAR_HEIGHT)
    expect(progressReservation(off)).toBe(0)
    // Et tema fra før valget fantes viser den.
    expect(progressReservation({})).toBe(PROGRESS_BAR_HEIGHT)
  })

  it('gir hovedsonen og inndelingene stripen tilbake når den er av', () => {
    const mainOn = computeMainRect('center', geometryForTheme(on))
    const mainOff = computeMainRect('center', geometryForTheme(off))
    expect(mainOff.height - mainOn.height).toBe(PROGRESS_BAR_HEIGHT)
    expect(mainOff.y).toBe(mainOn.y)

    const sectionOn = computeSectionGeometry(sectionGeometryForTheme(on)).areaRect
    const sectionOff = computeSectionGeometry(sectionGeometryForTheme(off)).areaRect
    expect(sectionOff.height - sectionOn.height).toBe(PROGRESS_BAR_HEIGHT)
  })

  it('reserverer aldri noe på en avledet side, uansett tema', () => {
    const deck = createPresentation({ title: 'Referanser' })
    const derivedOn = computeMainRect('center', { ...geometryForDeck({ ...deck, theme: on }), ...DERIVED_PAGE_GEOMETRY })
    const ordinaryOff = computeMainRect('center', geometryForDeck({ ...deck, theme: off }))
    expect(derivedOn).toEqual(ordinaryOff)
  })
})

describe('å slå indikatoren på', () => {
  /** Et dekk med `rows` tomme beholdere over hverandre, indikatoren av og `spacing` luft. */
  function stacked(rows: number, spacing: number): Presentation {
    const base = createPresentation({ title: 'Tett' })
    const leaves = Array.from({ length: rows }, () => createLeaf(createContainer()))
    return {
      ...base,
      theme: { ...base.theme, progressIndicator: false, spacing },
      slides: [
        sectionAt(base, 0),
        { ...contentAt(base, 1), root: createSplit('y', leaves.map(() => 1), leaves) },
      ],
    }
  }

  it('avvises forståelig når en sone da blir mindre enn minstemålet', () => {
    // Et dekk der radene akkurat får plass uten stripen, men ikke med den.
    // Søkt fram i stedet for regnet ut, så testen ikke hviler på dagens minstemål.
    let refusal: string | null = null
    for (let rows = 2; rows <= 16 && refusal === null; rows += 1) {
      for (let spacing = SPACING_RANGE.min; spacing <= SPACING_RANGE.max; spacing += 0.02) {
        const tight = stacked(rows, SPACING_RANGE.min)
        // Lovlig uten indikatoren: luften kunne settes dit.
        const legal = setTheme(tight, { spacing })
        if (!legal.ok) break
        const result = setTheme(legal.value, { progressIndicator: true })
        if (!result.ok) {
          expect(result.error.code).toBe('ZONE_TOO_SMALL')
          refusal = result.error.message
          break
        }
      }
    }
    expect(refusal).toMatch(/Fremdriftsindikatoren/)
  })

  it('tillates når dekket har plass, og å slå den av tillates alltid', () => {
    const roomy = stacked(2, SPACING_RANGE.min)
    const shown = setTheme(roomy, { progressIndicator: true })
    expect(shown.ok).toBe(true)
    if (!shown.ok) return
    expect(shown.value.theme.progressIndicator).toBe(true)
    const hidden = setTheme(shown.value, { progressIndicator: false })
    expect(hidden.ok && hidden.value.theme.progressIndicator).toBe(false)
  })

  it('avvises for en agent når tekst som akkurat fikk plass, da ville blitt skjult', () => {
    const checkers = { fits: estimateFitChecker, fitsTitle: estimateTitleFitChecker }
    /** Et dekk med én tekstsone, indikatoren av, og `count` ord i sonen. */
    const filled = (count: number): Presentation => {
      const base = createPresentation({ title: 'Full' })
      const card = createUntitledCard()
      const content = {
        ...card,
        body: { ...card.body, subfields: [{ ...card.body.subfields[0], doc: paragraphDoc('ord '.repeat(count)) }] },
      }
      return {
        ...base,
        theme: { ...base.theme, progressIndicator: false },
        slides: [sectionAt(base, 0), { ...contentAt(base, 1), root: createLeaf(content) }],
      }
    }
    // Søk fram teksten som akkurat får plass uten stripen, men ikke med den.
    let refused: { code: string; message: string } | null = null
    for (let count = 50; count <= 1200 && refused === null; count += 5) {
      const result = setTheme(filled(count), { progressIndicator: true }, checkers)
      if (!result.ok) refused = result.error
    }
    expect(refused?.code).toBe('CONTENT_DOES_NOT_FIT')
    expect(refused?.message).toMatch(/Fremdriftsindikatoren/)
  })
})
