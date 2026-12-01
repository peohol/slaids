// @vitest-environment node
/**
 * Ressursbudsjettet for PDF-eksporten: et dekk som er for stort, avvises før
 * det som koster minne, uavhengig av sidetallet og av hva dekkets oppføringer
 * sier, et bilde regnes én gang uansett hvor ofte det vises, og et bilde som
 * ikke kan vises, gir aldri en PDF.
 *
 * Utskriften er byttet ut med en stand-in, så her måles bare rekkefølgen og
 * svaret. At nettleseren selv avviser uleselige bilder og for store bilder,
 * står i `pdfImages.test.ts`.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentOperation, closeTestDatabases, newAgentDeck, storedPresentation, testAgentContext } from '../agent/testDeck'
import type { PreviewAssetReader } from '../agent/preview'
import { SERVER_PDF_LIMITS, deckPdfLoad, exceededLimit, type DeckPdfLimits } from '../export/deckPdf'
import type { Presentation } from '../domain/types'
import { deckPdfRenderer } from './pdf'
import { encodePng } from './pdfParity'
import { RenderBusyError } from './gate'
import { PdfContentError, type PdfPrinter } from './rasterize'

afterEach(closeTestDatabases)

const noFonts = async () => ({ css: '', linkFamilies: [], families: [] })
const printed = { bytes: new Uint8Array([37, 80, 68, 70]), fontsReady: true, warnings: [] }

/** Ett dekk med ett bilde på én side, eller på samme side gjentatt `copies` ganger. */
async function deckWithImage(width: number, height: number, copies = 1) {
  const context = testAgentContext()
  const deck = await newAgentDeck(context, 'Budsjett')
  const image = await agentOperation<{ assetId: string }>(context, 'upload_asset', {
    presentationId: deck.presentationId,
    name: 'bilde.png',
    content: { encoding: 'bytes', data: encodePng(width, height, new Uint8Array(width * height * 3).fill(128)) },
  })
  await agentOperation(context, 'set_zone_asset', {
    presentationId: deck.presentationId,
    slideId: deck.slideId,
    nodeId: deck.rootNodeId,
    assetId: image.assetId,
  })
  const stored = await storedPresentation(context, deck.presentationId)
  const presentation: Presentation = {
    ...stored,
    slides: [
      stored.slides[0],
      ...stored.slides
        .slice(1)
        .flatMap((slide) =>
          slide.id === deck.slideId
            ? Array.from({ length: copies }, (_, index) => (index === 0 ? slide : { ...slide, id: `${slide.id}-${index}` }))
            : [slide],
        ),
    ],
  }
  const reads: string[] = []
  const reader: PreviewAssetReader = {
    getAsset: (id) => {
      reads.push(id)
      return context.repository.getAsset(id)
    },
  }
  return { presentation, reader, reads, context }
}

function render(limits: Partial<DeckPdfLimits>, print: PdfPrinter = vi.fn(async () => printed)) {
  return {
    print,
    render: deckPdfRenderer(print, { fonts: noFonts, limits: { ...SERVER_PDF_LIMITS, ...limits } }),
  }
}

