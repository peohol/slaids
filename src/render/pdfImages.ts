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

export interface CompactImagesOptions {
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
    async (density: number, quality: number) => {
      const RASTER = /^data:image\/(png|webp|jpeg|gif|avif);base64,/
      const LOSSY = /^data:image\/(webp|jpeg|avif);/
      // Lønner seg ikke å skrive om et JPEG-bilde som er nesten riktig størrelse.
      const JPEG_KEEP_RATIO = 0.5
      const groups = new Map<string, { images: HTMLImageElement[]; scale: number }>()
      for (const image of document.images) {
        const source = image.currentSrc || image.src
        if (!RASTER.test(source) || image.naturalWidth === 0 || image.naturalHeight === 0) continue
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
        const isJpeg = source.startsWith('data:image/jpeg')
        const lossy = LOSSY.test(source)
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
        if (isJpeg && rewritten.length >= source.length) continue

        result.rewritten += 1
        result.bytesBefore += source.length
        result.bytesAfter += rewritten.length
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
  )
}
