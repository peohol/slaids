/**
 * Fotografier i PDF-en: i den størrelsen de vises, og som JPEG.
 *
 * Chromium legger et JPEG-bilde uendret inn i PDF-en, men skriver PNG og WEBP
 * om til tapsfri komprimering, i full opprinnelig oppløsning. Et fotografi på
 * 2400 × 1600 som WEBP blir da 5–9 MB i PDF-en i stedet for 0,5–1 MB, og et
 * dekk med mange bilder blir fort for stort til å sende eller åpne.
 *
 * Før utskriften tegnes derfor hvert rasterbilde på nytt, i nettleseren, i
 * høyst `density` ganger den største størrelsen det vises i på sidene (to
 * enhetspiksler per CSS-piksel er like skarpt som presentasjonen på en
 * høyoppløselig skjerm). Et bilde som allerede var komprimert med tap (WEBP,
 * AVIF, JPEG) og ikke er gjennomsiktig, lagres som JPEG, som Chromium sender
 * rett gjennom. PNG og GIF er ofte skjermbilder og figurer med skarpe kanter,
 * og forblir tapsfrie: de blir bare mindre. Vektorbilder (SVG) røres ikke, og
 * et bilde som allerede er omtrent riktig størrelse, beholdes som det er.
 *
 * Samme fil brukt flere steder får ett nytt bilde, så PDF-en fortsatt bare har
 * én kopi av det.
 */

import type { Page } from 'puppeteer-core'
import { PdfContentError } from './rasterize'

/**
 * Filene dokumentet henter fra egne adresser (`serveDocument` i `chromium.ts`),
 * med type og størrelse. Et `data:`-bilde sier dette selv.
 */
export type ServedImages = Record<string, { mimeType: string; byteLength: number }>

export interface CompactImagesOptions {
  served?: ServedImages
  /** Enhetspiksler per CSS-piksel. */
  density?: number
  /** JPEG-kvalitet mellom 0 og 1. */
  quality?: number
}

export interface CompactedImages {
  /** Filer som ble tegnet på nytt. */
  rewritten: number
  bytesBefore: number
  bytesAfter: number
}

export const DEFAULT_PDF_IMAGE_DENSITY = 2
export const DEFAULT_PDF_JPEG_QUALITY = 0.9

export async function compactImages(page: Page, options: CompactImagesOptions = {}): Promise<CompactedImages> {
  return page.evaluate(
    async (density: number, quality: number, served: ServedImages) => {
      const typeOf = (source: string) => served[source]?.mimeType ?? /^data:([^;,]+)[;,]/.exec(source)?.[1] ?? ''
      const bytesOf = (source: string) =>
        served[source]?.byteLength ?? Math.floor((source.length - source.indexOf(',') - 1) * 0.75)
      const RASTER = /^image\/(png|webp|jpeg|gif|avif)$/
      const LOSSY = /^image\/(webp|jpeg|avif)$/
      // Lønner seg ikke å skrive om et JPEG-bilde som er nesten riktig størrelse.
      const JPEG_KEEP_RATIO = 0.5
      const groups = new Map<string, { images: HTMLImageElement[]; scale: number }>()
      for (const image of document.images) {
        const source = image.currentSrc || image.src
        if (!RASTER.test(typeOf(source)) || image.naturalWidth === 0 || image.naturalHeight === 0) continue
        const rect = image.getBoundingClientRect()
        const scale =
          rect.width > 0 && rect.height > 0
            ? Math.min(1, density * Math.max(rect.width / image.naturalWidth, rect.height / image.naturalHeight))
            : 0
        const group = groups.get(source) ?? { images: [], scale: 0 }
        group.images.push(image)
        group.scale = Math.max(group.scale, scale)
        groups.set(source, group)
      }

      const result = { rewritten: 0, bytesBefore: 0, bytesAfter: 0 }
      for (const [source, { images, scale }] of groups) {
        if (scale === 0) continue
        const [first] = images
        const width = Math.max(1, Math.round(first.naturalWidth * scale))
        const height = Math.max(1, Math.round(first.naturalHeight * scale))
        const isJpeg = typeOf(source) === 'image/jpeg'
        const lossy = LOSSY.test(typeOf(source))
        // Tapsfritt i full størrelse, eller JPEG nesten i riktig størrelse: ingenting å vinne.
        if (!lossy && scale === 1) continue
        if (isJpeg && width * height >= first.naturalWidth * first.naturalHeight * JPEG_KEEP_RATIO) continue

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) continue
        context.imageSmoothingQuality = 'high'
        context.drawImage(first, 0, 0, width, height)
        const pixels = context.getImageData(0, 0, width, height).data
        let opaque = true
        for (let index = 3; index < pixels.length; index += 4) {
          if (pixels[index] < 255) {
            opaque = false
            break
          }
        }
        if (!opaque && scale === 1) continue
        const rewritten = lossy && opaque ? canvas.toDataURL('image/jpeg', quality) : canvas.toDataURL('image/png')
        // Et JPEG-bilde går ellers uendret inn; da må det nye være mindre.
        if (isJpeg && bytesOf(rewritten) >= bytesOf(source)) continue

        result.rewritten += 1
        result.bytesBefore += bytesOf(source)
        result.bytesAfter += bytesOf(rewritten)
        await Promise.all(
          images.map((image) => {
            image.removeAttribute('srcset')
            image.src = rewritten
            return image.decode().catch(() => undefined)
          }),
        )
      }
      return result
    },
    options.density ?? DEFAULT_PDF_IMAGE_DENSITY,
    options.quality ?? DEFAULT_PDF_JPEG_QUALITY,
    options.served ?? {},
  )
}

