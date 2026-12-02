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
import { deckPages } from '../domain/pages'
import { RenderBusyError, renderGate } from './gate'
import { enableMeshFillsTrial } from '../domain/fill'
import { builtInMeshGradients } from '../domain/gradientLibrary'
import { MESH_RASTER_SIDE } from '../domain/meshRaster'
import type { MeshFill } from '../domain/meshFill'
import { slidePreviewRenderer } from './preview'
import { PdfContentError, type PdfPrinter } from './rasterize'

afterEach(closeTestDatabases)

const noFonts = async () => ({ css: '', linkFamilies: [], families: [] })

/** Et løfte og funksjonen som innfrir det. */
function held<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}

/** Et SVG-bilde med et rasterbilde innebygd, vist i 10 × 10. */
function svgWithRaster(width: number, height: number): Uint8Array {
  const png = Buffer.from(encodePng(width, height, new Uint8Array(width * height * 3).fill(60))).toString('base64')
  return new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="data:image/png;base64,${png}" width="10" height="10"/></svg>`,
  )
}
const printedPdf = { bytes: new Uint8Array([37, 80, 68, 70]), fontsReady: true, warnings: [] }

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
  return { presentation, reader, reads, context, deck }
}

function render(limits: Partial<DeckPdfLimits>, print: PdfPrinter = vi.fn(async () => printedPdf)) {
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

    // Avbrutt mens filene hentes: ingen flere filer, ingen utskrift.
    const stop = new AbortController()
    const reads: string[] = []
    const stopping: PreviewAssetReader = {
      getAsset: (id) => {
        reads.push(id)
        stop.abort()
        return reader.getAsset(id)
      },
    }
    expect(await renderPdf({ presentation, assets: stopping, signal: stop.signal })).toMatchObject({
      ok: false,
      error: { code: 'PDF_FAILED' },
    })
    expect(reads).toHaveLength(1)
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

  it('teller hver variant av mesh-bildene: samme fyll heldekkende og i en bildetekst er to bilder', async () => {
    enableMeshFillsTrial()
    try {
      const { reader, reads, context, deck } = await deckWithImage(40, 30)
      await agentOperation(context, 'set_image_caption', {
        presentationId: deck.presentationId,
        slideId: deck.slideId,
        nodeId: deck.rootNodeId,
        spans: [{ text: 'Bildetekst' }],
        color: '#123456',
      })
      const mesh = builtInMeshGradients()[2].gradient
      const stored = await storedPresentation(context, deck.presentationId)
      // Forsiden heldekkende og bildeteksten (med gjennomsiktighet) med det samme fyllet.
      const withMesh = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(withMesh)
        if (typeof value !== 'object' || value === null) return value
        const node = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, withMesh(inner)]))
        if (node.caption && typeof node.caption === 'object') node.caption = { ...node.caption, color: mesh }
        return node
      }
      const [front, ...rest] = withMesh(stored.slides) as Presentation['slides']
      const presentation = { ...stored, slides: [{ ...front, backgroundColor: mesh }, ...rest] } as Presentation
      const variant = MESH_RASTER_SIDE * MESH_RASTER_SIDE
      const exact = 40 * 30 + 2 * variant

      // Én over: avvist før nettleseren får den, og før filene leses.
      const tooLarge = render({ imagePixels: exact - 1 })
      expect(await tooLarge.render({ presentation, assets: reader })).toMatchObject({
        ok: false,
        error: { code: 'PDF_TOO_LARGE' },
      })
      expect(tooLarge.print).not.toHaveBeenCalled()
      expect(reads).toEqual([])

      const fine = render({ imagePixels: exact })
      expect(await fine.render({ presentation, assets: reader })).toMatchObject({ ok: true })
      const request = vi.mocked(fine.print).mock.calls[0][0]
      // Nettleseren får hele grensen og teller bakgrunnsbildene selv.
      expect(request.maxImagePixels).toBe(exact)
      expect(new Set(request.html.match(/data:image\/png;base64,[A-Za-z0-9+/=]+/g)).size).toBe(2)
    } finally {
      enableMeshFillsTrial(false)
    }
  })

  it('regner to fyll som gir det samme bildet, som ett, allerede i den tidlige kontrollen', async () => {
    enableMeshFillsTrial()
    try {
      const { presentation: stored, reader } = await deckWithImage(40, 30)
      const own = builtInMeshGradients()[1].gradient as MeshFill
      // Objektets proporsjoner og kvadratisk: to definisjoner, ett kvadratisk bilde.
      const square = { ...own, aspectRatio: 1 }
      const [front, ...rest] = stored.slides
      const presentation = {
        ...stored,
        slides: [{ ...front, backgroundColor: own }, { ...front, id: `${front.id}-2`, backgroundColor: square }, ...rest],
      } as Presentation
      const exact = 40 * 30 + MESH_RASTER_SIDE * MESH_RASTER_SIDE
      const fine = render({ imagePixels: exact })
      expect(await fine.render({ presentation, assets: reader })).toMatchObject({ ok: true })
      const request = vi.mocked(fine.print).mock.calls[0][0]
      expect(new Set(request.html.match(/data:image\/png;base64,[A-Za-z0-9+/=]+/g)).size).toBe(1)
      const tooLarge = render({ imagePixels: exact - 1 })
      expect(await tooLarge.render({ presentation, assets: reader })).toMatchObject({ ok: false, error: { code: 'PDF_TOO_LARGE' } })
      expect(tooLarge.print).not.toHaveBeenCalled()
    } finally {
      enableMeshFillsTrial(false)
    }
  })

  it('teller rasterbilder inne i en SVG med i bildearealet, og beholder vanlige vektorfigurer', async () => {
    const { presentation, reader } = await deckWithImage(40, 30)
    const withSvg = (bytes: Uint8Array): PreviewAssetReader => ({
      getAsset: async (id) => {
        const stored = await reader.getAsset(id)
        return stored && { ...stored, blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/svg+xml" }) }
      },
    })
    // Oppføringen sier vektor, som for enhver SVG.
    const svgDeck: Presentation = {
      ...presentation,
      assets: presentation.assets.map((ref) => ({ ...ref, mimeType: 'image/svg+xml', isVector: true })),
    }
    // Et innebygd bilde på 40 × 30 = 1200 bildepunkter er over grensen på 1000.
    const tooLarge = render({ imagePixels: 1000 })
    expect(await tooLarge.render({ presentation: svgDeck, assets: withSvg(svgWithRaster(40, 30)) })).toMatchObject({
      ok: false,
      error: { code: 'PDF_TOO_LARGE' },
    })
    expect(tooLarge.print).not.toHaveBeenCalled()

    const plain = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')
    for (const bytes of [plain, svgWithRaster(20, 20)]) {
      const fine = render({ imagePixels: 1000 })
      expect(await fine.render({ presentation: svgDeck, assets: withSvg(bytes) })).toMatchObject({ ok: true })
    }
  })
})

describe('PDF og forhåndsvisninger i samme instans', () => {
  /** Et dekk, en PDF-renderer og en preview-renderer som deler én plass i nettleseren. */
  async function shared(waiting: number, draw: () => Promise<void> = async () => {}) {
    const { presentation, reader, reads } = await deckWithImage(40, 30)
    const gate = renderGate({ previews: 2, waiting })
    const printing = held<void>()
    const printed = held<Awaited<ReturnType<PdfPrinter>>>()
    const print: PdfPrinter = async () => {
      printing.resolve()
      return printed.promise
    }
    const pdf = deckPdfRenderer(print, { fonts: noFonts, gate })
    const rasterized: string[] = []
    const preview = slidePreviewRenderer(
      async () => {
        rasterized.push('preview')
        await draw()
        return { bytes: new Uint8Array([1]), width: 1, height: 1, fontsReady: true, warnings: [] }
      },
      { fonts: noFonts, gate },
    )
    const page = deckPages(presentation)[1]
    const previewNow = () => preview({ presentation, page, scale: 0.25, assets: reader })
    return { presentation, reader, reads, pdf, previewNow, printing, printed, rasterized }
  }

  it('lar ingen forhåndsvisning hente filer eller bygge dokument mens en PDF pågår', async () => {
    const { presentation, reader, reads, pdf, previewNow, printing, printed, rasterized } = await shared(3)
    const exporting = pdf({ presentation, assets: reader })
    await printing.promise
    expect(reads).toHaveLength(1)

    const previews = Array.from({ length: 5 }, previewNow)
    // Bare køen venter; de to som ikke får plass i den, avvises straks.
    const answers: Array<unknown> = previews.map(() => null)
    previews.forEach((answer, index) => void answer.then((value) => (answers[index] = value)))
    await new Promise((resolve) => setTimeout(resolve, 20))
    const refused = answers.filter((answer) => answer !== null)
    expect(refused).toHaveLength(2)
    expect(refused).toEqual(refused.map(() => expect.objectContaining({ ok: false, error: expect.objectContaining({ code: 'PREVIEW_FAILED' }) })))
    expect(reads).toHaveLength(1)
    expect(rasterized).toEqual([])

    printed.resolve(printedPdf)
    expect(await exporting).toMatchObject({ ok: true })
    const done = await Promise.all(previews)
    expect(done.filter((answer) => answer.ok)).toHaveLength(3)
    expect(reads).toHaveLength(4)
  })

  it('starter ikke en PDF før forhåndsvisningene er ferdige, og henter ingen filer mens den venter', async () => {
    const drawing = held<void>()
    const { presentation, reader, reads, pdf, previewNow, printing } = await shared(3, () => drawing.promise)
    const previewing = previewNow()
    await vi.waitFor(() => expect(reads).toHaveLength(1))

    const exporting = pdf({ presentation, assets: reader })
    await new Promise((resolve) => setTimeout(resolve, 20))
    // PDF-en venter på plass, og har ikke hentet noen fil.
    expect(reads).toHaveLength(1)

    drawing.resolve()
    expect(await previewing).toMatchObject({ ok: true })
    await printing.promise
    expect(reads).toHaveLength(2)
    void exporting
  })
})
