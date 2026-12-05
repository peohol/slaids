// @vitest-environment node
/**
 * PDF-eksporten mot presentasjonsrenderingen: samme sider, ekte tekst.
 *
 * To ting kontrolleres for hver side, og begge må holde:
 *
 *  1. **Innholdet i filen.** Tekst er tekst (tekstobjekter med innebygde fonter
 *     og en `ToUnicode`-tabell, så den kan markeres, kopieres og søkes i),
 *     grafikk er vektorstier, fotografier er bilder, og hver side har slidens
 *     mål. Visuell likhet alene beviser ingenting av dette: et fotografi av en
 *     slide ser også riktig ut.
 *  2. **Utseendet.** Hver PDF-side rasteriseres (bare her, i testen) og
 *     sammenlignes med et skjermbilde av den samme siden fra den vanlige
 *     renderingen. Forskjeller som bare er kantutjevning skilles fra reelle
 *     forskjeller i geometri, linjebryting, størrelse, plassering og farge
 *     (`pdfParity.ts`). Krever `pdftoppm` (Poppler); uten det hoppes bare
 *     denne delen over.
 *
 * Testdekket bygges gjennom Agent Core og dekker skrifttyper og -vekter, tekst
 * tett mot grensen, nøstede soner, kort i alle tre utseender, lister, tabell,
 * hevet og senket skrift med matematiske symboler, SVG og rasterbilder,
 * skygger og avrundede hjørner, referanser, fremdriftslinje, inndelingssider,
 * miniapp og video.
 *
 * Den samme kontrollen kan kjøres mot ekte dekk lokalt; se
 * `docs/PDF_EXPORT.md`: `SLAIDS_PDF_PARITY_DECKS` peker på en JSON-fil med
 * dekk, og `SLAIDS_PDF_PARITY_OUT` på en mappe for rapport og forskjellsbilder.
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import type { Browser } from 'puppeteer-core'
import {
  agentOperation,
  closeTestDatabases,
  newAgentDeck,
  storedPresentation,
  testAgentContext,
  zoneIdsOf,
  type TestDeckContext,
} from '../agent/testDeck'
import type { PreviewAssetReader } from '../agent/preview'
import { deckPages, type DeckPage } from '../domain/pages'
import { migratePresentation } from '../domain/migrations'
import { findContentSlide } from '../domain/presentation'
import { collectLeaves } from '../domain/layout'
import type { AssetRef, CardBody, Presentation, RichNode } from '../domain/types'
import type { StoredAsset } from '../persistence/repository'
import { sharedBrowser, chromiumPdfPrinter, chromiumRasterizer } from './chromium'
import { deckPdfRenderer } from './pdf'
import { compareBitmaps, diffImage, inspectPdf, type DiffRegion, type PageDiff, type PdfStructure } from './pdfParity'
import { decodePng } from './png'
import { previewDocument } from './document'
import { loadPreviewAssets } from './assets'
import { googleFontLoader, previewFontFamilies } from './fonts'
import type { CitationStyle } from '../domain/references'
import { normalizeGradient, type Gradient } from '../domain/gradient'
import { builtInMeshGradients } from '../domain/gradientLibrary'
import { listPresets } from '../domain/mesh/presets'
import { randomlyEditedMesh } from '../domain/mesh/testUtils'
import { normalizeMeshFill, type MeshFill } from '../domain/meshFill'

afterEach(closeTestDatabases)

/** Nettleserstart, fonthenting og et dekk med mange sider tar tid. */
const TIMEOUT_MS = 600_000
/** Enhetspiksler per CSS-piksel i sammenligningen. */
const SCALE = 2
/** 1600 × 900 CSS-piksler er 1200 × 675 punkter (96 px = 72 pt = 1 tomme). */
const PAGE_POINTS: [number, number] = [1200, 675]

const browserProvider = sharedBrowser(process.env as Record<string, string | undefined>)
let opened: Browser | null = null
const browser = async () => (opened = await browserProvider())
afterAll(async () => {
  await opened?.close().catch(() => undefined)
})

const hasPoppler = commandExists('pdftoppm')

