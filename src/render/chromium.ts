/**
 * The rasterizer: a real Chromium, laying the document out and photographing it.
 *
 * A browser is a heavy thing to put behind an API call, and the alternatives
 * were considered and rejected for the same reason each time. A vector
 * rasterizer (resvg and friends) cannot draw HTML at all. An HTML-to-SVG
 * layout engine (satori, and therefore `@vercel/og`) understands a subset of
 * flexbox and no stylesheets, so the preview would have to be re-expressed as
 * inline styles it recognises — which is precisely the "separat agentrenderer"
 * `IMPLEMENTATION_PLAN.md` §44 forbids, and precisely the thing that would
 * quietly stop matching the editor. And measuring text without a shaper is how
 * a preview ends up disagreeing with the fit rules it is supposed to
 * illustrate.
 *
 * So the browser is the honest cost of visual parity: the same engine the
 * author's own browser is, running the same stylesheet over the same markup.
 * What Slaids owns is the part that keeps it robust rather than merely working
 * on one machine:
 *
 *  - **finding an executable.** An explicit executable wins. The normal npm
 *    package is used when its local Chromium files are present (development and
 *    tests). Vercel deliberately excludes those large files from the function
 *    bundle and falls back to one immutable, versioned Chromium pack downloaded
 *    into `/tmp` on the first cold invocation.
 *  - **reusing it.** One browser per warm instance, re-launched when the
 *    previous one is gone. A serverless function that launched Chromium per
 *    request would spend most of its life launching Chromium.
 *  - **waiting for the right things.** The document's fonts, by name, with a
 *    deadline — and reporting honestly when they did not arrive, rather than
 *    photographing the fallback face and calling it the deck.
 *  - **failing legibly.** No executable is `PREVIEW_UNAVAILABLE`, which tells an
 *    agent to stop asking; anything else is `PREVIEW_FAILED`, which tells it to
 *    try again.
 */

import { access } from 'node:fs/promises'
import { constants } from 'node:fs'
import puppeteer, { type Browser, type Page } from 'puppeteer-core'
import serverlessChromium from '@sparticuz/chromium'
import { webFontSpecs } from '../domain/fonts'
import { FIT_TOLERANCE } from '../domain/constants'
import { CARD_TITLE_PART } from '../domain/fit'
import { fitScaleAsync } from '../domain/softSize'
import { measureOverflowParts } from '../ui/slide/overflowParts'
import { CARD_HEADER_SELECTOR, drawZoneFit, fitTarget, isZoneFitScaled } from '../ui/slide/ZoneFitBox'
import { fitTitleLines, TITLE_LINE_SELECTOR } from '../ui/slide/titleFit'
import type {
  DocumentFile,
  PdfPrinter,
  PdfPrintRequest,
  PrintedPdf,
  RasterImage,
  RasterRequest,
  SlideRasterizer,
} from './rasterize'
import { PdfContentError, pngPixelSize } from './rasterize'
import { compactImages, requireImages, type ServedImages } from './pdfImages'
import { exactPageBoxes } from './pdfPageBox'
import { FALLBACK_FONT_DIR_VAR, installFallbackFonts } from './serverFonts'

/**
 * Where to look for a Chromium, most specific first.
 *
 * `SLAIDS_CHROMIUM_EXECUTABLE` is the override a deployment or a test sets, and
 * it comes first so it is actually an override. `@sparticuz/chromium` is the
 * serverless answer. Locally its own `bin/` directory is used; in the Vercel
 * function that directory is intentionally excluded, so the same library
 * downloads the pinned pack below and inflates it into `/tmp`. The Playwright
 * variable is next because this repository's e2e suite already uses it for a
 * pre-installed browser, and the well-known paths are the ordinary developer
 * machine.
 */
export const CHROMIUM_EXECUTABLE_VAR = 'SLAIDS_CHROMIUM_EXECUTABLE'

/**
 * The exact browser payload production may download on a cold start.
 *
 * Keep this immutable and versioned. `browserVersions.test.ts` guards the npm
 * package/driver pairing; `chromiumRemote.test.ts` additionally guards that the
 * remote payload names the exact same `@sparticuz/chromium` version. The x64
 * asset is intentional: the ordinary `@sparticuz/chromium` package itself only
 * ships x64, which is the architecture this deployment has already been using.
 */
export const SERVERLESS_CHROMIUM_PACK_URL =
  'https://github.com/Sparticuz/chromium/releases/download/v149.0.0/chromium-v149.0.0-pack.x64.tar'

const SYSTEM_CHROMIUM_PATHS = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
] as const

/**
 * Flags for a Chromium that is not a user's browser.
 *
 * Only used when the executable did not come from `@sparticuz/chromium`, which
 * publishes its own list for the environment it is built for. The sandbox is
 * off because a serverless container and a CI container both lack the kernel
 * features it needs; nothing untrusted is loaded — the document is built by
 * this process and fetches only a font stylesheet.
 */
const PLAIN_CHROMIUM_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--hide-scrollbars',
  '--font-render-hinting=none',
] as const

/** No browser anywhere. A fact about the installation, not about the request. */
export class PreviewBrowserUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PreviewBrowserUnavailableError'
  }
}

