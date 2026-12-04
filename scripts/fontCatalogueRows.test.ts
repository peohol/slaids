// @vitest-environment node
/**
 * `scripts/font-catalogue-rows.mjs`: en ny henting av fontkatalogen fjerner
 * aldri en font eller en målt bredde fordi én måling feilet.
 */

import { describe, expect, it } from 'vitest'
import {
  measurementsTooBroken,
  mergeCatalogueRows,
  type CatalogueRow,
  type FamilyMetadata,
  type Measurement,
} from './font-catalogue-rows.mjs'

const meta = (family: string, popularity = 1): FamilyMetadata => ({
  family,
  category: 'sans-serif',
  popularity,
  weights: [400, 700],
  subsets: ['latin'],
})

const PREVIOUS: CatalogueRow[] = [
  ['Alpha', 'sans-serif', 5, [400], ['latin'], 0.5],
  ['Beta', 'serif', 6, [400], ['latin'], 0.52],
  ['Gone', 'display', 9, [400], ['latin'], 0.6],
]

describe('mergeCatalogueRows', () => {
  it('tar ny metadata og nye målinger', () => {
    const measurements = new Map<string, Measurement>([
      ['Alpha', { advance: 0.55 }],
      ['Beta', { advance: null }],
    ])
    const { rows, failed } = mergeCatalogueRows([meta('Alpha', 1), meta('Beta', 2)], measurements, null)
    expect(rows).toEqual([
      ['Alpha', 'sans-serif', 1, [400, 700], ['latin'], 0.55],
      ['Beta', 'sans-serif', 2, [400, 700], ['latin'], null],
    ])
    expect(failed).toEqual([])
  })

  it('beholder forrige bredde når målingen feilet, men ikke når familien mangler tegn', () => {
    const measurements = new Map<string, Measurement>([
      ['Alpha', { failed: 'css2 svarte 503' }],
      ['Beta', { advance: null }],
    ])
    const { rows, failed } = mergeCatalogueRows([meta('Alpha'), meta('Beta')], measurements, PREVIOUS)
    expect(rows.find((row) => row[0] === 'Alpha')?.[5]).toBe(0.5)
    expect(rows.find((row) => row[0] === 'Beta')?.[5]).toBeNull()
    expect(failed).toEqual(['Alpha'])
  })

  it('tar med en ny familie uten bredde når den ikke kunne måles', () => {
    const measurements = new Map<string, Measurement>([['New', { failed: 'tidsfrist' }]])
    const { rows } = mergeCatalogueRows([meta('New')], measurements, PREVIOUS)
    expect(rows.find((row) => row[0] === 'New')).toEqual(['New', 'sans-serif', 1, [400, 700], ['latin'], null])
  })

  it('beholder familier som forsvant fra Googles liste, i alfabetisk rekkefølge', () => {
    const measurements = new Map<string, Measurement>([
      ['Alpha', { advance: 0.5 }],
      ['Beta', { advance: 0.52 }],
    ])
    const { rows, retained } = mergeCatalogueRows([meta('Beta'), meta('Alpha')], measurements, PREVIOUS)
    expect(rows.map((row) => row[0])).toEqual(['Alpha', 'Beta', 'Gone'])
    expect(rows.find((row) => row[0] === 'Gone')).toEqual(PREVIOUS[2])
    expect(retained).toEqual(['Gone'])
  })
})

describe('measurementsTooBroken', () => {
  it('skriver ikke katalogen når mer enn hver tiende måling feilet', () => {
    expect(measurementsTooBroken(10, 100)).toBe(false)
    expect(measurementsTooBroken(11, 100)).toBe(true)
    expect(measurementsTooBroken(0, 0)).toBe(false)
  })
})
