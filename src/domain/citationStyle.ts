/**
 * Henvisningsstilen: nummerert eller forfatter og år.
 *
 * Valget hører til hver presentasjon (`DeckSource.citationStyle`). Før
 * schemaVersion 30 hørte det til brukeren, og et dokument fra den tiden har
 * ikke feltet. Overgangen fryser stilen det viste, med eierens daværende valg:
 *
 * - Supabase: migrasjonen `20261204200000_slaids_citation_style_per_deck`
 *   skriver feltet inn i alle dokumenter og delte øyeblikksbilder, og en
 *   trigger setter det inn igjen hvis en eldre app lagrer uten det.
 * - Dexie (lokal modus): databaseversjon 5 skriver det inn med den lokale
 *   innstillingen før appen leser noe (`src/persistence/db.ts`).
 * - Import av en eldre sikkerhetskopi: den som importerer sitt valg.
 *
 * `legacyCitationStyle` er det siste leddet: stilen et dokument uten feltet
 * leses med. Et dokument som har feltet, beholder det, uansett standardvalg.
 */

import type { CitationStyle, DeckSource } from './types'

export type { CitationStyle } from './types'

export const CITATION_STYLES = ['numbered', 'author-year'] as const satisfies readonly CitationStyle[]

export function isCitationStyle(value: unknown): value is CitationStyle {
  return (CITATION_STYLES as readonly unknown[]).includes(value)
}

/** Presentasjonens henvisningsstil. Fraværende er nummerert. */
export function deckCitationStyle(deck: Pick<DeckSource, 'citationStyle'>): CitationStyle {
  return deck.citationStyle === 'author-year' ? 'author-year' : 'numbered'
}

/** Stilen et lagret dokument leses med: sin egen, ellers `legacy`. */
export function storedCitationStyle(stored: unknown, legacy: CitationStyle): CitationStyle {
  return isCitationStyle(stored) ? stored : legacy
}