export interface ChromiumRasterizerOptions {
  /** The process environment. A parameter so a test never has to mutate one. */
  env?: Record<string, string | undefined>
  /** How long to wait for the document to load. */
  loadTimeoutMs?: number
  /**
   * How long to wait for web fonts.
   *
   * The same eight seconds `src/ui/fonts.ts` waits in the browser, and for the
   * same reason: a font service that never answers must not turn one preview
   * into a hung request.
   */
  fontTimeoutMs?: number
  /**
   * Nettleseren å bruke. Utelatt betyr en egen, delt mellom kallene til denne
   * ene funksjonen; se `sharedBrowser`.
   */
  browser?: BrowserProvider
}

const DEFAULT_LOAD_TIMEOUT_MS = 15_000
export const DEFAULT_FONT_TIMEOUT_MS = 8_000

/**
 * A Chromium-backed rasterizer, with the browser shared between calls.
 *
 * The closure holds the browser rather than a module-level variable so two
 * rasterizers (a test's and the deployment's) cannot end up sharing one.
 */
export function chromiumRasterizer(options: ChromiumRasterizerOptions = {}): SlideRasterizer {
  const settings = chromiumSettings(options)
  const browser = options.browser ?? sharedBrowser(settings.env)

  return async function rasterize(request: RasterRequest): Promise<RasterImage> {
    const page = await (await browser()).newPage()
    try {
      const fontsReady = await prepareDocument(page, request, settings)

      const shot = await page.screenshot({ type: 'png', captureBeyondViewport: false })
      const bytes = new Uint8Array(shot)
      const size = pngPixelSize(bytes)

      return {
        bytes,
        // What the file actually says, not what the arithmetic expected: a
        // preview that reports a size the picture does not have is worse than
        // no size at all, because an agent uses it to reason about the crop.
        width: size?.width ?? Math.round(request.width * request.scale),
        height: size?.height ?? Math.round(request.height * request.scale),
        fontsReady,
        warnings: fontsReady ? [] : [fontWarning(request.fontFamilies)],
      }
    } finally {
      await page.close().catch(() => undefined)
    }
  }
}

/**
 * Chromiums egen PDF-utskrift av et ferdig dokument, med den samme nettleseren,
 * de samme ventepunktene og den samme innholdstilpasningen som previewet.
 *
 * Dokumentet legges ut i slidens logiske størrelse (`deviceScaleFactor` 1) slik
 * at tilpasningen måles der den gjelder. Deretter skrives det ut med skjermens
 * CSS-regler (`emulateMediaType('screen')`), med bakgrunner, og med
 * sidestørrelsen dokumentet selv oppgir i `@page`. Tekst blir tekst med
 * innebygde fonter, SVG og CSS-grafikk blir vektorer, og fotografier forblir
 * bilder, i den størrelsen de vises (`pdfImages.ts`). Til slutt får sidene
 * nøyaktig slidens mål (`pdfPageBox.ts`).
 */
export function chromiumPdfPrinter(options: ChromiumPdfPrinterOptions = {}): PdfPrinter {
  const settings = chromiumSettings(options)
  const printTimeoutMs = options.printTimeoutMs ?? DEFAULT_PRINT_TIMEOUT_MS
  const browser = options.browser ?? sharedBrowser(settings.env)

  return async function print(request: PdfPrintRequest): Promise<PrintedPdf> {
    const { signal } = request
    signal?.throwIfAborted()
    let page: Page | null = null
    // Avbrytes eksporten, lukkes fanen: det som venter på den, feiler da straks,
    // og minnet er faktisk gitt tilbake når plassen frigjøres.
    const abort = () => void page?.close().catch(() => undefined)
    signal?.addEventListener('abort', abort, { once: true })
    try {
      signal?.throwIfAborted()
      page = await (await browser()).newPage()
      signal?.throwIfAborted()
      const fontsReady = await prepareDocument(page, { ...request, scale: 1 }, settings)
      await page.emulateMediaType('screen')
      const served = servedImages(request.files)
      // Ingen PDF med hull: hvert bilde må kunne vises, før og etter krympingen.
      await requireImages(page, request.maxImagePixels, served)
      await compactImages(page, { served })
      const imagePixels = await requireImages(page, undefined, served)
      // Uskarpheten blir bilder, regnet inn i de samme grensene som resten.
      const backdrops = await flattenBackdropFilters(page, {
        maxPixels: (request.maxImagePixels ?? Number.POSITIVE_INFINITY) - imagePixels,
        maxBytes: request.maxBackdropBytes,
        maxSurfaces: request.maxBackdropSurfaces,
      })
      const printed = await page.pdf({
        printBackground: true,
        preferCSSPageSize: true,
        width: `${request.width}px`,
        height: `${request.height}px`,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
        timeout: printTimeoutMs,
        // Fontene er allerede ventet på og kontrollert over.
        waitForFonts: false,
      })
      return {
        bytes: exactPageBoxes(printed, request.width * PT_PER_PX, request.height * PT_PER_PX),
        fontsReady,
        warnings: [
          ...(fontsReady ? [] : [fontWarning(request.fontFamilies)]),
          ...(backdrops.dropped > 0 ? [BACKDROP_DROPPED_WARNING] : []),
        ],
      }
    } finally {
      signal?.removeEventListener('abort', abort)
      await page?.close().catch(() => undefined)
    }
  }
}

