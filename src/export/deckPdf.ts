/**
 * PDF-eksport tegnet på serveren: kontrakten, uten noe som kan tegne.
 *
 * Eksporten tegnes av den samme Chromium-tjenesten som lager forhåndsvisninger
 * til agentene (`src/render/`), og bestilles av appen gjennom serverens
 * eksportadresse (`src/server/export/`). Serverlaget får ikke importere
 * React eller en nettleser, så tegnefunksjonen sendes inn utenfra, akkurat som
 * forhåndsvisningen. Denne filen er formen begge sider er enige om.
 *
 * `IMPLEMENTATION_PLAN.md` § 33.1 beskriver eksporten og hvorfor den
 * rasterbaserte eksporten i nettleseren fortsatt finnes ved siden av.
 */

import type { PreviewAssetReader } from '../agent/preview'
import type { CitationStyle } from '../domain/references'
import type { Presentation } from '../domain/types'

/**
 * Største antall sider én eksport tegner.
 *
 * Hele dekket legges ut i én nettleserfane før utskriften, så minne og tid
 * vokser med antallet sider. Grensen ligger godt over de største dekkene i bruk
 * og godt under det en serverfunksjon med 2 GB minne tåler. Et større dekk får
 * en lesbar feil, og nettleserens egen eksport tar over.
 */
export const MAX_SERVER_PDF_PAGES = 200

export interface DeckPdfRequest {
  /** Dekket slik det er lagret. Eksporten skriver aldri til det. */
  presentation: Presentation
  /** Eierens visningsvalg, som i presentasjonsmodus. */
  citationStyle?: CitationStyle
  includeReferencesInProgress?: boolean
  /** Filene leses fra samme lager som dekket, med samme tilgang. */
  assets: PreviewAssetReader
}

export interface DeckPdf {
  bytes: Uint8Array
  pageCount: number
  /** Om dekkets egne skrifttyper var lastet da filen ble skrevet ut. */
  fontsReady: boolean
  warnings: string[]
}

/**
 * Hvorfor en PDF ikke ble laget.
 *
 * `PDF_UNAVAILABLE`: denne installasjonen har ingen nettleser å skrive ut med.
 * `PDF_TOO_LARGE`: dekket har flere sider enn én eksport tegner.
 * `PDF_ASSET_MISSING`: en fil dekket bruker, finnes ikke. Eksporten stopper
 * heller enn å levere en PDF med hull, slik nettleserens eksport gjør.
 * `PDF_FAILED`: noe annet gikk galt, og et nytt forsøk kan lykkes.
 */
export interface DeckPdfFailure {
  code: 'PDF_UNAVAILABLE' | 'PDF_TOO_LARGE' | 'PDF_ASSET_MISSING' | 'PDF_FAILED'
  message: string
}

export type DeckPdfOutcome = { ok: true; value: DeckPdf } | { ok: false; error: DeckPdfFailure }

export type DeckPdfRenderer = (request: DeckPdfRequest) => Promise<DeckPdfOutcome>