describe('PDF-eksporten', () => {
  it(
    'skriver testdekket med ekte tekst, innebygde fonter og vektorer, og ser ut som presentasjonen',
    async () => {
      const context = testAgentContext()
      const presentation = await buildSampleDeck(context)
      const report = await checkDeck('testdekk', presentation, context.repository, 'author-year')

      // Alle sidetyper er med, også miniapp og video (som forsider).
      const kinds = report.pages.map((page) => (page.kind === 'authored-slide' ? page.slide.kind : page.kind))
      expect(kinds).toEqual(expect.arrayContaining(['section', 'content', 'interactive', 'video', 'reference-slide']))
      // Én PDF-side per side i dekket, i slidens mål, uten marger.
      expect(report.structure.pageCount).toBe(report.pages.length)
      for (const size of report.structure.pageSizes) {
        expect(size).toEqual(PAGE_POINTS)
      }
      // Tekst er tekst, med fonter i filen og en tabell tilbake til tegnene.
      expect(report.structure.textObjects).toBeGreaterThan(report.pages.length)
      expect(report.structure.fonts.length).toBeGreaterThan(0)
      expect(report.structure.fonts.every((font) => font.embedded)).toBe(true)
      expect(report.structure.fonts.every((font) => font.toUnicode)).toBe(true)
      // Vektorgrafikk (kort, linjer, SVG) er stier, ikke bilder.
      expect(report.structure.pathPaints).toBeGreaterThan(report.pages.length)
      // Fotografiene er med som bilder, og ingen side er ett stort bilde.
      expect(report.structure.images.length).toBeGreaterThanOrEqual(2)
      expect(report.structure.images.some(isWholePageImage)).toBe(false)

      if (report.text) {
        expect(report.text).toContain('Søkbar tekst i PDF-en')
        expect(report.text).toContain('Ærlig talt, øæå')
      }
      if (report.diffs) {
        // Ingen forskjell består når en kant kan ligge én CSS-piksel unna:
        // det som gjenstår da, er geometri, linjeskift, størrelse eller farge.
        const failing = report.diffs.filter((diff) => diff.beyondOnePixel > 0)
        expect(failing.map(({ page, regions }) => ({ page, regions }))).toEqual([])
        // Og sammenligningen ser faktisk forskjeller: to ulike sider er ulike.
        expect(report.mismatchProbe?.regions.length).toBeGreaterThan(0)
      }
    },
    TIMEOUT_MS,
  )

  it(
    'tegner gradienter som vektorer, likt i PDF-en og presentasjonen (§ 14.1)',
    async () => {
      const context = testAgentContext()
      const presentation = withGradients(await buildSampleDeck(context))
      const report = await checkDeck('gradienter', presentation, context.repository, 'author-year')

      // Gradientene gjør ingen side til et bilde, og teksten er fortsatt tekst.
      expect(report.structure.pageCount).toBe(report.pages.length)
      expect(report.structure.images.some(isWholePageImage)).toBe(false)
      expect(report.structure.textObjects).toBeGreaterThan(report.pages.length)
      if (report.text) expect(report.text).toContain('Søkbar tekst i PDF-en')
      if (report.diffs) {
        const failing = report.diffs.filter((diff) => diff.beyondOnePixel > 0)
        expect(failing.map(({ page, regions }) => ({ page, regions }))).toEqual([])
      }
    },
    TIMEOUT_MS,
  )

  it(
    'tegner mesh-gradienter som bilder bak teksten, likt i PDF-en og presentasjonen (§ 14.2)',
    async () => {
      const context = testAgentContext()
      const presentation = withMeshes(await buildSampleDeck(context))
      const report = await checkDeck('mesh', presentation, context.repository, 'author-year')
      // Fyllet er et bilde, men teksten er fortsatt tekst og resten vektorer.
      expect(report.structure.pageCount).toBe(report.pages.length)
      expect(report.structure.textObjects).toBeGreaterThan(report.pages.length)
      expect(report.structure.pathPaints).toBeGreaterThan(report.pages.length)
      if (report.text) expect(report.text).toContain('Søkbar tekst i PDF-en')
      if (report.diffs) {
        const failing = report.diffs.filter((diff) => diff.beyondOnePixel > 0)
        expect(failing.map(({ page, regions }) => ({ page, regions }))).toEqual([])
      }
    },
    TIMEOUT_MS,
  )

  it(
    'beholder gjennomsiktige og uskarpe kort i PDF-en, med teksten som tekst (§ 14.3)',
    async () => {
      const context = testAgentContext()
      const presentation = withSurfaceEffects(withGradients(await buildSampleDeck(context)))
      const report = await checkDeck('kortflater', presentation, context.repository, 'author-year')
      // Bare flaten bak hvert uskarpe kort blir et bilde; ingen side blir ett stort bilde.
      expect(report.structure.pageCount).toBe(report.pages.length)
      expect(report.structure.images.some(isWholePageImage)).toBe(false)
      expect(report.structure.textObjects).toBeGreaterThan(report.pages.length)
      expect(report.structure.pathPaints).toBeGreaterThan(report.pages.length)
      if (report.text) expect(report.text).toContain('Søkbar tekst i PDF-en')
      if (report.diffs) {
        const failing = report.diffs.filter((diff) => diff.beyondOnePixel > 0)
        expect(failing.map(({ page, regions }) => ({ page, regions }))).toEqual([])
      }
    },
    TIMEOUT_MS,
  )

  const decksFile = process.env.SLAIDS_PDF_PARITY_DECKS
  it.skipIf(!decksFile)(
    'ekte dekk fra en lokal fil (rapport, ingen terskel)',
    async () => {
      const decks = JSON.parse(readFileSync(decksFile!, 'utf8')) as Array<{
        id: string
        title: string
        document: unknown
      }>
      const assetRows = process.env.SLAIDS_PDF_PARITY_ASSETS
        ? (JSON.parse(readFileSync(process.env.SLAIDS_PDF_PARITY_ASSETS, 'utf8')) as Array<{ ref: AssetRef }>)
        : []
      const refs = new Map(assetRows.map((row) => [row.ref.id, row.ref]))
      const summary = []
      const only = process.env.SLAIDS_PDF_PARITY_ONLY?.split(',')
      for (const deck of decks.filter((candidate) => !only || only.includes(candidate.id))) {
        const migrated = migratePresentation(deck.document)
        if (!migrated.ok) throw new Error(`${deck.title}: ${migrated.error.message}`)
        const reader = await standInAssets(migrated.value, refs)
        try {
          const report = await checkDeck(deck.id, migrated.value, reader, 'author-year')
          summary.push({ id: deck.id, title: deck.title, ...summarise(report) })
        } catch (error) {
          // Et dekk over grensene får vanlig PDF i appen; rapporten sier hvorfor.
          summary.push({ id: deck.id, title: deck.title, refused: error instanceof Error ? error.message : String(error) })
        }
      }
      writeReport('sammendrag.json', JSON.stringify(summary, null, 2))
    },
    TIMEOUT_MS * 4,
  )
})