/** Typen og størrelsen til filene dokumentet henter, under adressene bildene får. */
function servedImages(files: PdfPrintRequest['files']): ServedImages {
  return Object.fromEntries(
    [...(files ?? [])].map(([path, file]) => [
      `${DOCUMENT_ORIGIN}${path}`,
      { mimeType: file.mimeType, byteLength: file.bytes.byteLength },
    ]),
  )
}

/**
 * Tegn bakgrunnsuskarphet (`backdrop-filter`) inn som et lite bilde.
 *
 * Chromium kan ikke skrive `backdrop-filter` til PDF og dropper den stille.
 * En bildetekst med frostet glass over et fotografi (`ImagePanelView`) ville da
 * fått skarp bakgrunn. Her fotograferes det nettleseren faktisk viser bak
 * elementet – med uskarpheten, uten elementets egen farge og tekst – og bildet
 * legges inn som elementets bakgrunn under den opprinnelige fargen. Teksten
 * forblir tekst; bare den uskarpe flaten blir et bilde. Et uskarpt bilde har
 * ingen detaljer å miste, så det tas i flatens egen størrelse og som JPEG, som
 * Chromium legger uendret inn i PDF-en.
 *
 * En gjennomsiktig kortflate (§ 14.3) har filteret på et eget lag bak fyllet og
 * innholdet (`surfaceLayers.tsx`). Da er det hele flaten som skjules mens
 * bildet tas, unntatt filterlaget selv, og bildet blir filterlagets bakgrunn;
 * fyllaget over det beholder sin egen dekkevne.
 *
 * Bildene er en del av eksportens kostnad (`budget`): antallet flater og
 * bildearealet deres regnes ut før noe bilde tas, og bytene telles mens de
 * lages. Lesbarheten går foran: tekstfargen på en flate med lysstyrke er
 * valgt mot bakgrunnen gjort lysere eller mørkere, så uten bildet kunne den
 * stått hvit på hvitt. Flatene med lysstyrke tegnes derfor først. Uskarpheten
 * alene kan utelates – teksten er valgt så den også kan leses mot den skarpe
 * bakgrunnen – så går flatene uten lysstyrke over, får ingen av dem
 * uskarphet, og svaret sier fra (`dropped`). Det er forutsigbart: de blir
 * like, ikke halvveis uskarpe. Får ikke flatene med lysstyrke plass, før
 * eller mens bildene tas, avvises PDF-en (`PDF_TOO_LARGE`, se
 * `BRIGHTNESS_TOO_LARGE`), og appen lager den i nettleseren i stedet, der
 * lysstyrken etterlignes (`backdropEmulation.ts`).
 */
