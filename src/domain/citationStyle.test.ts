/**
 * Henvisningsstilen hører til presentasjonen.
 *
 * Et påkrevd felt på dokumentet fra schemaVersion 30. Det som er verdt å feste:
 * en ny presentasjon får standardvalget den blir laget med og har det skrevet
 * ut, et dokument fra før får stilen det viste, et dokument med eget valg
 * beholder det uansett standardvalg, en person avvises aldri for plassens
 * skyld, og valget overlever lagring og deling.
 */

import { describe, expect, it } from 'vitest'
import { isCitationStyle, storedCitationStyle } from './citationStyle'
import { setCitationStyle } from './commands'
import { HUMAN_EDIT } from './commands/manualLayout'
import { migratePresentation } from './migrations'
import { createPresentation } from './presentation'
import { citationLabelsFor, deckCitationStyle } from './references'
import { CURRENT_SCHEMA_VERSION, validatePresentation } from './schema'
import { buildSharedSnapshot, parseSharedSnapshot } from './sharing'

/** Et dokument slik en Slaids fra før v30 lagret det: uten stilen. */
function storedBeforeV30(): Record<string, unknown> {
  const { citationStyle: _style, ...stored } = JSON.parse(JSON.stringify(createPresentation({ title: 'Gammel' })))
  return { ...stored, schemaVersion: 29 }
}

describe('henvisningsstil per presentasjon', () => {
  it('starter med standardvalget den lages med, og skriver det alltid ut', () => {
    expect(createPresentation({ title: 'Dekk' }).citationStyle).toBe('numbered')
    expect(createPresentation({ title: 'Dekk', citationStyle: 'numbered' }).citationStyle).toBe('numbered')
    const authorYear = createPresentation({ title: 'Dekk', citationStyle: 'author-year' })
    expect(authorYear.citationStyle).toBe('author-year')
    expect(citationLabelsFor(authorYear).authorYearLabels).toBeDefined()
  })

  it('bytter frem og tilbake, og gir samme dokument når valget allerede gjelder', () => {
    const deck = createPresentation({ title: 'Dekk' })
    expect(setCitationStyle(deck, 'numbered', HUMAN_EDIT)).toEqual({ ok: true, value: deck })

    const authorYear = setCitationStyle(deck, 'author-year', HUMAN_EDIT)
    if (!authorYear.ok) throw new Error('kunne ikke bytte')
    expect(authorYear.value.citationStyle).toBe('author-year')
    expect(setCitationStyle(authorYear.value, 'author-year', HUMAN_EDIT)).toEqual({ ok: true, value: authorYear.value })

    const back = setCitationStyle(authorYear.value, 'numbered', HUMAN_EDIT)
    if (!back.ok) throw new Error('kunne ikke bytte tilbake')
    expect(back.value.citationStyle).toBe('numbered')
    expect(deckCitationStyle(back.value)).toBe('numbered')
  })

  it('overlever validering av et lagret dokument, og publiseres med delingen', () => {
    const chosen = setCitationStyle(createPresentation({ title: 'Dekk' }), 'author-year', HUMAN_EDIT)
    if (!chosen.ok) throw new Error('kunne ikke bytte')
    const read = validatePresentation(JSON.parse(JSON.stringify(chosen.value)))
    expect(read.ok).toBe(true)
    expect(read.value?.citationStyle).toBe('author-year')

    const parsed = parseSharedSnapshot(JSON.parse(JSON.stringify(buildSharedSnapshot(chosen.value))))
    expect(parsed).toMatchObject({ ok: true, value: { citationStyle: 'author-year' } })
  })

  it('krever stilen i et dokument i dagens format', () => {
    const { citationStyle: _style, ...without } = JSON.parse(JSON.stringify(createPresentation({ title: 'Dekk' })))
    expect(validatePresentation(without).ok).toBe(false)
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(30)
  })

  it('gir et dokument fra før v30 stilen eieren hadde, og et med eget valg beholder det', () => {
    const old = storedBeforeV30()
    expect(migratePresentation(old, { legacyCitationStyle: 'author-year' })).toMatchObject({
      ok: true,
      value: { schemaVersion: CURRENT_SCHEMA_VERSION, citationStyle: 'author-year' },
    })
    expect(migratePresentation(old)).toMatchObject({ ok: true, value: { citationStyle: 'numbered' } })

    // Overgangen er gjort: dokumentet har sitt eget valg. Et annet standardvalg
    // senere endrer det ikke.
    const frozen = { ...old, citationStyle: 'author-year' }
    expect(migratePresentation(frozen, { legacyCitationStyle: 'numbered' })).toMatchObject({
      ok: true,
      value: { citationStyle: 'author-year' },
    })
    const current = createPresentation({ title: 'Ny', citationStyle: 'numbered' })
    expect(migratePresentation(JSON.parse(JSON.stringify(current)), { legacyCitationStyle: 'author-year' })).toMatchObject({
      ok: true,
      value: { citationStyle: 'numbered' },
    })
  })

  it('avviser et dokument fra en nyere Slaids i stedet for å lese det og miste felt', () => {
    const newer = { ...JSON.parse(JSON.stringify(createPresentation({ title: 'Ny' }))), schemaVersion: CURRENT_SCHEMA_VERSION + 1 }
    expect(migratePresentation(newer).ok).toBe(false)
  })

  it('kjenner bare de to stilene', () => {
    expect(isCitationStyle('author-year')).toBe(true)
    expect(isCitationStyle('apa')).toBe(false)
    expect(storedCitationStyle(undefined, 'author-year')).toBe('author-year')
    expect(storedCitationStyle('numbered', 'author-year')).toBe('numbered')
  })
})