interface DeckReport {
  pages: DeckPage[]
  structure: PdfStructure
  bytes: number
  /** Dokumentet nettleseren skrev ut, med filene innbakt. */
  documentBytes: number
  /** Tekst som en PDF-leser henter ut, når Poppler finnes. */
  text: string | null
  /** Én sammenligning per side, når Poppler finnes. */
  /**
   * `inPictures`: hvor mange av områdene som ligger i et bilde (rasterbilde,
   * SVG eller emoji-glyf tegnet som bilde). Der skalerer PDF-leseren selv, så
   * kantpikslene blir annerledes enn i Chromium uten at noe er flyttet.
   */
  /**
   * `beyondOnePixel`: områder utenfor bilder som består også når en kant kan
   * ligge én hel CSS-piksel unna. Det er avvik i geometri, linjebryting,
   * størrelse, plassering eller farge – ikke kantutjevning.
   */
  diffs: Array<PageDiff & { page: number; kind: string; inPictures: number; beyondOnePixel: number }> | null
  /** Skjermbildet av side 2 mot PDF-siden for side 3, som kontroll av kontrollen. */
  mismatchProbe?: PageDiff
  pdfMs: number
}

/** Skriv ut et dekk, les filen, og sammenlign hver side med skjermbildet. */
async function checkDeck(
  name: string,
  deck: Presentation,
  assets: PreviewAssetReader,
  citationStyle: CitationStyle,
): Promise<DeckReport> {
  const presentation: Presentation = { ...deck, citationStyle }
  const pages = deckPages(presentation)
  // Måling av hva et dekk koster uten grensene, til å sette grensene med.
  const limits = process.env.SLAIDS_PDF_PARITY_NO_LIMITS
    ? { pages: Infinity, assetBytes: Infinity, imagePixels: Infinity, documentBytes: Infinity, backdropSurfaces: Infinity }
    : undefined
  const render = deckPdfRenderer(chromiumPdfPrinter({ browser }), { limits })
  const started = performance.now()
  const outcome = await render({ presentation, assets })
  if (!outcome.ok) throw new Error(`${outcome.error.code}: ${outcome.error.message}`)
  const pdf = outcome.value.bytes
  const pdfMs = performance.now() - started
  expect(outcome.value.fontsReady).toBe(true)
  writeReport(`${name}.pdf`, pdf)

  const structure = inspectPdf(pdf)
  const documentBytes = outcome.value.documentBytes
  if (!hasPoppler || process.env.SLAIDS_PDF_PARITY_PDF_ONLY) {
    return { pages, structure, bytes: pdf.length, documentBytes, text: null, diffs: null, pdfMs }
  }

  const work = mkdtempSync(join(tmpdir(), 'slaids-pdf-'))
  try {
    writeFileSync(join(work, 'deck.pdf'), pdf)
    const text = execFileSync('pdftotext', ['-enc', 'UTF-8', join(work, 'deck.pdf'), '-'], {
      encoding: 'utf8',
    })
    // 96 dpi er én PDF-piksel per CSS-piksel; SCALE ganger det gir skjermbildets tetthet.
    execFileSync('pdftoppm', ['-scale-to-x', String(1600 * SCALE), '-scale-to-y', String(900 * SCALE), '-png', join(work, 'deck.pdf'), join(work, 'page')])
    const rasters = readdirSync(work)
      .filter((file) => file.startsWith('page'))
      .sort((first, second) => pageNumberOf(first) - pageNumberOf(second))

    // Skjermbildet tegnes med appens vanlige (variable) fonter, slik brukeren
    // ser dekket. Det er derfor en ekte sammenligning også av fontfilene.
    const rasterize = chromiumRasterizer({ browser })
    const fonts = await googleFontLoader()(previewFontFamilies(presentation.theme))
    const diffs: NonNullable<DeckReport['diffs']> = []
    let firstScreen: ReturnType<typeof decodePng> | null = null
    let mismatchProbe: PageDiff | undefined
    for (const [index, page] of pages.entries()) {
      const pageAssets = await loadPreviewAssets(page, presentation.theme, assets)
      const document = previewDocument({ presentation, page, assets: pageAssets.source, fonts })
      const shot = await rasterize({ ...document, scale: SCALE })
      expect(shot.fontsReady).toBe(true)
      const screen = decodePng(shot.bytes)
      const pictures = await pictureBoxes(document.html)
      const printed = decodePng(new Uint8Array(readFileSync(join(work, rasters[index]))))
      const diff = compareBitmaps(screen, printed, { scale: SCALE })
      if (index === 1) firstScreen = screen
      if (index === 2 && firstScreen) mismatchProbe = compareBitmaps(firstScreen, printed, { scale: SCALE })
      const loose = compareBitmaps(screen, printed, { scale: SCALE, radius: 1 })
      diffs.push({
        ...diff,
        beyondOnePixel: loose.regions.filter((region) => !insideAny(region, pictures)).length,
        page: index + 1,
        kind: page.kind === 'qr' ? 'qr' : page.kind === 'authored-slide' ? page.slide.kind : page.kind,
        inPictures: diff.regions.filter((region) => insideAny(region, pictures)).length,
      })
      if (diff.regions.length > 0 || process.env.SLAIDS_PDF_PARITY_ALL_IMAGES) {
        writeReport(`${name}-side-${index + 1}.png`, diffImage(screen, printed, diff))
      }
    }
    writeReport(`${name}.json`, JSON.stringify({ name, ...summarise({ pages, structure, bytes: pdf.length, documentBytes, text, diffs, pdfMs }) }, null, 2))
    return { pages, structure, bytes: pdf.length, documentBytes, text, diffs, mismatchProbe, pdfMs }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function summarise(report: DeckReport) {
  return {
    pages: report.pages.length,
    pdfBytes: report.bytes,
    documentBytes: report.documentBytes,
    pdfSeconds: Math.round(report.pdfMs / 100) / 10,
    fonts: report.structure.fonts.map((font) => `${font.baseFont} (${font.subtype}${font.embedded ? ', innebygd' : ''})`),
    textObjects: report.structure.textObjects,
    pathPaints: report.structure.pathPaints,
    images: report.structure.images.length,
    wholePageImages: report.structure.images.filter(isWholePageImage).length,
    textCharacters: report.text?.replace(/\s+/g, '').length ?? null,
    diffs: report.diffs?.map((diff) => ({
      page: diff.page,
      kind: diff.kind,
      differingPercent: round(diff.differingRatio * 100),
      unexplainedPercent: round(diff.unexplainedRatio * 100),
      regionsInPictures: diff.inPictures,
      regionsBeyondOnePixel: diff.beyondOnePixel,
      regions: diff.regions,
    })),
  }
}

/** Bildeboksene på en side, i slidens koordinater. */
async function pictureBoxes(html: string): Promise<DiffRegion[]> {
  const tab = await (await browser()).newPage()
  try {
    await tab.setViewport({ width: 1600, height: 900 })
    await tab.setContent(html, { waitUntil: 'load' })
    return await tab.$$eval('img', (images) =>
      images.map((image) => {
        const rect = image.getBoundingClientRect()
        return { x: rect.left, y: rect.top, width: rect.width, height: rect.height, pixels: 0 }
      }),
    )
  } finally {
    await tab.close()
  }
}

/** Om minst halvparten av området ligger i en av boksene. */
function insideAny(region: DiffRegion, boxes: DiffRegion[]): boolean {
  return boxes.some((box) => {
    const width = Math.min(region.x + region.width, box.x + box.width) - Math.max(region.x, box.x)
    const height = Math.min(region.y + region.height, box.y + box.height) - Math.max(region.y, box.y)
    return width > 0 && height > 0 && width * height >= (region.width * region.height) / 2
  })
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

/**
 * Et fargebilde som dekker hele siden, er tegnet av en rasteriserende eksport.
 * Gråtonebilder er Chromiums masker for skygger og teller ikke.
 */
function isWholePageImage(image: { width: number; height: number; colorSpace: string }): boolean {
  return image.colorSpace !== 'DeviceGray' && image.width >= 1600 && Math.abs(image.width / image.height - 16 / 9) < 0.01
}

function pageNumberOf(file: string): number {
  return Number(/(\d+)\.png$/.exec(file)?.[1] ?? 0)
}

function writeReport(file: string, content: string | Uint8Array): void {
  const out = process.env.SLAIDS_PDF_PARITY_OUT
  if (!out) return
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, file), content)
}

function commandExists(command: string): boolean {
  try {
    execFileSync(command, ['-v'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/* ------------------------------------------------------------------ *
 * Filer
 * ------------------------------------------------------------------ */

/**
 * En SVG med det som ofte skiller vektor fra raster i en PDF: gradient,
 * gjennomsiktighet, tekst, stiplede streker, klipping og en skyggefilter.
 */
function richSvg(width: number, height: number, label: string): string {
  const w = Math.round(width)
  const h = Math.round(height)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0ea5e9"/><stop offset="1" stop-color="#a855f7"/></linearGradient>
<clipPath id="c"><circle cx="${w * 0.7}" cy="${h * 0.5}" r="${Math.min(w, h) * 0.35}"/></clipPath>
<filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="4" dy="6" stdDeviation="5" flood-opacity="0.35"/></filter>
</defs>
<rect x="${w * 0.04}" y="${h * 0.06}" width="${w * 0.5}" height="${h * 0.6}" rx="${h * 0.06}" fill="url(#g)" filter="url(#s)"/>
<g clip-path="url(#c)"><rect width="${w}" height="${h}" fill="#f97316" opacity="0.6"/><path d="M0 ${h} L${w} 0" stroke="#111827" stroke-width="${h * 0.05}"/></g>
<path d="M${w * 0.05} ${h * 0.9} C ${w * 0.3} ${h * 0.6}, ${w * 0.6} ${h}, ${w * 0.95} ${h * 0.75}" fill="none" stroke="#16a34a" stroke-width="${Math.max(2, h * 0.02)}" stroke-dasharray="${h * 0.04} ${h * 0.02}"/>
<text x="${w * 0.06}" y="${h * 0.8}" font-family="sans-serif" font-size="${h * 0.09}" fill="#111827">${label}</text>
</svg>`
}

/** Et fotografilignende rasterbilde (myke overganger og støy), tegnet av Chromium. */
async function rasterImage(mimeType: string, width: number, height: number, seed: number): Promise<Uint8Array> {
  const tab = await (await browser()).newPage()
  try {
    const dataUrl = await tab.evaluate(
      (type: string, w: number, h: number, s: number) => {
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')!
        const gradient = ctx.createLinearGradient(0, 0, w, h)
        gradient.addColorStop(0, `hsl(${(s * 47) % 360} 70% 55%)`)
        gradient.addColorStop(1, `hsl(${(s * 47 + 140) % 360} 60% 35%)`)
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, w, h)
        let state = s + 1
        const random = () => ((state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
        for (let i = 0; i < 60; i += 1) {
          ctx.fillStyle = `hsla(${random() * 360} 80% 70% / 0.35)`
          ctx.beginPath()
          ctx.arc(random() * w, random() * h, (random() * Math.min(w, h)) / 4, 0, Math.PI * 2)
          ctx.fill()
        }
        const pixels = ctx.getImageData(0, 0, w, h)
        for (let i = 0; i < pixels.data.length; i += 4) {
          const noise = (random() - 0.5) * 30
          pixels.data[i] += noise
          pixels.data[i + 1] += noise
          pixels.data[i + 2] += noise
        }
        ctx.putImageData(pixels, 0, 0)
        return canvas.toDataURL(type, 0.85)
      },
      mimeType,
      Math.max(1, Math.round(width)),
      Math.max(1, Math.round(height)),
      seed,
    )
    return new Uint8Array(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'))
  } finally {
    await tab.close()
  }
}

/**
 * Stedfortredere for filene i et ekte dekk: samme mål og filtype, så layouten
 * blir den samme, men uten å hente brukerens filer. Ekte SVG-er erstattes av
 * en SVG med det som er vanskeligst for en PDF (se `richSvg`).
 */
async function standInAssets(presentation: Presentation, refs: ReadonlyMap<string, AssetRef>): Promise<PreviewAssetReader> {
  const cache = new Map<string, StoredAsset | null>()
  let seed = 0
  return {
    async getAsset(id) {
      if (cache.has(id)) return cache.get(id)!
      const ref = refs.get(id) ?? presentationAssetRef(presentation, id)
      if (!ref) {
        cache.set(id, null)
        return null
      }
      const width = Math.min(ref.width ?? 800, 2400)
      const height = Math.min(ref.height ?? 600, 2400)
      const bytes =
        ref.mimeType === 'image/svg+xml'
          ? new TextEncoder().encode(richSvg(width, height, ref.name.slice(0, 24).replace(/[<&]/g, '')))
          : await rasterImage(ref.mimeType, width, height, (seed += 1))
      const stored = { ref, blob: new Blob([bytes as BlobPart], { type: ref.mimeType }) }
      cache.set(id, stored)
      return stored
    },
  }
}

function presentationAssetRef(presentation: Presentation, id: string): AssetRef | null {
  const assets = (presentation as unknown as { assets?: AssetRef[] | Record<string, AssetRef> }).assets
  if (!assets) return null
  if (Array.isArray(assets)) return assets.find((asset) => asset.id === id) ?? null
  return assets[id] ?? null
}

/* ------------------------------------------------------------------ *
 * Testdekket
 * ------------------------------------------------------------------ */

function gradientOf(input: unknown): Gradient {
  const result = normalizeGradient(input)
  if (!result.ok) throw new Error(result.message)
  return result.value
}

/**
 * Testdekket med gjennomsiktige og uskarpe kort (§ 14.3): temaet gjør alle
 * kortflater halvgjennomsiktige og uskarpe, og annethvert kort med tittel har
 * egne valg – usynlig innhold og en heldekkende tittel – så både arv og
 * overstyring er med.
 */
function withSurfaceEffects(presentation: Presentation): Presentation {
  let titled = 0
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk)
    if (typeof value !== 'object' || value === null) return value
    const node = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, walk(inner)])) as Record<string, unknown>
    if (node.kind === 'titled-card' && titled++ % 2 === 0) {
      node.surfaceEffects = { card: { opacity: 0, blur: 16 }, cardTitle: { opacity: 1 } }
    }
    return node
  }
  const walked = walk(presentation) as Presentation
  return {
    ...walked,
    theme: { ...walked.theme, cardEffects: { ...walked.theme.cardEffects, card: { opacity: 0.6, blur: 12, brightness: 1 }, cardTitle: { opacity: 0.75, blur: 8, brightness: 1 } } },
  }
}

/**
 * Testdekket med gradienter i hvert fyllfelt: begge typer, alle tre
 * proporsjonsvalg, intervaller, skarpe overganger og forskjøvne midtpunkter.
 * Settes rett i dokumentet, i den lagrede formen.
 */
function withGradients(presentation: Presentation): Presentation {
  const backgrounds = [
    gradientOf({
      type: 'linear',
      angle: 135,
      stops: [{ color: '#0f2027' }, { color: '#1e3a8a', start: 40, end: 50 }, { color: '#0e7490' }],
      midpoints: [30, 70],
    }),
    gradientOf({ type: 'radial', center: { x: 20, y: 80 }, aspectRatio: 1, stops: [{ color: '#4c1d95' }, { color: '#0b1120' }] }),
  ]
  const accent = gradientOf({
    type: 'radial',
    center: { x: 30, y: 40 },
    aspectRatio: 1,
    stops: [
      { color: '#ea580c', start: 0, end: 10 },
      { color: '#7c2d12', start: 60, end: 100 },
    ],
    midpoints: [35],
  })
  const card = gradientOf({
    type: 'linear',
    angle: 20,
    aspectRatio: 3,
    stops: [
      { color: '#f0f9ff', start: 0, end: 30 },
      { color: '#e0f2fe', start: 30, end: 55 },
      { color: '#bae6fd', start: 80, end: 100 },
    ],
    midpoints: [50, 20],
  })
  const header = gradientOf({ type: 'linear', angle: 90, aspectRatio: 0.5, stops: [{ color: '#14532d' }, { color: '#166534' }] })
  const caption = gradientOf({ type: 'radial', stops: [{ color: '#1d4ed8' }, { color: '#312e81' }] })
  const heading = gradientOf({ type: 'linear', angle: 0, stops: [{ color: '#581c87' }, { color: '#3b0764' }] })
  let sections = 0
  let headers = 0
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk)
    if (typeof value !== 'object' || value === null) return value
    const node = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, walk(inner)])) as Record<string, unknown>
    if (node.kind === 'section') {
      node.backgroundColor = backgrounds[sections++ % backgrounds.length]
      node.accentColor = accent
    }
    if (node.kind === 'untitled-card') node.backgroundColor = card
    if ((node.kind === 'titled-card' || node.kind === 'titled-image-card') && headers++ % 2 === 0) node.headerColor = header
    if (node.caption && typeof node.caption === 'object') node.caption = { ...(node.caption as object), color: caption }
    if (node.type === 'heading' && headers % 2 === 0) node.attrs = { ...(node.attrs as object), color: heading }
    return node
  }
  return walk(presentation) as Presentation
}

/**
 * Testdekket med mesh-gradienter i hvert fyllfelt: alle tre proporsjonsvalg,
 * statiske og animerte (som stillbilde), jevne og dratte rutenett, myk og
 * lineær blanding, og gjennomsiktighet i bildetekstene.
 */
function withMeshes(presentation: Presentation): Presentation {
  const presets = builtInMeshGradients().map((entry) => entry.gradient as MeshFill)
  const mesh = (input: unknown) => {
    const result = normalizeMeshFill(input)
    if (!result.ok) throw new Error(result.message)
    return result.value
  }
  const animated = listPresets().find((entry) => entry.id === 'aurora')!.document
  const backgrounds = [presets[3], mesh({ ...presets[1], aspectRatio: 1 })]
  const accent = mesh({ type: 'mesh', mesh: animated.mesh, animation: animated.animation, aspectRatio: 5 })
  const card = mesh({ ...presets[0], aspectRatio: 3 })
  const header = mesh({ ...presets[5], mesh: { ...presets[5].mesh, interpolation: 'linear' } })
  const caption = presets[4]
  const heading = mesh({ type: 'mesh', mesh: randomlyEditedMesh(4, 4, 9), aspectRatio: 0.5 })
  let sections = 0
  let headers = 0
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk)
    if (typeof value !== 'object' || value === null) return value
    const node = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, walk(inner)])) as Record<string, unknown>
    if (node.kind === 'section') {
      node.backgroundColor = backgrounds[sections++ % backgrounds.length]
      node.accentColor = accent
    }
    if (node.kind === 'untitled-card') node.backgroundColor = card
    if ((node.kind === 'titled-card' || node.kind === 'titled-image-card') && headers++ % 2 === 0) node.headerColor = header
    if (node.caption && typeof node.caption === 'object') node.caption = { ...(node.caption as object), color: caption }
    if (node.type === 'heading' && headers % 2 === 0) node.attrs = { ...(node.attrs as object), color: heading }
    return node
  }
  return walk(presentation) as Presentation
}

const text = (value: string, marks: { bold?: boolean; italic?: boolean } = {}) => ({ text: value, ...marks })

async function buildSampleDeck(context: TestDeckContext): Promise<Presentation> {
  const deck = await newAgentDeck(context, 'PDF-prøve')
  const id = deck.presentationId
  const op = <T,>(name: string, input: Record<string, unknown>) =>
    agentOperation<T>(context, name, { presentationId: id, ...input })

  // En skarp, farget skygge forskjøvet begge veier (§ 15.6 C): PDF-en skal tegne
  // temaets skygge, ikke standardskyggen, og like skarpt som skjermen.
  await op('set_theme', {
    fonts: { base: 'quicksand', body: 'atkinson' },
    boxShadows: true,
    boxShadow: { blur: 0, spread: 2, offsetX: -8, offsetY: 10, color: '#203a5c', opacity: 0.6 },
  })
  const reference = await op<{ reference: { id: string } }>('add_reference', {
    title: 'Om søkbare PDF-filer',
    authors: 'Nordmann, K., Hansen, P.',
    year: '2024',
    url: 'https://example.org/pdf',
  })
  const svg = await op<{ assetId: string }>('create_svg_asset', { name: 'figur.svg', svgMarkup: richSvg(800, 450, 'Vektor') })
  const jpeg = await op<{ assetId: string }>('upload_asset', {
    name: 'foto.jpg',
    content: { encoding: 'bytes', data: await rasterImage('image/jpeg', 1200, 800, 3) },
  })
  const png = await op<{ assetId: string }>('upload_asset', {
    name: 'skjerm.png',
    content: { encoding: 'bytes', data: await rasterImage('image/png', 640, 640, 5) },
  })

  // Slide 1: nøstede soner, kort med tittel, liste, sitat, referanse og tekst tett mot grensen.
  await op('set_slide_title', { slideId: deck.slideId, spans: [text('Søkbar tekst i PDF-en')] })
  const columns = await op<{ childNodeIds: string[] }>('split_zone', {
    slideId: deck.slideId, nodeId: deck.rootNodeId, axis: 'x', weights: [3, 2],
  })
  const right = await op<{ childNodeIds: string[] }>('split_zone', {
    slideId: deck.slideId, nodeId: columns.childNodeIds[1], axis: 'y', weights: [1, 1],
  })
  await op('set_zone_card', { slideId: deck.slideId, nodeId: columns.childNodeIds[0], kind: 'titled-card', title: [text('Kort med tittel')] })
  await op('set_zone_text', {
    slideId: deck.slideId,
    nodeId: columns.childNodeIds[0],
    blocks: [
      { type: 'accent', spans: [text('Ærlig talt, øæå', { bold: true })] },
      { type: 'paragraph', spans: [text('Vanlig, '), text('halvfet', { bold: true }), text(' og '), text('kursiv', { italic: true }), text(' tekst med en henvisning '), { citation: [reference.reference.id] }] },
      { type: 'bullets', items: [[text('Første punkt i en punktliste')], [text('Andre punkt, som er lenger og derfor brytes over flere linjer i kortet')]] },
      { type: 'numbered', items: [[text('Nummerert')], [text('Liste')]] },
      { type: 'quote', spans: [text('Et sitat med eget gåseøye.')] },
    ],
  })
  await op('set_zone_asset', { slideId: deck.slideId, nodeId: right.childNodeIds[0], assetId: jpeg.assetId })
  await op('set_zone_card', { slideId: deck.slideId, nodeId: right.childNodeIds[1], kind: 'untitled-card' })
  await fillToLimit(context, id, deck.slideId, right.childNodeIds[1])

  // Slide 2: tre kort med tittel i ulike utseender kan ikke stå i samme dekk,
  // så denne siden har SVG, et innfelt bilde, tabell og formler.
  const second = await op<{ slideId: string }>('add_slide', { title: 'Vektor, tabell og formler' })
  const [secondRoot] = await zoneIdsOf(context, id, second.slideId)
  const grid = await op<{ childNodeIds: string[] }>('split_zone', {
    slideId: second.slideId, nodeId: secondRoot, axis: 'x', weights: [1, 1, 1],
  })
  await op('set_zone_asset', { slideId: second.slideId, nodeId: grid.childNodeIds[0], assetId: svg.assetId })
  await op('set_zone_card', { slideId: second.slideId, nodeId: grid.childNodeIds[1], kind: 'titled-card', title: [text('Tabell')] })
  await op('set_zone_text', {
    slideId: second.slideId,
    nodeId: grid.childNodeIds[1],
    blocks: [{ type: 'paragraph', spans: [text('Plassholder')] }],
  })
  await op('set_zone_text', {
    slideId: second.slideId,
    nodeId: grid.childNodeIds[2],
    blocks: [
      { type: 'paragraph', spans: [text('Plassholder')] },
      { type: 'image', assetId: png.assetId, widthPercent: 60 },
    ],
  })

  // En inndeling midt i dekket, en miniapp og en video.
  await op('add_section', { title: 'Andre del', subtitle: 'Inndelingsside med egne farger' })
  await op('add_interactive_slide', {
    name: 'Kalkulator',
    fileName: 'kalkulator.html',
    html: '<!doctype html><html><body><p>Miniappen kjøres aldri i PDF-en.</p></body></html>',
  })
  await op('add_video_slide', { link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })

  const presentation = await storedPresentation(context, id)
  return withTableAndFormulas(presentation, second.slideId, grid.childNodeIds[1], grid.childNodeIds[2])
}

/** Fyll et kort med tekst til like før den ikke lenger får plass. */
async function fillToLimit(context: TestDeckContext, presentationId: string, slideId: string, nodeId: string): Promise<void> {
  const sentence = 'Tekst tett mot grensen for plassen i kortet. '
  let count = 1
  let accepted = 0
  while (count < 200) {
    const blocks = [{ type: 'paragraph', spans: [text(sentence.repeat(count).trim())] }]
    try {
      await agentOperation(context, 'set_zone_text', { presentationId, slideId, nodeId, blocks })
      accepted = count
      count += 1
    } catch {
      break
    }
  }
  expect(accepted).toBeGreaterThan(1)
}

/**
 * Tabell og formler skrives rett inn i det lagrede dokumentet. Agent-API-et
 * tilbyr dem ikke, men editoren gjør det, og PDF-en må tegne dem.
 */
function withTableAndFormulas(presentation: Presentation, slideId: string, tableZone: string, formulaZone: string): Presentation {
  const slide = findContentSlide(presentation, slideId)
  if (!slide) throw new Error('Fant ikke sliden.')
  const cell = (value: string, header = false): RichNode => ({
    type: header ? 'tableHeader' : 'tableCell',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
  })
  const row = (cells: RichNode[]): RichNode => ({ type: 'tableRow', content: cells })
  const table: RichNode = {
    type: 'table',
    content: [
      row([cell('Stoff', true), cell('t½', true), cell('Dose', true)]),
      row([cell('Koffein'), cell('5 t'), cell('100 mg')]),
      row([cell('Nikotin'), cell('2 t'), cell('1 mg')]),
    ],
  }
  const formula: RichNode = {
    type: 'paragraph',
    content: [
      { type: 'text', text: 'E = mc' },
      { type: 'text', text: '2', marks: [{ type: 'superscript' }] },
      { type: 'text', text: ', H' },
      { type: 'text', text: '2', marks: [{ type: 'subscript' }] },
      { type: 'text', text: 'O, ∑ xᵢ ≤ √n ± ∫ f(x) dx → ∞' },
    ],
  }
  for (const leaf of collectLeaves(slide.root)) {
    const body = leaf.content && 'body' in leaf.content ? (leaf.content.body as CardBody) : null
    if (!body) continue
    const doc = body.subfields[0].doc
    if (leaf.id === tableZone) doc.content = [table]
    if (leaf.id === formulaZone) doc.content = [formula, ...(doc.content ?? []).slice(1)]
  }
  return presentation
}