export async function flattenBackdropFilters(
  page: Page,
  budget: BackdropBudget = {},
): Promise<{ flattened: number; dropped: number }> {
  const found = await page.evaluate(() => {
    const surfaces: Array<{ index: number; x: number; y: number; width: number; height: number; brightened: boolean }> = []
    const all = [...document.querySelectorAll<HTMLElement>('body *')]
    const filtered = (style: CSSStyleDeclaration) => !!style.backdropFilter && style.backdropFilter !== 'none'
    all.forEach((candidate, index) => {
      let element = candidate
      // En aksentpille (§ 14.4) har filteret på `::before`, som ikke kan
      // fotograferes alene. Det blir et ekte filterlag, likt kortenes, og
      // pseudo-elementet slås av (`data-backdrop-layer` i `slide.css`).
      const before = getComputedStyle(element, '::before')
      if (filtered(before) && before.content !== 'none') {
        const layer = document.createElement('span')
        layer.className = 'surface-layer surface-layer--filter'
        layer.style.setProperty('--surface-backdrop', before.backdropFilter)
        element.setAttribute('data-backdrop-layer', '')
        element.prepend(layer)
        element = layer
      }
      const style = getComputedStyle(element)
      if (!filtered(style)) return
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      element.setAttribute('data-slaids-backdrop', String(index))
      // Et filterlag bak en gjennomsiktig kortflate (`surfaceLayers.tsx`) har
      // fyllet og innholdet som søsken over seg; det er flaten som skjules.
      const host = element.matches('.surface-layer') ? element.closest('.surface--layered, [data-backdrop-layer]') : null
      ;(host ?? element).setAttribute('data-slaids-backdrop-host', String(index))
      // Lysstyrke annet enn 100 %, skrevet som tall eller prosent.
      const brightened = [...style.backdropFilter.matchAll(/brightness\(\s*([\d.]+)(%?)\s*\)/g)].some(
        ([, value, percent]) => Number(value) / (percent ? 100 : 1) !== 1,
      )
      if (!brightened) element.setAttribute('data-slaids-backdrop-optional', '')
      surfaces.push({
        index,
        x: rect.left + window.scrollX,
        y: rect.top + window.scrollY,
        width: rect.width,
        height: rect.height,
        brightened,
      })
    })
    return surfaces
  })
  if (found.length === 0) return { flattened: 0, dropped: 0 }

  const required = found.filter((target) => target.brightened)
  const optional = found.filter((target) => !target.brightened)
  const fits = (targets: readonly BackdropRect[]) =>
    targets.length <= (budget.maxSurfaces ?? Infinity) &&
    targets.reduce((sum, target) => sum + backdropPixels(target), 0) <= (budget.maxPixels ?? Infinity)
  if (!fits(required)) {
    await dropBackdropFilters(page)
    throw new PdfContentError('PDF_TOO_LARGE', BRIGHTNESS_TOO_LARGE)
  }
  const withBlur = fits(found)
  if (!withBlur) await dropBackdropFilters(page, OPTIONAL)
  const targets = withBlur ? [...required, ...optional] : required

  const hide = await page.addStyleTag({
    content:
      // Teksten i flaten skal ikke inn i bildet bak den – heller ikke konturen
      // (`-webkit-text-stroke`, § 14) eller en egen fyllfarge for bokstavene.
      '[data-slaids-backdrop-hidden] { background: transparent !important; color: transparent !important; -webkit-text-fill-color: transparent !important; -webkit-text-stroke: 0 transparent !important; text-decoration-color: transparent !important; box-shadow: none !important; text-shadow: none !important; }' +
      '[data-slaids-backdrop-hidden] *:not([data-slaids-backdrop-shot]) { visibility: hidden !important; }' +
      '[data-slaids-backdrop-hidden]::before, [data-slaids-backdrop-hidden]::after { visibility: hidden !important; }',
  })
  let bytes = 0
  for (const target of targets) {
    const selector = `[data-slaids-backdrop="${target.index}"]`
    const host = `[data-slaids-backdrop-host="${target.index}"]`
    await page.$eval(selector, (element) => element.setAttribute('data-slaids-backdrop-shot', ''))
    await page.$eval(host, (element) => element.setAttribute('data-slaids-backdrop-hidden', ''))
    const shot = await page.screenshot({
      type: 'jpeg',
      quality: BACKDROP_JPEG_QUALITY,
      encoding: 'base64',
      captureBeyondViewport: true,
      clip: { x: target.x, y: target.y, width: target.width, height: target.height, scale: BACKDROP_SCALE },
    })
    await page.$eval(
      selector,
      (element, data) => {
        const node = element as HTMLElement
        node.removeAttribute('data-slaids-backdrop-shot')
        document.querySelector('[data-slaids-backdrop-hidden]')?.removeAttribute('data-slaids-backdrop-hidden')
        // Slik flaten var, så den kan legges tilbake om budsjettet sprenges.
        node.setAttribute('data-slaids-backdrop-style', node.getAttribute('style') ?? '')
        const style = getComputedStyle(node)
        const tint = style.backgroundColor
        // En bildetekst med gradient (§ 14.1) har fargen sin som bakgrunnsbilde,
        // ikke som bakgrunnsfarge. Lagene beholdes, med egen plassering og
        // størrelse, over fargen og det uskarpe bildet.
        const own =
          style.backgroundImage === 'none'
            ? null
            : {
                image: style.backgroundImage,
                position: style.backgroundPosition,
                size: style.backgroundSize,
                repeat: style.backgroundRepeat,
              }
        const backdrop = `url("data:image/jpeg;base64,${data}")`
        node.style.setProperty('backdrop-filter', 'none')
        node.style.setProperty('-webkit-backdrop-filter', 'none')
        if (own) {
          node.style.setProperty('background-image', `${own.image}, linear-gradient(${tint}, ${tint}), ${backdrop}`)
          node.style.setProperty('background-position', `${own.position}, 0 0, 0 0`)
          node.style.setProperty('background-size', `${own.size}, auto, 100% 100%`)
          node.style.setProperty('background-repeat', `${own.repeat}, repeat, no-repeat`)
        } else {
          node.style.setProperty(
            'background',
            `linear-gradient(${tint}, ${tint}), ${backdrop} 0 0 / 100% 100% no-repeat`,
          )
        }
      },
      shot,
    )
    bytes += shot.length
    if (bytes > (budget.maxBytes ?? Infinity)) {
      await hide.evaluate((element) => element.remove())
      if (target.brightened) {
        await dropBackdropFilters(page)
        throw new PdfContentError('PDF_TOO_LARGE', BRIGHTNESS_TOO_LARGE)
      }
      // Lysstyrken er alt tegnet; bare uskarpheten alene tas bort igjen.
      await dropBackdropFilters(page, OPTIONAL)
      await forgetOriginalStyles(page)
      return { flattened: required.length, dropped: optional.length }
    }
  }
  await hide.evaluate((element) => element.remove())
  await forgetOriginalStyles(page)
  return withBlur ? { flattened: found.length, dropped: 0 } : { flattened: required.length, dropped: optional.length }
}

/** Det som måles av en flate før bildet tas. */
type BackdropRect = { width: number; height: number }

/** Flatene med bare uskarphet, som kan utelates uten at teksten blir vanskeligere å lese. */
const OPTIONAL = '[data-slaids-backdrop-optional]'

