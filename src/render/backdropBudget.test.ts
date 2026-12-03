// @vitest-environment node
/**
 * Bakgrunnsuskarphet i server-PDF-en (§ 14.3) innenfor eksportens grenser:
 * bildene av de uskarpe flatene regnes inn i bildearealet, bytene og
 * arbeidet. Går noe over, får ingen flate uskarphet, men gjennomsiktigheten og
 * teksten står som før – og ingen bilder tas før det er avgjort. Flatene med
 * lysstyrke går foran, fordi teksten er valgt mot dem; får ikke de plass,
 * avvises PDF-en i stedet for å bli uleselig.
 */

import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { Browser, Page } from 'puppeteer-core'
import {
  BACKDROP_DROPPED_WARNING,
  BRIGHTNESS_TOO_LARGE,
  backdropPixels,
  chromiumPdfPrinter,
  flattenBackdropFilters,
  sharedBrowser,
} from './chromium'
import { PdfContentError } from './rasterize'

const browserProvider = sharedBrowser(process.env as Record<string, string | undefined>)
let opened: Browser | null = null
afterAll(async () => {
  await opened?.close().catch(() => undefined)
})

const describeWithBrowser = process.platform === 'linux' ? describe : describe.skip

const CARD = { width: 200, height: 100 }

/** Gjennomsiktige kortflater over en stripete bakgrunn, slik `surfaceLayers.tsx` tegner dem, med hvert sitt filter. */
function body(cards: number | readonly string[] = 2): string {
  const filters = typeof cards === 'number' ? Array<string>(cards).fill('blur(8px)') : cards
  const card = (filter: string) => `<div class="surface--layered" style="position:relative;width:${CARD.width}px;height:${CARD.height}px;margin:20px">
    <span class="surface-layer surface-layer--filter" style="position:absolute;inset:0;backdrop-filter:${filter}"></span>
    <span class="surface-layer surface-layer--fill" style="position:absolute;inset:0;background:#ffffff;opacity:0.4"></span>
    <p style="position:relative;margin:0">Tekst</p>
  </div>`
  return `<!doctype html><html><head><style>@page{size:800px 600px;margin:0}body{margin:0;width:800px;height:600px;background:repeating-linear-gradient(90deg,#000 0 10px,#fff 10px 20px)}</style></head><body>${filters.map(card).join('')}</body></html>`
}

/** En flate med lysstyrke (først) og en med bare uskarphet. */
const MIXED = ['blur(8px) brightness(2)', 'blur(8px)'] as const

const JPEG = { filter: 'none', image: 'jpeg', fillOpacity: '0.4', text: 'Tekst' }
const SHARP = { filter: 'none', image: 'none', fillOpacity: '0.4', text: 'Tekst' }

/** Avvisningen når flatene med lysstyrke ikke får plass. */
async function rejection(run: Promise<unknown>): Promise<void> {
  const error = await run.then(() => null, (thrown: unknown) => thrown)
  expect(error).toBeInstanceOf(PdfContentError)
  expect(error).toMatchObject({ code: 'PDF_TOO_LARGE', message: BRIGHTNESS_TOO_LARGE })
}

async function state(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.surface--layered')].map((card) => {
      const blur = getComputedStyle(card.querySelector('.surface-layer--filter')!)
      const fill = getComputedStyle(card.querySelector('.surface-layer--fill')!)
      return {
        filter: blur.backdropFilter,
        image: blur.backgroundImage.includes('data:image/jpeg') ? 'jpeg' : blur.backgroundImage,
        fillOpacity: fill.opacity,
        text: card.querySelector('p')!.textContent,
      }
    }),
  )
}

