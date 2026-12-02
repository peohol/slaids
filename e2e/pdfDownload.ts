/**
 * Den lokale PDF-eksporten slik brukeren får den: testfonten under en adresse
 * eksporten kan bygge inn, den faktisk nedlastede filen, og bildene i den.
 * Brukes av `pdf-export.spec.ts` og `mesh-gradients.spec.ts`.
 */

import { readFile } from 'node:fs/promises'
import { deflateSync, inflateSync } from 'node:zlib'
import { decodePng, type Bitmap } from '../src/render/png'
import { expect, familiesFrom, localFaceCss, test, type Page } from './fixtures'
import { choosePresentationAction, toast } from './helpers'

const FONT_URL = 'https://fonts.gstatic.com/s/slaids-e2e.ttf'

/** Samme lokale testfont, men med en filadresse eksporten kan bygge inn. */
export async function routeExportFonts(page: Page): Promise<void> {
  const fontCss = localFaceCss('Testfont')
  const encoded = /base64,([^)]+)/.exec(fontCss)![1]
  await page.route(FONT_URL, (route) =>
    route.fulfill({
      contentType: 'font/ttf',
      headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(encoded, 'base64'),
    }),
  )
  await page.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({
      contentType: 'text/css',
      headers: { 'access-control-allow-origin': '*' },
      body: familiesFrom(route.request().url())
        .map(localFaceCss)
        .join('\n')
        .replace(/url\(data:font\/ttf;base64,[^)]+\)/g, `url('${FONT_URL}')`),
    }),
  )
}

/** Les den faktisk nedlastede filen, ikke bare nettleserens filnavn. Teksten er filens bytes som latin1. */
export async function downloadPdf(page: Page, fileName: string): Promise<string> {
  const downloaded = page.waitForEvent('download')
  await choosePresentationAction(page, 'export-presentation-pdf')
  const file = await downloaded
  expect(file.suggestedFilename()).toBe(fileName)
  expect(await file.failure()).toBeNull()
  await file.saveAs(test.info().outputPath(fileName))
  const path = await file.path()
  expect(path).not.toBeNull()
  const bytes = await readFile(path!)
  expect(bytes.byteLength).toBeGreaterThan(10_000)
  const pdf = bytes.toString('latin1')
  expect(pdf).toMatch(/^%PDF-1\./)
  expect(pdf.trimEnd()).toMatch(/%%EOF$/)
  await expect(toast(page, 'PDF lastet ned.')).toBeVisible()
  return pdf
}

/**
 * RGB-bildene i PDF-en (sidene eksporten fotograferte), i rekkefølge. Leser
 * bare det eksporten skriver: Flate-komprimerte 8-biters `DeviceRGB`-bilder,
 * med eller uten PNG-prediktor.
 */
export function pdfImages(pdf: string): Bitmap[] {
  const bytes = Buffer.from(pdf, 'latin1')
  const images: Bitmap[] = []
  for (const match of pdf.matchAll(/obj\s*<<((?:(?!endobj)[\s\S])*?)>>\s*stream\r?\n/g)) {
    const dict = match[1]
    if (!/\/Subtype\s*\/Image\b/.test(dict) || !/\/ColorSpace\s*\/DeviceRGB\b/.test(dict)) continue
    const number = (key: string) => Number(new RegExp(`/${key}\\s+(\\d+)`).exec(dict)?.[1])
    const [width, height, length] = [number('Width'), number('Height'), number('Length')]
    const start = match.index! + match[0].length
    const stream = bytes.subarray(start, start + length)
    // Uten prediktor er radene rå: gi hver rad filteret «ingen» og pakk dem på nytt.
    const idat = number('Predictor') >= 10 ? stream : withNoneFilters(inflateSync(stream), width * 3, height)
    images.push(decodePng(pngOf(width, height, idat)))
  }
  return images
}

function withNoneFilters(raw: Uint8Array, stride: number, height: number): Uint8Array {
  const rows = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) rows.set(raw.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  return new Uint8Array(deflateSync(rows))
}

/** En PNG rundt komprimerte, filtrerte RGB-rader (`decodePng` leser ikke sjekksummene). */
function pngOf(width: number, height: number, idat: Uint8Array): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 'latin1')
    Buffer.from(data).copy(out, 8)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', idat),
    chunk('IEND', new Uint8Array(0)),
  ])
}