async function forgetOriginalStyles(page: Page): Promise<void> {
  await page.evaluate(() =>
    document.querySelectorAll('[data-slaids-backdrop-style]').forEach((node) => node.removeAttribute('data-slaids-backdrop-style')),
  )
}

/** Hva eksporten kan bruke på bildene av uskarpheten. Utelatt er ubegrenset. */
export interface BackdropBudget {
  /** Bildeareal, i bildepunkter, etter bildene dokumentet allerede har. */
  maxPixels?: number
  /** Bytene i bildene slik de legges inn i dokumentet. */
  maxBytes?: number
  /** Flater med uskarphet; hver er et eget skjermbilde. */
  maxSurfaces?: number
}

/** Enhetspiksler per CSS-piksel i bildet av en uskarp flate. */
const BACKDROP_SCALE = 1
const BACKDROP_JPEG_QUALITY = 85

/** Bildearealet et skjermbilde av flaten får, i bildepunkter. */
export function backdropPixels(rect: { width: number; height: number }): number {
  return Math.ceil(rect.width * BACKDROP_SCALE) * Math.ceil(rect.height * BACKDROP_SCALE)
}

/** Uskarpheten alene er utelatt; det som avgjør hvordan teksten leses, er med. */
export const BACKDROP_DROPPED_WARNING =
  'Uskarpheten bak de gjennomsiktige flatene er utelatt i denne PDF-en, fordi den ville gått over serverens grenser. Lysstyrken, gjennomsiktigheten og teksten er som i presentasjonen.'

/** Hvorfor en PDF med flater med lysstyrke avvises når bildene av dem ikke får plass. */
export const BRIGHTNESS_TOO_LARGE =
  'Lysstyrken bak de gjennomsiktige flatene får ikke plass innenfor serverens grenser, og uten den kunne teksten blitt vanskelig å lese.'

/**
 * Flatene `selector` velger, får ikke filteret: det tas bort, og en flate som
 * alt hadde fått sitt bilde, får sin opprinnelige stil tilbake. Fyll og
 * dekkevne er urørt.
 */
async function dropBackdropFilters(page: Page, selector = '[data-slaids-backdrop]'): Promise<void> {
  await page.evaluate((selector) => {
    for (const node of document.querySelectorAll<HTMLElement>(selector)) {
      const original = node.getAttribute('data-slaids-backdrop-style')
      if (original !== null) {
        node.setAttribute('style', original)
        node.removeAttribute('data-slaids-backdrop-style')
      }
      node.style.setProperty('backdrop-filter', 'none')
      node.style.setProperty('-webkit-backdrop-filter', 'none')
    }
    document.querySelector('[data-slaids-backdrop-hidden]')?.removeAttribute('data-slaids-backdrop-hidden')
  }, selector)
}

/** 96 CSS-piksler og 72 PDF-punkter er begge én tomme. */
const PT_PER_PX = 72 / 96

export interface ChromiumPdfPrinterOptions extends ChromiumRasterizerOptions {
  /** Hvor lenge selve utskriften kan ta. */
  printTimeoutMs?: number
}

/**
 * Selve utskriften er normalt et par sekunder for et vanlig dekk. Grensen er
 * romslig fordi et stort dekk med mange fotografier tar lengre tid, men den er
 * kortere enn funksjonens egen tidsgrense (300 s i `vercel.json`), slik at en
 * feil blir en lesbar feil.
 */
const DEFAULT_PRINT_TIMEOUT_MS = 180_000

interface ChromiumSettings {
  env: Record<string, string | undefined>
  loadTimeoutMs: number
  fontTimeoutMs: number
}

function chromiumSettings(options: ChromiumRasterizerOptions): ChromiumSettings {
  return {
    env: options.env ?? (process.env as Record<string, string | undefined>),
    loadTimeoutMs: options.loadTimeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS,
    fontTimeoutMs: options.fontTimeoutMs ?? DEFAULT_FONT_TIMEOUT_MS,
  }
}

/** Hands out the one browser its owner shares; see `sharedBrowser`. */
export type BrowserProvider = () => Promise<Browser>

/**
 * One browser per warm instance, re-launched when the previous one is gone.
 *
 * The closure holds the browser rather than a module-level variable so two
 * users of it (a test's and the deployment's) cannot end up sharing one by
 * accident. The deployment shares one on purpose: the preview and the PDF
 * export get the same provider, so a warm instance never runs two Chromiums.
 */
export function sharedBrowser(env: Record<string, string | undefined>): BrowserProvider {
  let launched: Browser | null = null
  let launching: Promise<Browser> | null = null

  return async function browser(): Promise<Browser> {
    // `connected` is false for a browser that crashed or was reaped between two
    // invocations of a warm function, which is the case a cached handle has to
    // survive: the alternative is one dead handle poisoning every later request.
    if (launched?.connected) return launched
    if (!launching) {
      launching = launch(env).finally(() => {
        launching = null
      })
    }
    launched = await launching
    return launched
  }
}

/**
 * Lay the document out at its logical size and bring it to the state the app
 * shows: fonts loaded, pictures decoded, small zones fitted. Answers whether
 * the deck's own faces were there. Shared by the picture and the PDF, so the
 * two can only differ in how the finished page is written out.
 */
