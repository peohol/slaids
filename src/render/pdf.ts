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
  MAX_SERVER_PDF_PAGES,
  type DeckPdfOutcome,
  type DeckPdfRenderer,
  type DeckPdfRequest,
} from '../export/deckPdf'
import { deckPages } from '../domain/pages'
import { loadDeckAssets } from './assets'
import { PreviewBrowserUnavailableError, chromiumPdfPrinter, type ChromiumPdfPrinterOptions } from './chromium'
import { deckDocument } from './document'
import { googleFontLoader, previewFontFamilies, previewLocalFonts, type PreviewFontLoader } from './fonts'
import type { PdfPrinter } from './rasterize'

export interface DeckPdfRendererOptions {
  /** Hvor temaets fonter kommer fra. Standard er å hente og mellomlagre dem. */
  fonts?: PreviewFontLoader
}

export function deckPdfRenderer(print: PdfPrinter, options: DeckPdfRendererOptions = {}): DeckPdfRenderer {
  // Statiske fontfiler, så Chromium kan bygge dem inn som ordinære fonter.
  const loadFonts = options.fonts ?? googleFontLoader({ staticInstances: true })

  return async function render(request: DeckPdfRequest): Promise<DeckPdfOutcome> {
    const { presentation } = request
    try {
      const pages = deckPages(presentation, { citationStyle: request.citationStyle })
      if (pages.length > MAX_SERVER_PDF_PAGES) {
        return {
          ok: false,
          error: {
            code: 'PDF_TOO_LARGE',
            message: `Presentasjonen har ${pages.length} sider. Serveren lager PDF av høyst ${MAX_SERVER_PDF_PAGES} sider om gangen.`,
          },
        }
      }

      const assets = await loadDeckAssets(pages, presentation.theme, request.assets)
      if (assets.warnings.length > 0) {
        return {
          ok: false,
          error: {
            code: 'PDF_ASSET_MISSING',
            message: `Minst én fil i presentasjonen mangler, så PDF-en ble ikke laget. ${assets.warnings[0]}`,
          },
        }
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
      const printed = await print({
        html: document.html,
        width: document.width,
        height: document.height,
        fontFamilies: document.fontFamilies,
      })
      const localFonts = previewLocalFonts(presentation.theme)
      return {
        ok: true,
        value: {
          bytes: printed.bytes,
          pageCount: document.pageCount,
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
      if (error instanceof PreviewBrowserUnavailableError) {
        return { ok: false, error: { code: 'PDF_UNAVAILABLE', message: error.message } }
      }
      console.error('slaids-pdf: utskriften feilet', error)
      return {
        ok: false,
        error: { code: 'PDF_FAILED', message: 'Serveren klarte ikke å lage PDF-en. Prøv igjen om litt.' },
      }
    }
  }
}

/** Rendereren en installasjon får: én delt nettleser, som forhåndsvisningen. */
export function chromiumDeckPdfRenderer(
  options: ChromiumPdfPrinterOptions & DeckPdfRendererOptions = {},
): DeckPdfRenderer {
  return deckPdfRenderer(chromiumPdfPrinter(options), options)
}
