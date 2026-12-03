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

import { mentionsMeshFill } from '../domain/meshFill'
import { tallyMeshImages, type MeshTallyOptions } from '../domain/meshRaster'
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
import { AssetBudgetExceededError, deckAssetIdsFor, loadDeckAssetFiles, servedAssets } from './assets'
import { PreviewBrowserUnavailableError, chromiumPdfPrinter, type ChromiumPdfPrinterOptions } from './chromium'
import { deckDocument } from './document'
import { RenderBusyError, type RenderGate } from './gate'
import { googleFontLoader, previewFontFamilies, previewLocalFonts, type PreviewFontLoader, type PreviewFonts } from './fonts'
import { nullAssetSource, type AssetUrlSource } from '../state/assetSource'
import { PdfContentError, type DocumentFile, type PdfPrinter } from './rasterize'

export interface DeckPdfRendererOptions {
  /** Hvor temaets fonter kommer fra. Standard er å hente og mellomlagre dem. */
  fonts?: PreviewFontLoader
  /** Hvor mye én eksport får bruke. Standard er `SERVER_PDF_LIMITS`. */
  limits?: DeckPdfLimits
  /**
   * Plassen eksporten deler med forhåndsvisningene (`gate.ts`). En PDF arbeider
   * alene, fra filene hentes til fanen er lukket. Utelatt betyr ingen felles grense.
   */
  gate?: RenderGate
}

export function deckPdfRenderer(print: PdfPrinter, options: DeckPdfRendererOptions = {}): DeckPdfRenderer {
  // Statiske fontfiler, så Chromium kan bygge dem inn som ordinære fonter.
  const loadFonts = options.fonts ?? googleFontLoader({ staticInstances: true })
  const limits = options.limits ?? SERVER_PDF_LIMITS

  return async function render(request: DeckPdfRequest): Promise<DeckPdfOutcome> {
    const { presentation } = request
    let leave: (() => void) | undefined
    try {
      // Budsjettet sjekkes før noe stort hentes: først det dekket selv sier om
      // sidene og filene, så filene slik de faktisk er – bytes og bildestørrelse
      // lest fra filene, før nettleseren får dem – så dokumentet, og til slutt
      // bildene slik nettleseren dekodet dem.
      const pages = deckPages(presentation, { citationStyle: request.citationStyle })
      const assetIds = deckAssetIdsFor(pages, presentation.theme)
      const load = deckPdfLoad(presentation.assets ?? [], assetIds)
      const declared = exceededLimit(
        { pages: pages.length, assetBytes: load.assetBytes, imagePixels: load.imagePixels },
        limits,
      )
      if (declared) return failure('PDF_TOO_LARGE', declared)

      // Herfra er arbeidet tungt: plassen tas før noe markup bygges eller
      // første fil hentes (`gate.ts`).
      request.signal?.throwIfAborted()
      leave = await options.gate?.enter('pdf')
      request.signal?.throwIfAborted()
      const documentWith = (assets: AssetUrlSource, tally: MeshTallyOptions, fonts?: PreviewFonts) =>
        tallyMeshImages(
          () =>
            deckDocument({
              presentation,
              citationStyle: request.citationStyle,
              includeReferencesInProgress: request.includeReferencesInProgress,
              assets,
              fonts,
              pages,
            }),
          tally,
        )
      // Mesh-gradientenes stillbilder er bilder nettleseren også må dekode
      // (§ 14.2). Hvilke dokumentet selv viser, telles før filene leses, med en
      // gjennomgang uten filer som ikke tegner noe – og bare når dekket har en
      // mesh-gradient i det hele tatt.
      const meshPixels = mentionsMeshFill(presentation) ? documentWith(nullAssetSource, { draw: false }).pixels : 0
      const meshBudget = exceededLimit({ imagePixels: load.imagePixels + meshPixels }, limits)
      if (meshBudget) return failure('PDF_TOO_LARGE', meshBudget)

      const assets = await loadDeckAssetFiles(pages, presentation.theme, request.assets, {
        maxBytes: limits.assetBytes,
        maxPixels: limits.imagePixels - meshPixels,
        signal: request.signal,
      })
      if (assets.warnings.length > 0) {
        return failure(
          'PDF_ASSET_MISSING',
          `Minst én fil i presentasjonen mangler, så PDF-en ble ikke laget. ${assets.warnings[0]}`,
        )
      }
      request.signal?.throwIfAborted()

      const fonts = await loadFonts(previewFontFamilies(presentation.theme))
      // Filene – også stillbildene – får egne adresser i stedet for å bakes inn
      // der de brukes, så dokumentet er bare markup, og hver fil sendes
      // nettleseren én gang, uansett hvor mange sider som viser den.
      const { source, served } = servedAssets(assets.files)
      const {
        value: document,
        pixels: meshImagePixels,
        files: meshFiles,
      } = documentWith(source, { serve: true }, fonts)
      const files: DocumentFile[] = [...served.values(), ...meshFiles.values()]
      const documentBytes = Buffer.byteLength(document.html) + files.reduce((sum, file) => sum + file.bytes.byteLength, 0)
      // Stillbildene dokumentet selv viser, sammen med filene slik de er. Det
      // nettleseren faktisk dekoder, teller den selv før utskriften.
      const imagePixels = meshImagePixels + [...assets.files.values()].reduce((sum, file) => sum + file.pixels, 0)
      const tooLarge = exceededLimit({ documentBytes, imagePixels }, limits)
      if (tooLarge) return failure('PDF_TOO_LARGE', tooLarge)
      request.signal?.throwIfAborted()

      const printed = await print({
        html: document.html,
        width: document.width,
        height: document.height,
        fontFamilies: document.fontFamilies,
        files: new Map<string, DocumentFile>([...served, ...meshFiles]),
        // Nettleseren teller bildene og bakgrunnsbildene (stillbildene) selv.
        maxImagePixels: limits.imagePixels,
        maxBackdropBytes: limits.documentBytes - documentBytes,
        maxBackdropSurfaces: limits.backdropSurfaces,
        signal: request.signal,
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
        return failure('PDF_TOO_LARGE', exceededLimit(error.measure, limits) ?? error.message)
      }
      if (request.signal?.aborted) return failure('PDF_FAILED', 'PDF-eksporten ble avbrutt.')
      if (error instanceof PdfContentError) return failure(error.code, error.message)
      if (error instanceof RenderBusyError) return failure('PDF_BUSY', error.message)
      if (error instanceof PreviewBrowserUnavailableError) return failure('PDF_UNAVAILABLE', error.message)
      console.error('slaids-pdf: utskriften feilet', error)
      return failure('PDF_FAILED', 'Serveren klarte ikke å lage PDF-en. Prøv igjen om litt.')
    } finally {
      leave?.()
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