async function prepareDocument(
  page: Page,
  request: Pick<RasterRequest, 'html' | 'width' | 'height' | 'scale' | 'fontFamilies'> & Pick<PdfPrintRequest, 'files'>,
  settings: ChromiumSettings,
): Promise<boolean> {
  await page.setViewport({
    width: request.width,
    height: request.height,
    // The whole of the scaling. Layout happens at the logical size the
    // design space is defined in, and only the sampling density changes —
    // so a preview at half size is the same slide, not a stretched one.
    deviceScaleFactor: request.scale,
  })
  if (request.files) await serveDocument(page, request.html, request.files, settings.loadTimeoutMs)
  else await page.setContent(request.html, { waitUntil: 'load', timeout: settings.loadTimeoutMs })

  const fontsReady = await waitForFonts(page, request.fontFamilies, settings.fontTimeoutMs)
  await settleImages(page)
  await fitShrunkZones(page)
  return fontsReady
}

/**
 * Adressen et dokument med egne filer åpnes under. Den finnes ikke på nettet
 * (`.invalid` kan aldri bli et ekte domene): hver forespørsel dit besvares av
 * `serveDocument`, og dokumentet og filene har samme opprinnelse, så
 * nettleseren kan tegne bildene om (`pdfImages.ts`).
 */
const DOCUMENT_ORIGIN = 'https://slaids-document.invalid'

/**
 * Åpne dokumentet med filene som egne adresser i stedet for innbakt.
 *
 * Hver fil sendes én gang, uansett hvor mange ganger dokumentet viser den
 * (målt: 50 bilder og en bakgrunn med samme adresse gir én forespørsel). Alt
 * annet dokumentet ber om – en fontstil som ikke kunne bakes inn – går videre
 * som før.
 */
async function serveDocument(
  page: Page,
  html: string,
  files: ReadonlyMap<string, DocumentFile>,
  timeoutMs: number,
): Promise<void> {
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    if (request.isInterceptResolutionHandled()) return
    const url = request.url()
    if (!url.startsWith(`${DOCUMENT_ORIGIN}/`)) {
      void request.continue().catch(() => undefined)
      return
    }
    const path = url.slice(DOCUMENT_ORIGIN.length).replace(/[?#].*$/, '')
    const file = path === '/' ? { mimeType: 'text/html; charset=utf-8', bytes: html } : files.get(path)
    const answer = file
      ? { status: 200, contentType: file.mimeType, body: typeof file.bytes === 'string' ? file.bytes : Buffer.from(file.bytes.buffer, file.bytes.byteOffset, file.bytes.byteLength) }
      : { status: 404, contentType: 'text/plain', body: '' }
    void request.respond(answer).catch(() => undefined)
  })
  await page.goto(`${DOCUMENT_ORIGIN}/`, { waitUntil: 'load', timeout: timeoutMs })
}

function fontWarning(families: readonly string[]): string {
  return `Webfontene (${families.join(', ')}) var ikke klare da bildet ble tatt, så teksten er tegnet med reservefonten. Selve komposisjonen er riktig, men linjelengder kan avvike.`
}

/**
 * Wait for the faces, then say whether they are there.
 *
 * `document.fonts.load` is asked for each weight explicitly, exactly as
 * `src/ui/fonts.ts` does in the browser, because `fonts.ready` only settles the
 * loads the page happened to trigger — a slide with no bold text never requests
 * weight 700, and a check for it would then be false forever. Every authored
 * web-font stylesheet also carries `Noto Sans Symbols 2`; that face is checked
 * here too, but only at its real regular weight.
 *
 * The readiness answer is two questions, not one, and the second is the one
 * that is easy to miss. `document.fonts.check()` answers "is every face that
 * *matches* this font loaded" — so a family the document never defined at all
 * has no matching face, nothing is pending, and it answers **true**. Measured,
 * not assumed: a page whose only mention of a family is a `font-family`
 * declaration reports `check: true` with `document.fonts.size === 0`.
 *
 * That is exactly the state a failed stylesheet produces. When the process-side
 * fetch could not inline a family, the document falls back to linking it
 * (`fonts.ts`), and if that link fails too there are no `@font-face` rules —
 * Chromium then draws the fallback face while `check()` cheerfully agrees. So
 * the families are counted as well as checked, which covers every reason the
 * faces could be missing rather than only the one this file could observe.
 */
