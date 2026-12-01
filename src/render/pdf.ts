/**
 * Hele dekket som en PDF med ekte tekst, fonter og vektorgrafikk.
 *
 * Samme kjede som forhåndsvisningen (`preview.ts`), med én forskjell i enden:
 *
 *   fonter → filer → dokument → Chromiums utskrift → PDF
 *
 * Dokumentet er det samme `DeckPageView`-markupet under de samme stilarkene,
 * og nettleseren venter på de samme fontene, dekoder de samme bildene og
 * tilpasser de samme sonene før noe skrives ut (`chromium.ts`). Ingenting her
 * bestemmer hvordan en slide ser ut. En endring i presentasjonsrenderingen
 * kommer derfor med i PDF-en uten at denne filen endres.
 */

import {
  SERVER_PDF_LIMITS,
  deckPdfLoad,
  exceededLimit,
  type DeckPdfFailure,
  type DeckPdfLimits,
  type DeckPdfOutcome,
  type DeckPdfRenderer,
  type DeckPdfRequest,
} from '../export/deckPdf'
import { deckPages } from '../domain/pages'
import { AssetBudgetExceededError, deckAssetIdsFor, loadDeckAssets } from './assets'
import { PreviewBrowserUnavailableError, chromiumPdfPrinter, type ChromiumPdfPrinterOptions } from './chromium'
import { deckDocument } from './document'
import { googleFontLoader, previewFontFamilies, previewLocalFonts, type PreviewFontLoader } from './fonts'
import { PdfContentError, type PdfPrinter } from './rasterize'

export interface DeckPdfRendererOptions {
  /** Hvor temaets fonter kommer fra. Standard er å hente og mellomlagre dem. */
  fonts?: PreviewFontLoader
  /** Hvor mye én eksport får bruke. Standard er `SERVER_PDF_LIMITS`. */
  limits?: DeckPdfLimits
}

export function deckPdfRenderer(print: PdfPrinter, options: DeckPdfRendererOptions = {}): DeckPdfRenderer {
  // Statiske fontfiler, så Chromium kan bygge dem inn som ordinære fonter.
  const loadFonts = options.fonts ?? googleFontLoader({ staticInstances: true })
  const limits = options.limits ?? SERVER_PDF_LIMITS

  return async function render(request: DeckPdfRequest): Promise<DeckPdfOutcome> {
    const { presentation } = request
    try {
      // Budsjettet sjekkes før noe stort hentes: først det dekket selv sier om
      // sidene og filene, så filene slik de faktisk er, så dokumentet, og til
      // slutt bildene slik nettleseren dekodet dem.
      const pages = deckPages(presentation, { citationStyle: request.citationStyle })
      const assetIds = deckAssetIdsFor(pages, presentation.theme)
      const load = deckPdfLoad(presentation.assets ?? [], assetIds)
      const declared = exceededLimit({ pages: pages.length, assetBytes: load.assetBytes, imagePixels: load.imagePixels }, limits)
      if (declared) return failure('PDF_TOO_LARGE', declared)

      const assets = await loadDeckAssets(pages, presentation.theme, request.assets, { maxBytes: limits.assetBytes })
      if (assets.warnings.length > 0) {
        return failure(
          'PDF_ASSET_MISSING',
          `Minst én fil i presentasjonen mangler, så PDF-en ble ikke laget. ${assets.warnings[0]}`,
        )
      }

      const fonts = await loadFonts(previewFontFamilies(presentation.theme))
      const document = deckDocument({
        presentation,
        citationStyle: request.citationStyle,
        includeReferencesInProgress: request.includeReferencesInProgress,
        assets: assets.source,
        fonts,
        pages,
      })
      const documentBytes = document.html.length
      const tooLarge = exceededLimit({ documentBytes }, limits)
      if (tooLarge) return failure('PDF_TOO_LARGE', tooLarge)

      const printed = await print({
        html: document.html,
        width: document.width,
        height: document.height,
        fontFamilies: document.fontFamilies,
        maxImagePixels: limits.imagePixels,
      })
      const localFonts = previewLocalFonts(presentation.theme)
      return {
        ok: true,
        value: {
          bytes: printed.bytes,
          pageCount: document.pageCount,
          documentBytes,
          // Som i forhåndsvisningen: en lokal font kan ikke sendes med, så
          // PDF-en er da satt med en reservefont, og svaret skal si det.
          fontsReady: printed.fontsReady && localFonts.length === 0,
          warnings: [
            ...printed.warnings,
            ...localFonts.map(
              (name) => `Temaet bruker «${name}», som ikke er en webfont Slaids kan bygge inn. PDF-en bruker en reservefont.`,
            ),
          ],
        },
      }
    } catch (error) {
      if (error instanceof AssetBudgetExceededError) {
        return failure('PDF_TOO_LARGE', exceededLimit({ assetBytes: error.bytes }, limits) ?? error.message)
      }
      if (error instanceof PdfContentError) return failure(error.code, error.message)
      if (error instanceof PreviewBrowserUnavailableError) return failure('PDF_UNAVAILABLE', error.message)
      console.error('slaids-pdf: utskriften feilet', error)
      return failure('PDF_FAILED', 'Serveren klarte ikke å lage PDF-en. Prøv igjen om litt.')
    }
  }
}

function failure(code: DeckPdfFailure['code'], message: string): DeckPdfOutcome {
  return { ok: false, error: { code, message } }
}

/** Rendereren en installasjon får: én delt nettleser, som forhåndsvisningen. */
export function chromiumDeckPdfRenderer(
  options: ChromiumPdfPrinterOptions & DeckPdfRendererOptions = {},
): DeckPdfRenderer {
  return deckPdfRenderer(chromiumPdfPrinter(options), options)
}