describeWithBrowser('bakgrunnsuskarpheten i server-PDF-en', () => {
  async function pageWith(cards: number | readonly string[] = 2): Promise<Page> {
    opened = await browserProvider()
    const page = await opened.newPage()
    await page.setViewport({ width: 800, height: 600 })
    await page.setContent(body(cards))
    return page
  }

  it('tegner hver uskarp flate inn som et bilde i flatens egen størrelse når alt er innenfor', async () => {
    const page = await pageWith()
    try {
      const pixels = 2 * backdropPixels(CARD)
      const result = await flattenBackdropFilters(page, { maxPixels: pixels, maxSurfaces: 2, maxBytes: 1_000_000 })
      expect(result).toEqual({ flattened: 2, dropped: 0 })
      for (const card of await state(page)) {
        expect(card).toEqual({ filter: 'none', image: 'jpeg', fillOpacity: '0.4', text: 'Tekst' })
      }
    } finally {
      await page.close()
    }
  }, 60_000)

  it('avgjør før noe bilde tas: for stort areal eller for mange flater gir ingen uskarphet, men samme dekkevne', async () => {
    for (const budget of [{ maxPixels: 2 * backdropPixels(CARD) - 1 }, { maxSurfaces: 1 }]) {
      const page = await pageWith()
      try {
        const shots = vi.spyOn(page, 'screenshot')
        expect(await flattenBackdropFilters(page, budget)).toEqual({ flattened: 0, dropped: 2 })
        expect(shots).not.toHaveBeenCalled()
        for (const card of await state(page)) {
          expect(card).toEqual({ filter: 'none', image: 'none', fillOpacity: '0.4', text: 'Tekst' })
        }
      } finally {
        await page.close()
      }
    }
  }, 60_000)

  it('legger flatene tilbake slik de var når bildene blir for mange bytes', async () => {
    const page = await pageWith(3)
    try {
      const shots = vi.spyOn(page, 'screenshot')
      expect(await flattenBackdropFilters(page, { maxBytes: 10 })).toEqual({ flattened: 0, dropped: 3 })
      // Det stoppes ved første bilde som går over, ikke etter alle.
      expect(shots).toHaveBeenCalledTimes(1)
      for (const card of await state(page)) {
        expect(card).toEqual({ filter: 'none', image: 'none', fillOpacity: '0.4', text: 'Tekst' })
      }
    } finally {
      await page.close()
    }
  }, 60_000)

  it('lager PDF-en med en advarsel i stedet for å avvise den når uskarpheten ikke får plass', async () => {
    const print = chromiumPdfPrinter({ browser: browserProvider })
    const request = { html: body(), width: 800, height: 600, fontFamilies: [] }
    const within = await print({ ...request, maxImagePixels: 2 * backdropPixels(CARD) })
    expect(within.warnings).not.toContain(BACKDROP_DROPPED_WARNING)
    const over = await print({ ...request, maxImagePixels: 2 * backdropPixels(CARD) - 1 })
    expect(over.warnings).toContain(BACKDROP_DROPPED_WARNING)
    expect(Buffer.from(over.bytes.subarray(0, 5)).toString()).toBe('%PDF-')
    // Uten bildene av uskarpheten er PDF-en mindre.
    expect(over.bytes.byteLength).toBeLessThan(within.bytes.byteLength)
  }, 60_000)

  it('tegner filteret i en aksentpille inn som et ekte lag, med lysstyrken og teksten som før (§ 14.4)', async () => {
    // Slidens egne regler: pillen tegnes med `::before` (filter) og `::after` (fyll).
    const css = readFileSync(new URL('../styles/slide.css', import.meta.url), 'utf8')
    const html = `<!doctype html><html><head><style>${css}</style><style>body{margin:0;width:800px;height:600px;background:#404040}</style></head>
      <body><div data-accent-surface="filter" style="--slaids-accent-opacity:0;--slaids-accent-blur:0px;--slaids-accent-brightness:2;padding:40px">
        <div class="rich-doc"><h1 style="width:300px;height:60px;margin:0">Pille</h1></div>
      </div></body></html>`
    opened = await browserProvider()
    const page = await opened.newPage()
    try {
      await page.setViewport({ width: 800, height: 600 })
      await page.setContent(html)
      expect(await flattenBackdropFilters(page)).toEqual({ flattened: 1, dropped: 0 })
      const heading = await page.$eval('h1', (element) => ({
        before: getComputedStyle(element, '::before').content,
        layer: getComputedStyle(element.querySelector('.surface-layer--filter')!).backgroundImage.includes('data:image/jpeg'),
        text: element.textContent,
      }))
      expect(heading).toEqual({ before: 'none', layer: true, text: 'Pille' })
      // Det som nå tegnes uten filter, er den mørke bakgrunnen gjort dobbelt så lys.
      const shot = await page.screenshot({ clip: { x: 60, y: 60, width: 1, height: 1 }, encoding: 'base64', type: 'png' })
      const pixel = await page.evaluate(async (data) => {
        const image = new Image()
        image.src = `data:image/png;base64,${data}`
        await image.decode()
        const canvas = new OffscreenCanvas(1, 1)
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
      }, shot)
      for (const channel of pixel) expect(Math.abs(channel - 0x80)).toBeLessThanOrEqual(4)
    } finally {
      await page.close()
    }
  }, 60_000)
  it('tar verken teksten eller konturen i en aksentpille med i bildet bak den, og teksten beholder konturen (§ 14.4)', async () => {
    const css = readFileSync(new URL('../styles/slide.css', import.meta.url), 'utf8')
    // Hvit tekst med svart kontur, slik `pillTokenStyle` setter den når verken svart eller hvit holder.
    const html = `<!doctype html><html><head><style>${css}</style><style>body{margin:0;width:800px;height:600px;background:#404040}</style></head>
      <body><div data-accent-surface="filter" style="--slaids-accent-opacity:0;--slaids-accent-blur:0px;--slaids-accent-brightness:2;--slaids-heading-pill-stroke:4px;--slaids-heading-pill-text:#ffffff;--slaids-heading-font-size:72px;padding:40px">
        <div class="rich-doc"><h1 style="margin:0">Pille</h1></div>
      </div></body></html>`
    opened = await browserProvider()
    const page = await opened.newPage()
    try {
      await page.setViewport({ width: 800, height: 600 })
      await page.setContent(html)
      expect(await flattenBackdropFilters(page)).toEqual({ flattened: 1, dropped: 0 })
      const result = await page.$eval('h1', async (element) => {
        const layer = element.querySelector<HTMLElement>('.surface-layer--filter')!
        const url = /url\("?(data:image\/jpeg[^")]+)"?\)/.exec(getComputedStyle(layer).backgroundImage)![1]
        const image = new Image()
        image.src = url
        await image.decode()
        const canvas = new OffscreenCanvas(image.width, image.height)
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        const data = context.getImageData(0, 0, image.width, image.height).data
        // Midt i pillen, der bokstavene står – utenfor de runde hjørnene, som viser bakgrunnen uten filter.
        const { width, height } = image
        let darkest = 255
        let lightest = 0
        for (let y = Math.floor(height / 4); y < (3 * height) / 4; y++) {
          for (let x = Math.ceil(height / 2); x < width - height / 2; x++) {
            const i = 4 * (y * width + x)
            darkest = Math.min(darkest, data[i], data[i + 1], data[i + 2])
            lightest = Math.max(lightest, data[i], data[i + 1], data[i + 2])
          }
        }
        const style = getComputedStyle(element)
        return { darkest, lightest, stroke: style.webkitTextStrokeWidth, fill: style.webkitTextFillColor, text: element.textContent }
      })
      // Bildet er bare den mørke bakgrunnen gjort dobbelt så lys (#808080): ingen hvit tekst, ingen svart kontur.
      expect(result.darkest).toBeGreaterThanOrEqual(0x80 - 8)
      expect(result.lightest).toBeLessThanOrEqual(0x80 + 8)
      // Teksten over bildet er fortsatt tekst, med konturen.
      expect(result).toMatchObject({ stroke: '4px', fill: 'rgb(255, 255, 255)', text: 'Pille' })
    } finally {
      await page.close()
    }
  }, 60_000)

  describe('med lysstyrke', () => {
    it('tegner flatene med lysstyrke og utelater uskarpheten alene når ikke alt får plass', async () => {
      for (const budget of [{ maxPixels: backdropPixels(CARD) }, { maxSurfaces: 1 }]) {
        const page = await pageWith(MIXED)
        try {
          expect(await flattenBackdropFilters(page, budget)).toEqual({ flattened: 1, dropped: 1 })
          expect(await state(page)).toEqual([JPEG, SHARP])
        } finally {
          await page.close()
        }
      }
    }, 60_000)

    it('avviser PDF-en før noe bilde tas når flatene med lysstyrke ikke får plass', async () => {
      for (const budget of [{ maxPixels: backdropPixels(CARD) - 1 }, { maxSurfaces: 0 }]) {
        const page = await pageWith(MIXED)
        try {
          const shots = vi.spyOn(page, 'screenshot')
          await rejection(flattenBackdropFilters(page, budget))
          expect(shots).not.toHaveBeenCalled()
        } finally {
          await page.close()
        }
      }
    }, 60_000)

    it('beholder lysstyrken når bytene går over ved en flate med bare uskarphet, og avviser når de går over ved lysstyrken', async () => {
      // Hvor store bildene blir: flaten med lysstyrke tas først.
      const sizes: number[] = []
      const measured = await pageWith(MIXED)
      try {
        const shots = vi.spyOn(measured, 'screenshot')
        await flattenBackdropFilters(measured)
        for (const result of shots.mock.results) sizes.push(String(await result.value).length)
      } finally {
        await measured.close()
      }
      expect(sizes).toHaveLength(2)

      // Sent avbrudd ved uskarpheten alene: lysstyrken står, uskarpheten tas bort.
      const late = await pageWith(MIXED)
      try {
        const result = await flattenBackdropFilters(late, { maxBytes: sizes[0] + Math.floor(sizes[1] / 2) })
        expect(result).toEqual({ flattened: 1, dropped: 1 })
        expect(await state(late)).toEqual([JPEG, SHARP])
      } finally {
        await late.close()
      }

      // Sent avbrudd ved lysstyrken: avvist, etter ett bilde.
      const rejected = await pageWith(MIXED)
      try {
        const shots = vi.spyOn(rejected, 'screenshot')
        await rejection(flattenBackdropFilters(rejected, { maxBytes: sizes[0] - 1 }))
        expect(shots).toHaveBeenCalledTimes(1)
      } finally {
        await rejected.close()
      }
    }, 60_000)

    it('lager PDF-en med lysstyrken som bilde og teksten som tekst, eller avviser den', async () => {
      const print = chromiumPdfPrinter({ browser: browserProvider })
      const request = { html: body(MIXED), width: 800, height: 600, fontFamilies: [] }
      const kept = await print({ ...request, maxImagePixels: backdropPixels(CARD) })
      expect(kept.warnings).toContain(BACKDROP_DROPPED_WARNING)
      const pdf = Buffer.from(kept.bytes).toString('latin1')
      // Ett JPEG-bilde, av flaten med lysstyrke; teksten er skrevet med en font, ikke tegnet inn.
      expect(pdf.match(/\/DCTDecode/g)).toHaveLength(1)
      expect(pdf).toMatch(/\/FontFile2|\/FontDescriptor/)
      await rejection(print({ ...request, maxImagePixels: backdropPixels(CARD) - 1 }))
    }, 60_000)
  })
})