describe('ressursbudsjettet for PDF', () => {
  it('regner hver fil én gang, og bildeareal bare for rasterbilder', () => {
    const refs = [
      { id: 'a', name: 'a', mimeType: 'image/png', byteSize: 100, width: 10, height: 20, isVector: false },
      { id: 'b', name: 'b', mimeType: 'image/svg+xml', byteSize: 50, width: 1000, height: 1000, isVector: true },
    ]
    expect(deckPdfLoad(refs, ['a', 'a', 'b', 'c'])).toEqual({ assetBytes: 150, imagePixels: 200, unknown: ['c'] })
    expect(exceededLimit({ pages: 3, assetBytes: 150, imagePixels: 200, documentBytes: 1 })).toBeNull()
    expect(exceededLimit({ imagePixels: SERVER_PDF_LIMITS.imagePixels + 1 })).toMatch(/bildepunkter/)
  })

  it('avviser for store bilder før filene leses, selv i et dekk med få sider', async () => {
    const { presentation, reader, reads } = await deckWithImage(40, 30)
    const { render: renderPdf, print } = render({ imagePixels: 1000 })
    const outcome = await renderPdf({ presentation, assets: reader })
    expect(outcome).toMatchObject({ ok: false, error: { code: 'PDF_TOO_LARGE' } })
    expect(reads).toEqual([])
    expect(print).not.toHaveBeenCalled()
  })

  it('stopper lesingen når filene er større enn dekket oppgir', async () => {
    const { presentation, reader } = await deckWithImage(40, 30)
    // Oppføringen sier at filen er liten; filen selv er større enn grensen.
    const understated: Presentation = {
      ...presentation,
      assets: presentation.assets.map((ref) => ({ ...ref, byteSize: 1 })),
    }
    const { render: renderPdf, print } = render({ assetBytes: 64 })
    const outcome = await renderPdf({ presentation: understated, assets: reader })
    expect(outcome).toMatchObject({ ok: false, error: { code: 'PDF_TOO_LARGE' } })
    expect(print).not.toHaveBeenCalled()
  })

  it('avviser et dokument som blir for stort, før nettleseren får det', async () => {
    const { presentation, reader } = await deckWithImage(40, 30)
    const { render: renderPdf, print } = render({ documentBytes: 1024 })
    const outcome = await renderPdf({ presentation, assets: reader })
    expect(outcome).toMatchObject({ ok: false, error: { code: 'PDF_TOO_LARGE' } })
    expect(print).not.toHaveBeenCalled()
  })

  it('gir nettleseren grensen for bildeareal, og leverer når alt er innenfor', async () => {
    const { presentation, reader } = await deckWithImage(40, 30)
    const { render: renderPdf, print } = render({})
    const outcome = await renderPdf({ presentation, assets: reader })
    expect(outcome).toMatchObject({ ok: true, value: { pageCount: 2 } })
    expect(vi.mocked(print).mock.calls[0][0].maxImagePixels).toBe(SERVER_PDF_LIMITS.imagePixels)
  })

  it('leser bildestørrelsen fra filen, ikke fra oppføringen, før nettleseren får den', async () => {
    const { presentation, reader } = await deckWithImage(40, 30)
    // Oppføringen sier 1 × 1; filen selv er 40 × 30 = 1200 bildepunkter.
    const understated: Presentation = {
      ...presentation,
      assets: presentation.assets.map((ref) => ({ ...ref, width: 1, height: 1 })),
    }
    const { render: renderPdf, print } = render({ imagePixels: 1000 })
    const outcome = await renderPdf({ presentation: understated, assets: reader })
    expect(outcome).toMatchObject({ ok: false, error: { code: 'PDF_TOO_LARGE' } })
    expect(print).not.toHaveBeenCalled()
  })

  it('skriver ikke ut en fil som ikke kan leses som et bilde', async () => {
    const { presentation, reader } = await deckWithImage(40, 30)
    const truncated: PreviewAssetReader = {
      getAsset: async (id) => {
        const stored = await reader.getAsset(id)
        return stored && { ...stored, blob: stored.blob.slice(0, 60) }
      },
    }
    const { render: renderPdf, print } = render({})
    const outcome = await renderPdf({ presentation, assets: truncated })
    expect(outcome).toMatchObject({ ok: false, error: { code: 'PDF_ASSET_MISSING' } })
    expect(print).not.toHaveBeenCalled()
  })

  it('regner et bilde på mange sider én gang, og bygger det aldri inn i dokumentet', async () => {
    const copies = 40
    const { presentation, reader, reads } = await deckWithImage(120, 80, copies)
    const fileBytes = presentation.assets[0].byteSize
    const { render: renderPdf, print } = render({})
    const outcome = await renderPdf({ presentation, assets: reader })
    expect(outcome).toMatchObject({ ok: true })
    expect(reads).toHaveLength(1)
    const request = vi.mocked(print).mock.calls[0][0]
    // Markupet har en kort adresse der bildet står, og filen følger med én gang.
    expect(request.html).not.toMatch(/data:image\/(png|jpeg|webp|gif)/)
    const path = [...request.files!.keys()][0]
    expect(request.files!.size).toBe(1)
    expect(request.html.split(path).length - 1).toBeGreaterThanOrEqual(copies)
    expect(request.imagePixels).toBe(120 * 80)
    // Dokumentbudsjettet er markupet pluss filen én gang, ikke førti ganger.
    const documentBytes = outcome.ok ? outcome.value.documentBytes : 0
    expect(documentBytes).toBe(Buffer.byteLength(request.html) + fileBytes)
    expect(documentBytes).toBeLessThan(Buffer.byteLength(request.html) + 2 * fileBytes)
  })

  it('svarer «opptatt» når instansens minne er i bruk, og stopper når eksporten avbrytes', async () => {
    const { presentation, reader } = await deckWithImage(40, 30)
    const busy = render({}, async () => {
      throw new RenderBusyError()
    })
    expect(await busy.render({ presentation, assets: reader })).toMatchObject({ ok: false, error: { code: 'PDF_BUSY' } })

    const { render: renderPdf, print } = render({})
    const outcome = await renderPdf({ presentation, assets: reader, signal: AbortSignal.abort() })
    expect(outcome).toMatchObject({ ok: false, error: { code: 'PDF_FAILED' } })
    expect(print).not.toHaveBeenCalled()
  })

  it('leverer aldri en PDF når et bilde ikke kunne vises', async () => {
    const { presentation, reader } = await deckWithImage(40, 30)
    const { render: renderPdf } = render({}, async () => {
      throw new PdfContentError('PDF_ASSET_MISSING', 'Ett bilde i presentasjonen kunne ikke vises.')
    })
    const outcome = await renderPdf({ presentation, assets: reader })
    expect(outcome).toEqual({
      ok: false,
      error: { code: 'PDF_ASSET_MISSING', message: 'Ett bilde i presentasjonen kunne ikke vises.' },
    })
  })
})
