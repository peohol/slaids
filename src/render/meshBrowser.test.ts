// @vitest-environment node
/**
 * Stillbildene av mesh-gradientene slik appen lager dem, i en ekte Chromium
 * (§ 14.2): den delte WebGL-tegneren → `readPixels` → PNG → `blob:`-adresse,
 * mot programvaretegneren; reservene når GPU-en mangler eller mistes; og at en
 * utlevert adresse virker så lenge noe viser den, også når hurtiglageret går
 * over begge grensene, og kan fotograferes slik den lokale PDF-eksporten gjør.
 *
 * Modulene bygges fra `src/ui/mesh/browserHarness.ts` og lastes i siden, så
 * det er appens egen kode som kjører, ikke en kopi.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Browser, Page } from 'puppeteer-core'
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { createMesh } from '../domain/mesh/model'
import { randomlyEditedMesh } from '../domain/mesh/testUtils'
import { normalizeMeshFill, type MeshFill } from '../domain/meshFill'
import type * as Harness from '../ui/mesh/browserHarness'
import { sharedBrowser } from './chromium'

/** Modulene slik `browserHarness.ts` legger dem på siden. */
type HarnessWindow = { meshHarness: typeof Harness }

const browserProvider = sharedBrowser(process.env as Record<string, string | undefined>)
let opened: Browser | null = null
let harness = ''
const TIMEOUT_MS = 180_000
const ORIGIN = 'https://mesh-harness.test/'

beforeAll(async () => {
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('../ui/mesh/browserHarness.ts', import.meta.url)),
        formats: ['iife'],
        name: 'meshHarness',
      },
    },
  })
  const output = (Array.isArray(built) ? built[0] : built) as { output: Array<{ code?: string }> }
  harness = output.output[0].code ?? ''
}, TIMEOUT_MS)

afterAll(async () => {
  await opened?.close().catch(() => undefined)
})