/**
 * Hvert bilde i dokumentet er lastet og kan tegnes, og bildene er til sammen
 * ikke større enn `maxPixels`.
 *
 * Forhåndsvisningen tegner videre når et bilde ikke kan dekodes, og viser
 * hullet. En PDF skal ikke ha hull, så her kontrolleres alle bildene på nytt –
 * også etter at `compactImages` har skrevet dem om. Et tomt rasterbilde (null
 * piksler) regnes som feil, som i nettleserens egen PDF-eksport.
 *
 * Bakgrunnsbilder i CSS – stillbildene av mesh-gradientene (§ 14.2) – er med:
 * de dekodes på samme måte og regnes med i bildearealet, hver ulik adresse
 * én gang, også når samme bilde står både som `<img>` og som bakgrunn.
 *
 * Svarer med det samlede bildearealet, så det som lages etterpå
 * (`flattenBackdropFilters`), kan regnes inn i den samme grensen.
 */
export async function requireImages(
  page: Page,
  maxPixels = Number.POSITIVE_INFINITY,
  served: ServedImages = {},
): Promise<number> {
  const report = await page.evaluate(async (served: ServedImages) => {
    const broken: string[] = []
    const pixels = new Map<string, number>()
    // Rasterbildene i CSS-bakgrunner (ikke SVG, som er vektorer, eller gradienter).
    const backgrounds = new Map<string, string>()
    for (const element of document.querySelectorAll('*')) {
      for (const [, source] of getComputedStyle(element).backgroundImage.matchAll(/url\("([^"]+)"\)/g)) {
        if (!backgrounds.has(source)) backgrounds.set(source, element.closest('[data-zone-id]')?.getAttribute('data-zone-id') ?? 'bakgrunn')
      }
    }
    await Promise.all(
      [...backgrounds].map(async ([source, label]) => {
        const mimeType = served[source]?.mimeType ?? /^data:([^;,]+)[;,]/.exec(source)?.[1]
        if (mimeType === 'image/svg+xml') return
        const image = new Image()
        image.src = source
        const decoded = await image.decode().then(() => true, () => false)
        if (!decoded || image.naturalWidth === 0 || image.naturalHeight === 0) {
          broken.push(label)
          return
        }
        pixels.set(source, image.naturalWidth * image.naturalHeight)
      }),
    )
    await Promise.all(
      [...document.images].map(async (image) => {
        const source = image.currentSrc || image.src
        const decoded = image.complete && (await image.decode().then(() => true, () => false))
        const vector = (served[source]?.mimeType ?? /^data:([^;,]+)[;,]/.exec(source)?.[1]) === 'image/svg+xml'
        if (!source || !decoded || (!vector && (image.naturalWidth === 0 || image.naturalHeight === 0))) {
          broken.push(image.alt || image.closest('[data-zone-id]')?.getAttribute('data-zone-id') || source.slice(0, 40))
          return
        }
        if (!vector) pixels.set(source, image.naturalWidth * image.naturalHeight)
      }),
    )
    return { broken, pixels: [...pixels.values()].reduce((sum, value) => sum + value, 0) }
  }, served)
  if (report.broken.length > 0) {
    throw new PdfContentError(
      'PDF_ASSET_MISSING',
      `${report.broken.length === 1 ? 'Ett bilde' : `${report.broken.length} bilder`} i presentasjonen kunne ikke vises, så PDF-en ble ikke laget.`,
    )
  }
  if (report.pixels > maxPixels) {
    throw new PdfContentError(
      'PDF_TOO_LARGE',
      `Bildene i presentasjonen har ${Math.round(report.pixels / 1_000_000)} millioner bildepunkter. Serveren lager PDF med høyst ${Math.round(maxPixels / 1_000_000)} millioner om gangen.`,
    )
  }
  return report.pixels
}