export async function waitForFonts(page: Page, families: string[], timeoutMs: number): Promise<boolean> {
  if (families.length === 0) return true
  const wanted = webFontSpecs(families).map(({ family, spec }) => ({ name: family, spec }))
  return page.evaluate(
    async (faces: Array<{ name: string; spec: string }>, deadline: number) => {
      // Teksten siden faktisk tegner: Google deler en familie i filer etter
      // tegnområde, og uten tekst lastes og kontrolleres bare filen for
      // mellomrom – ikke den for et annet skriftsystem i en referanse.
      const text = document.body?.innerText || undefined
      // En fil som ikke kunne lastes, svarer `check()` ja for (flaten er ikke
      // «laster» lenger), så det er avvisningen fra `load()` som sier det.
      let failed = false
      const loads = Promise.all(
        faces.map(({ spec }) =>
          document.fonts.load(spec, text).catch(() => {
            failed = true
          }),
        ),
      ).then(() => document.fonts.ready)
      await Promise.race([loads, new Promise((resolve) => setTimeout(resolve, deadline))])

      // Chromium reports `FontFace.family` unquoted; the strip is for engines
      // that serialise the authored string instead.
      const declared = new Set(
        [...document.fonts].map((face) => face.family.replace(/^["']|["']$/g, '')),
      )
      return (
        !failed &&
        faces.every(({ name }) => declared.has(name)) &&
        faces.every(({ spec }) => document.fonts.check(spec, text))
      )
    },
    wanted,
    timeoutMs,
  )
}

/**
 * Let the pictures finish.
 *
 * The `load` event already waits for them to *load*, and a `data:` URL cannot be
 * slow about it — but decoding is a separate step, and a screenshot taken
 * between the two catches an image that is present, sized and not yet painted.
 * `decode()` is what waits for that step.
 *
 * It is called for every image, including the ones that already report
 * `complete`. Skipping those was this function doing nothing at all: after
 * `waitUntil: 'load'` every image in a preview document is complete — measured,
 * not assumed — so the guard excluded precisely the images the call exists for.
 * A rejection is tolerated rather than fatal: a picture that cannot be decoded
 * is a broken slide, not a broken preview, and the picture should show it.
 */
async function settleImages(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)))
  })
}

/** What the page is given to draw small zones with; see `fitShrunkZones`. */
interface ZoneFitHelpers {
  measure: typeof measureOverflowParts
  draw: typeof drawZoneFit
  target: typeof fitTarget
  titles: typeof fitTitleLines
}

/**
 * Draw every zone a person made smaller than its text the way the app does.
 *
 * In the app a zone below its content's soft minimum finds its own scale once
 * it is laid out (`ui/slide/ZoneFitBox.tsx`), and that takes running code —
 * which a static preview document has none of. So the rasteriser does it, in
 * the page, before the picture is taken: the same search (`fitScaleAsync` is
 * `fitScale` with its measurements awaited), the same reading of the clipping
 * boxes (`measureOverflowParts`) and the same drawing (`drawZoneFit` på det
 * `fitTarget` sier skal forminskes, og `fitTitleLines` for en tittellinje for
 * lang for boksen sin), all handed to the page as the functions themselves
 * rather than copies.
 * A zone at normal size costs one measurement and is left as it is.
 *
 * Only the picture changes. Whether a zone's content fits is still answered at
 * normal size by the fit gate an agent's calls go through, so a zone drawn
 * small reads back as not fitting however it looks here.
 */
export async function fitShrunkZones(page: Page): Promise<void> {
  // The zone's size in the slide's own pixels, as the static markup drew it at
  // normal size — not the bounding box, which a scaled page would distort.
  const zones = await page.$$eval('.zone-fit__inner', (inners) =>
    inners.map((inner) => ({
      width: parseFloat((inner as HTMLElement).style.width),
      height: parseFloat((inner as HTMLElement).style.height),
    })),
  )
  await page.addScriptTag({
    content: `window.__slaidsZoneFit = { measure: ${measureOverflowParts.toString()}, draw: ${drawZoneFit.toString()}, target: ${fitTarget.toString()}, titles: ${fitTitleLines.toString()} }`,
  })
  // Slidetittelen og linjene på en inndelingsside: hver linje for seg, som i appen.
  await page.evaluate((selector: string) => {
    const helpers = (window as unknown as { __slaidsZoneFit: ZoneFitHelpers }).__slaidsZoneFit
    helpers.titles(document.querySelectorAll<HTMLElement>(selector))
  }, TITLE_LINE_SELECTOR)
  for (const [index, zone] of zones.entries()) {
    /*
     * Tegn det som forminskes i sonen – hele sonen, eller innholdet i et kort
     * med tittel – i `scale`, og svar om alt utenom korttitlene da får plass.
     * `scale` null slipper det løs i normal størrelse. Svaret er plassen det
     * har i normal størrelse.
     */
    const at = (scale: number | null, scaled: boolean, tolerance: number | null) =>
      page.evaluate(
        (
          i: number,
          width: number,
          height: number,
          s: number | null,
          isScaled: boolean,
          limit: number | null,
          titlePart: string,
        ) => {
          const helpers = (window as unknown as { __slaidsZoneFit: ZoneFitHelpers }).__slaidsZoneFit
          const inner = document.querySelectorAll<HTMLElement>('.zone-fit__inner')[i]
          helpers.draw(inner, width, height, 1, false)
          const target = helpers.target(inner, width, height)
          if (s !== null) helpers.draw(target.element, target.width, target.height, s, isScaled)
          const fits =
            limit === null ||
            Object.entries(helpers.measure(inner)).every(
              ([part, overflow]) => part === titlePart || overflow <= limit,
            )
          return { fits, width: target.width, height: target.height }
        },
        index,
        zone.width,
        zone.height,
        scale,
        scaled,
        tolerance,
        CARD_TITLE_PART,
      )
    const room = await at(null, false, null)
    const scale = await fitScaleAsync(
      // A box `width` wide is the room laid out for a scale of `room.width / width`.
      async (width) => (await at(room.width / width, false, FIT_TOLERANCE)).fits,
      room.width,
      room.height,
    )
    await at(isZoneFitScaled(scale) ? scale : null, isZoneFitScaled(scale), null)
    // En korttittel tilpasser seg selv etterpå, som i appen.
    await page.evaluate(
      (i: number, selector: string) => {
        const helpers = (window as unknown as { __slaidsZoneFit: ZoneFitHelpers }).__slaidsZoneFit
        helpers.titles(document.querySelectorAll<HTMLElement>('.zone-fit__inner')[i].querySelectorAll<HTMLElement>(selector))
      },
      index,
      CARD_HEADER_SELECTOR,
    )
  }
}