/** En side på en vanlig adresse (så `blob:`-adressene har en opprinnelse), med modulene lastet. */
async function harnessPage(): Promise<Page> {
  opened ??= await browserProvider()
  const page = await opened.newPage()
  await page.setRequestInterception(true)
  page.on('request', (request) =>
    request.url() === ORIGIN
      ? void request.respond({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"></body>' })
      : void request.abort(),
  )
  await page.goto(ORIGIN)
  await page.addScriptTag({ content: harness })
  return page
}

function meshFill(input: unknown): MeshFill {
  const result = normalizeMeshFill(input)
  if (!result.ok) throw new Error(result.message)
  return result.value
}

/** Ulike farger i hvert hjørne og flyttede punkter, så en speilet eller snudd tegning ikke ligner. */
function asymmetric(seed: number, aspectRatio: number | null): MeshFill {
  const base = randomlyEditedMesh(3, 4, seed)
  const colors = createMesh(3, 4, (r, c) => ({ l: 0.25 + 0.2 * r + 0.04 * c, c: 0.12, h: (40 + 70 * c + 25 * r) % 360 }))
  return meshFill({
    type: 'mesh',
    mesh: { ...base, nodes: base.nodes.map((node, i) => ({ ...node, color: colors.nodes[i].color })) },
    aspectRatio,
  })
}

describe('mesh-gradientene i nettleseren', () => {
  /** Programvaretegneren gir nøyaktig sin egen tegning; GPU-en noen få nivåer fra den. */
  const expectSoftware = (result: { max: number; alphaOff: number }) => {
    expect(result.max, JSON.stringify(result)).toBe(0)
    expect(result.alphaOff, JSON.stringify(result)).toBe(0)
  }
  const expectGpu = (result: { max: number; mean: number; flippedMean: number; alphaOff: number }) => {
    const label = JSON.stringify(result)
    // Samme farger: dithering og GPU-ens flyttall gir noen få nivåer i enkeltpiksler.
    expect(result.max, label).toBeLessThanOrEqual(8)
    expect(result.mean, label).toBeLessThan(1.5)
    // Riktig vei opp: speilet ville avveket langt mer.
    expect(result.flippedMean, label).toBeGreaterThan(10 * Math.max(result.mean, 0.5))
    // Dekkevnen er bakt inn i hver piksel.
    expect(result.alphaOff, label).toBe(0)
  }

  it(
    'GPU-kjeden gir det samme bildet som programvaretegneren, i flere proporsjoner og med dekkevne',
    async () => {
      const page = await harnessPage()
      try {
        const fills = [asymmetric(3, null), asymmetric(5, 16 / 9), asymmetric(8, 0.4)]
        const results = await page.evaluate(async (fills) => {
          const h = (window as unknown as HarnessWindow).meshHarness
          const backend = h.counted(h.webglRasterBackend())
          h.configureMeshRaster({ backend, url: 'blob', level: 0, retain: h.shownInDocument })
          const out = []
          for (const fill of fills) {
            for (const opacity of [1, 0.6]) out.push(await h.compareWithSoftware(h.meshImageUrl(fill as never, { opacity })!, fill as never, opacity))
          }
          return { maxSide: backend.maxSide, rendered: backend.rendered, failed: backend.failed, out }
        }, fills)

        // Hvert bilde er tegnet og lest av GPU-en – ingen gikk til reserven – i full oppløsning.
        expect([results.maxSide, results.rendered, results.failed]).toEqual([1024, 6, 0])
        expect(results.out.map(({ width, height }) => [width, height])).toEqual([
          [1024, 1024], [1024, 1024], [1024, 576], [1024, 576], [410, 1024], [410, 1024],
        ])
        results.out.forEach(expectGpu)
      } finally {
        await page.close()
      }
    },
    TIMEOUT_MS,
  )

  it(
    'en WebGL-feil som ikke mister konteksten, gir programvaretegningen i stedet for ugyldige piksler',
    async () => {
      const page = await harnessPage()
      try {
        const fills = [asymmetric(11, 1.5), asymmetric(12, 1.5)]
        const results = await page.evaluate(async (fills) => {
          const h = (window as unknown as HarnessWindow).meshHarness
          const prototype = WebGL2RenderingContext.prototype
          const { readPixels, getError } = prototype
          let pending = 0
          // Én fremprovosert feil rett etter at pikslene er lest, som en driver kunne gitt.
          prototype.readPixels = function (this: WebGL2RenderingContext, ...args: unknown[]) {
            ;(readPixels as (...args: unknown[]) => void).apply(this, args)
            if (pending === 0 && failing) pending = this.INVALID_OPERATION
          } as typeof readPixels
          prototype.getError = function (this: WebGL2RenderingContext) {
            const error = pending
            pending = 0
            return error || getError.call(this)
          }
          let failing = true
          const warn = console.warn
          let warnings = 0
          console.warn = () => void warnings++
          const backend = h.counted(h.webglRasterBackend())
          h.configureMeshRaster({ backend, url: 'blob', level: 0 })
          const broken = await h.compareWithSoftware(h.meshImageUrl(fills[0] as never)!, fills[0] as never)
          failing = false
          const healthy = await h.compareWithSoftware(h.meshImageUrl(fills[1] as never)!, fills[1] as never)
          Object.assign(prototype, { readPixels, getError })
          console.warn = warn
          return { broken, healthy, rendered: backend.rendered, failed: backend.failed, warnings }
        }, fills)

        // Den første gikk til programvaretegneren, i samme størrelse; den neste tegnet GPU-en igjen.
        expect([results.failed, results.rendered, results.warnings]).toEqual([1, 1, 1])
        expect([results.broken.width, results.broken.height]).toEqual([1024, 683])
        expectSoftware(results.broken)
        expectGpu(results.healthy)
      } finally {
        await page.close()
      }
    },
    TIMEOUT_MS,
  )

  it(
    'tegner med programvaretegneren når WebGL mangler, og når konteksten mistes for ofte',
    async () => {
      const page = await harnessPage()
      try {
        const fills = Array.from({ length: 6 }, (_, i) => asymmetric(20 + i, 2))
        const results = await page.evaluate(async (fills) => {
          const h = (window as unknown as HarnessWindow).meshHarness
          const original = HTMLCanvasElement.prototype.getContext
          const contexts: WebGL2RenderingContext[] = []

          // Uten WebGL 2: programvaretegneren, i lavere oppløsning, og fortsatt et bilde.
          HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
            return type === 'webgl2' ? null : (original as (...args: unknown[]) => unknown).call(this, type, ...rest)
          } as typeof original
          const without = h.webglRasterBackend()
          h.configureMeshRaster({ backend: without, url: 'blob', level: 0 })
          const missing = { maxSide: without.maxSide, image: await h.compareWithSoftware(h.meshImageUrl(fills[0] as never)!, fills[0] as never) }

          // Konteksten mistes gang på gang: tegneren lager en ny, og gir til slutt opp for programvaretegneren.
          HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
            const context = (original as (...args: unknown[]) => unknown).call(this, type, ...rest)
            if (type === 'webgl2' && context) contexts.push(context as WebGL2RenderingContext)
            return context
          } as typeof original
          const losing = h.counted(h.webglRasterBackend())
          h.configureMeshRaster({ backend: losing, url: 'blob', level: 0 })
          const lost = []
          const maxSides = []
          for (const fill of fills.slice(1)) {
            maxSides.push(losing.maxSide)
            lost.push(await h.compareWithSoftware(h.meshImageUrl(fill as never)!, fill as never))
            contexts.at(-1)?.getExtension('WEBGL_lose_context')?.loseContext()
          }
          maxSides.push(losing.maxSide)
          HTMLCanvasElement.prototype.getContext = original
          return { missing, lost, maxSides, failed: losing.failed }
        }, fills)

        expect(results.missing.maxSide).toBe(512)
        expect([results.missing.image.width, results.missing.image.height]).toEqual([512, 256])
        expectSoftware(results.missing.image)
        // Fire kontekster (den første og tre nye) tegner i full oppløsning; så tar reserven over for godt.
        expect(results.maxSides).toEqual([1024, 1024, 1024, 1024, 512, 512])
        expect(results.lost.map(({ width, height }) => [width, height])).toEqual([[1024, 512], [1024, 512], [1024, 512], [1024, 512], [512, 256]])
        results.lost.slice(0, 4).forEach(expectGpu)
        expectSoftware(results.lost[4])
        // En tapt kontekst oppdages før tegningen, så ingen tegning feilet underveis.
        expect(results.failed).toBe(0)
      } finally {
        await page.close()
      }
    },
    TIMEOUT_MS,
  )

  it(
    'en adresse som vises, virker og kan fotograferes også når hurtiglageret går over begge grensene, og frigis av seg selv når den ikke vises lenger',
    async () => {
      const page = await harnessPage()
      try {
        // Flere enn 48 bilder og over 96 MB (3 MB hver i nivå 0), alle i samme «render».
        const fills = Array.from({ length: 60 }, (_, i) => asymmetric(100 + i, null))
        const results = await page.evaluate(async (fills) => {
          const h = (window as unknown as HarnessWindow).meshHarness
          // Appens egen opprydding, med sin egen planlegging: ingen kall til den herfra.
          h.configureMeshRaster({ backend: h.webglRasterBackend(), url: 'blob', level: 0, retain: h.shownInDocument })
          const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
          const loads = async (url: string) => {
            try {
              const bitmap = await createImageBitmap(await (await fetch(url)).blob())
              return bitmap.width > 0
            } catch {
              return false
            }
          }
          // Alle adressene lages før noe settes inn, som når React tegner mange flater på én gang.
          const urls = fills.map((fill) => h.meshImageUrl(fill as never)!)
          const container = document.createElement('div')
          for (const url of urls) {
            const surface = document.createElement('div')
            surface.style.cssText = `width:120px;height:68px;background:url("${url}") 50% 50% / 100% 100% no-repeat`
            container.append(surface)
          }
          document.body.append(container)
          const afterRender = h.meshRasterCacheStats()
          // Det samme fyllet igjen gir den samme adressen, ikke et nytt bilde.
          const sameAgain = h.meshImageUrl(fills[0] as never) === urls[0]
          // Den første oppryddingen kjører mens flatene vises. Etter den slår ingen opp i hurtiglageret.
          await wait(2500)
          const whileShown = { stats: h.meshRasterCacheStats(), loading: await Promise.all(urls.map(loads)) }

          // Fotografert slik den lokale PDF-eksporten gjør det.
          const first = container.firstElementChild as HTMLElement
          const canvas = await h.toCanvas(first, { width: 120, height: 68, pixelRatio: 1 })
          const pixels = canvas.getContext('2d')!.getImageData(0, 0, 120, 68).data
          const colors = new Set<number>()
          for (let i = 0; i < pixels.length; i += 4) colors.add((pixels[i] >> 3) * 1024 + (pixels[i + 1] >> 3) * 32 + (pixels[i + 2] >> 3))

          // Flatene lukkes uten flere oppslag: neste opprydding frigir det som er lagt til side.
          container.remove()
          await wait(4500)
          const afterRemoval = { stats: h.meshRasterCacheStats(), loading: await Promise.all(urls.map(loads)) }
          return { afterRender, whileShown, sameAgain, photographedColors: colors.size, afterRemoval }
        }, fills)

        expect(results.afterRender.entries).toBeLessThanOrEqual(48)
        expect(results.afterRender.bytes).toBeLessThanOrEqual(96 * 1024 * 1024)
        expect(results.whileShown.stats.retired).toBe(60 - results.afterRender.entries)
        expect(results.whileShown.loading.every(Boolean)).toBe(true)
        expect(results.sameAgain).toBe(true)
        expect(results.photographedColors).toBeGreaterThan(40)
        // Det som fortsatt er i hurtiglageret, virker; resten er gitt tilbake til nettleseren.
        expect(results.afterRemoval.stats.retired).toBe(0)
        expect(results.afterRemoval.loading.filter(Boolean)).toHaveLength(results.afterRemoval.stats.entries)
      } finally {
        await page.close()
      }
    },
    TIMEOUT_MS,
  )
})
