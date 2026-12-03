/**
 * PDF-eksport tegnet på serveren: kontrakten, uten noe som kan tegne.
 *
 * Eksporten tegnes av den samme Chromium-tjenesten som lager forhåndsvisninger
 * til agentene (`src/render/`), og bestilles av appen gjennom serverens
 * eksportadresse (`src/server/export/`). Serverlaget får ikke importere
 * React eller en nettleser, så tegnefunksjonen sendes inn utenfra, akkurat som
 * forhåndsvisningen. Denne filen er formen begge sider er enige om.
 *
 * `IMPLEMENTATION_PLAN.md` § 33.2 beskriver eksporten og hvorfor den
 * rasterbaserte eksporten i nettleseren fortsatt finnes ved siden av.
 */

import type { PreviewAssetReader } from '../agent/preview'
import type { CitationStyle } from '../domain/references'
import type { AssetRef, Presentation } from '../domain/types'

const MB = 1024 * 1024

/**
 * Hvor mye én eksport får bruke, sjekket før noe stort lastes.
 *
 * Hele dekket legges ut i én nettleserfane før utskriften, og minnet følger
 * bildene mer enn sidene. Målt på åtte ekte dekk (`docs/PDF_EXPORT.md`) brukte
 * Chromium om lag 200 MB pluss 35 MB per million bildepiksler: 0,2 GB uten
 * bilder, 1,5 GB for 37 millioner. Serverfunksjonen har 2 GB, delt med Node og
 * agentenes forhåndsvisninger, så bildearealet holdes under 30 millioner
 * (om lag 1,25 GB i Chromium), uansett sidetall. Et dekk over en grense får
 * `PDF_TOO_LARGE` før filene hentes, og appen lager da PDF-en i nettleseren
 * i stedet.
 */
export interface DeckPdfLimits {
  /** Sider i dekket. */
  pages: number
  /** Filene dekket bruker, hver regnet én gang, slik de er lagret. */
  assetBytes: number
  /**
   * Dekodet bildeareal (bredde × høyde) for rasterbildene, hvert regnet én
   * gang, lest fra filene selv før nettleseren får dem.
   */
  imagePixels: number
  /**
   * Alt nettleseren får: markupet, og hver fil én gang. Filene står ikke i
   * markupet, men har egne adresser, så et bilde på mange sider ikke teller
   * mange ganger.
   */
  documentBytes: number
  /**
   * Flater med bakgrunnsuskarphet (§ 14.3). Hver blir et eget skjermbilde før
   * utskriften, så antallet er arbeid; bildene regnes også i bildearealet og
   * dokumentets bytes. Over grensen får ingen flate uskarphet, men PDF-en
   * lages, med gjennomsiktigheten som den er.
   */
  backdropSurfaces: number
}

export const SERVER_PDF_LIMITS: DeckPdfLimits = {
  pages: 200,
  assetBytes: 40 * MB,
  imagePixels: 30_000_000,
  documentBytes: 64 * MB,
  backdropSurfaces: 400,
}

/** Hva en eksport vil koste, lest fra dekkets egne filoppføringer. */
export interface DeckPdfLoad {
  assetBytes: number
  imagePixels: number
  /** Filer dekket bruker, men ikke har en oppføring for. */
  unknown: string[]
}

export function deckPdfLoad(refs: readonly AssetRef[], assetIds: Iterable<string>): DeckPdfLoad {
  const byId = new Map(refs.map((ref) => [ref.id, ref]))
  const load: DeckPdfLoad = { assetBytes: 0, imagePixels: 0, unknown: [] }
  for (const id of new Set(assetIds)) {
    const ref = byId.get(id)
    if (!ref) {
      load.unknown.push(id)
      continue
    }
    load.assetBytes += Math.max(0, ref.byteSize || 0)
    if (!ref.isVector) load.imagePixels += Math.max(0, ref.width || 0) * Math.max(0, ref.height || 0)
  }
  return load
}

/** Hvilken grense dekket går over, som en setning, eller `null`. */
export function exceededLimit(
  measure: Partial<Pick<DeckPdfLimits, 'pages' | 'assetBytes' | 'imagePixels' | 'documentBytes'>>,
  limits: DeckPdfLimits = SERVER_PDF_LIMITS,
): string | null {
  if (measure.pages !== undefined && measure.pages > limits.pages) {
    return `Presentasjonen har ${measure.pages} sider. Serveren lager PDF av høyst ${limits.pages} sider om gangen.`
  }
  if (measure.assetBytes !== undefined && measure.assetBytes > limits.assetBytes) {
    return `Filene i presentasjonen er ${megabytes(measure.assetBytes)}. Serveren lager PDF med høyst ${megabytes(limits.assetBytes)} filer om gangen.`
  }
  if (measure.imagePixels !== undefined && measure.imagePixels > limits.imagePixels) {
    return `Bildene i presentasjonen har ${megapixels(measure.imagePixels)}. Serveren lager PDF med høyst ${megapixels(limits.imagePixels)} om gangen.`
  }
  if (measure.documentBytes !== undefined && measure.documentBytes > limits.documentBytes) {
    return `Presentasjonen blir ${megabytes(measure.documentBytes)} med alle filene. Serveren lager PDF av høyst ${megabytes(limits.documentBytes)} om gangen.`
  }
  return null
}

function megabytes(bytes: number): string {
  return `${Math.round(bytes / MB)} MB`
}

function megapixels(pixels: number): string {
  return `${Math.round(pixels / 1_000_000)} millioner bildepunkter`
}

export interface DeckPdfRequest {
  /** Dekket slik det er lagret. Eksporten skriver aldri til det. */
  presentation: Presentation
  /** Eierens visningsvalg, som i presentasjonsmodus. */
  citationStyle?: CitationStyle
  includeReferencesInProgress?: boolean
  /** Filene leses fra samme lager som dekket, med samme tilgang. */
  assets: PreviewAssetReader
  /** Stopper eksporten. Nettleserfanen lukkes, og svaret blir `PDF_FAILED`. */
  signal?: AbortSignal
}

export interface DeckPdf {
  bytes: Uint8Array
  pageCount: number
  /** Om dekkets egne skrifttyper var lastet da filen ble skrevet ut. */
  fontsReady: boolean
  warnings: string[]
  /** Størrelsen på dokumentet nettleseren skrev ut, for logg og måling. */
  documentBytes: number
}

/**
 * Hvorfor en PDF ikke ble laget.
 *
 * `PDF_UNAVAILABLE`: denne installasjonen har ingen nettleser å skrive ut med.
 * `PDF_TOO_LARGE`: dekket går over en av grensene i `SERVER_PDF_LIMITS`.
 * `PDF_ASSET_MISSING`: en fil dekket bruker, finnes ikke eller kan ikke vises.
 * Eksporten stopper heller enn å levere en PDF med hull, slik nettleserens
 * eksport gjør.
 * `PDF_BUSY`: instansen tegner annet som bruker minnet, og et nytt forsøk om
 * litt kan lykkes.
 * `PDF_FAILED`: noe annet gikk galt, og et nytt forsøk kan lykkes.
 */
export interface DeckPdfFailure {
  code: 'PDF_UNAVAILABLE' | 'PDF_TOO_LARGE' | 'PDF_ASSET_MISSING' | 'PDF_BUSY' | 'PDF_FAILED'
  message: string
}

export type DeckPdfOutcome = { ok: true; value: DeckPdf } | { ok: false; error: DeckPdfFailure }

export type DeckPdfRenderer = (request: DeckPdfRequest) => Promise<DeckPdfOutcome>