async function launch(env: Record<string, string | undefined>): Promise<Browser> {
  const resolved = await resolveExecutable(env)
  const fontDirectory = fallbackFontDirectory(env)
  if (fontDirectory) await installFallbackFonts(fontDirectory)
  try {
    return await puppeteer.launch({
      executablePath: resolved.executablePath,
      args: resolved.args,
      headless: true,
    })
  } catch (error) {
    throw new Error(
      `Kunne ikke starte Chromium fra ${resolved.executablePath}: ${messageOf(error)}`,
      { cause: error },
    )
  }
}

/**
 * Hvor reservefontene skal ligge, eller `undefined` der maskinen har egne.
 *
 * I serverfunksjonen (AWS Lambda under Vercel) peker `@sparticuz/chromium`
 * fontoppsettet til `FONTCONFIG_PATH`, med bare Open Sans. Ellers brukes
 * maskinens egne fonter, med mindre en test ber om en egen mappe.
 */
function fallbackFontDirectory(env: Record<string, string | undefined>): string | undefined {
  const explicit = env[FALLBACK_FONT_DIR_VAR]?.trim()
  if (explicit) return explicit
  return env.AWS_EXECUTION_ENV ? env.FONTCONFIG_PATH?.trim() || undefined : undefined
}

interface ResolvedExecutable {
  executablePath: string
  args: string[]
}

/**
 * The first candidate that exists, with the flags that belong to it.
 *
 * `@sparticuz/chromium` is asked for its own `args` because it is a build made
 * for a specific environment and knows what that environment needs; anything
 * else gets the plain list above. Guessing one set for both is how a browser
 * that launches locally fails to launch in a container.
 */
export async function resolveExecutable(
  env: Record<string, string | undefined>,
): Promise<ResolvedExecutable> {
  const override = env[CHROMIUM_EXECUTABLE_VAR]?.trim()
  if (override) {
    if (!(await isExecutable(override))) {
      throw new PreviewBrowserUnavailableError(
        `${CHROMIUM_EXECUTABLE_VAR} peker på ${override}, som ikke finnes eller ikke kan kjøres.`,
      )
    }
    return { executablePath: override, args: [...PLAIN_CHROMIUM_ARGS] }
  }

  const serverless = await serverlessExecutable()
  if (serverless) return serverless

  const playwright = env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?.trim()
  if (playwright && (await isExecutable(playwright))) {
    return { executablePath: playwright, args: [...PLAIN_CHROMIUM_ARGS] }
  }

  for (const candidate of SYSTEM_CHROMIUM_PATHS) {
    if (await isExecutable(candidate)) {
      return { executablePath: candidate, args: [...PLAIN_CHROMIUM_ARGS] }
    }
  }

  throw new PreviewBrowserUnavailableError(
    `Fant ingen Chromium å rendre med. Sett ${CHROMIUM_EXECUTABLE_VAR} til en Chromium-binær, eller sørg for at den serverless Chromium-pakken kan lastes.`,
  )
}

/**
 * Resolve the serverless browser without making every deployment carry it.
 *
 * Development and CI still install the ordinary package, whose local `bin/`
 * directory makes the first attempt succeed with no network. The Vercel
 * function explicitly excludes that directory to keep Function Storage small;
 * there the first attempt fails harmlessly and the second asks the same library
 * to download the immutable release pack into `/tmp`. `executablePath()` itself
 * reuses `/tmp/chromium` on warm starts, while the rasterizer also keeps the
 * launched browser alive, so neither download nor inflation happens per request.
 *
 * There is deliberately no additional module-level cache here. A transient
 * failed download must not poison the whole warm instance: a later preview may
 * retry. Successful warm starts are already cached by Chromium's `/tmp` path.
 */
async function serverlessExecutable(): Promise<ResolvedExecutable | null> {
  const local = await serverlessCandidate()
  if (local) return local
  return serverlessCandidate(SERVERLESS_CHROMIUM_PACK_URL)
}

async function serverlessCandidate(input?: string): Promise<ResolvedExecutable | null> {
  try {
    const path = input
      ? await serverlessChromium.executablePath(input)
      : await serverlessChromium.executablePath()
    return path && (await isExecutable(path))
      ? { executablePath: path, args: [...serverlessChromium.args] }
      : null
  } catch {
    return null
  }
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'ukjent feil'
}
