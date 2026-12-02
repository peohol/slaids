// @vitest-environment node
/**
 * Bildene i PDF-en tegnes i den størrelsen de vises: fotografier komprimert
 * med tap blir JPEG, PNG og gjennomsiktige bilder forblir tapsfrie, og SVG
 * røres ikke.
 */

import { afterAll, describe, expect, it } from 'vitest'
import type { Browser } from 'puppeteer-core'
import { chromiumPdfPrinter, sharedBrowser } from './chromium'
import { encodePng } from './pdfParity'
import { compactImages, requireImages } from './pdfImages'
import { PdfContentError, type DocumentFile } from './rasterize'

const browserProvider = sharedBrowser(process.env as Record<string, string | undefined>)
let opened: Browser | null = null
afterAll(async () => {
  await opened?.close().catch(() => undefined)
})

const describeWithBrowser = process.platform === 'linux' ? describe : describe.skip

describeWithBrowser('bildene i PDF-en', () => {
  it('skalerer ned og skriver om bare det som lønner seg', async () => {
    opened = await browserProvider()
    const page = await opened.newPage()
    try {
      await page.setContent('<body style="margin:0"></body>')
      await page.evaluate(async () => {
        const make = (width: number, height: number, alpha: boolean, type: string): string => {
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const context = canvas.getContext('2d')!
          const gradient = context.createLinearGradient(0, 0, width, height)
          gradient.addColorStop(0, alpha ? 'rgba(200, 40, 40, 0.5)' : '#c82828')
          gradient.addColorStop(1, '#2840c8')
          context.fillStyle = gradient
          context.fillRect(0, 0, width, height)
          return canvas.toDataURL(type)
        }
        const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1000"><rect width="2000" height="1000" fill="red"/></svg>')}`
        const photo = make(2400, 1600, false, 'image/png')
        const images: Array<[string, string, number]> = [
          ['photo', photo, 300],
          ['photo-again', photo, 600],
          ['webp', make(2400, 1600, false, 'image/webp'), 300],
          ['transparent', make(2400, 1600, true, 'image/png'), 300],
          ['small', make(200, 100, false, 'image/png'), 300],
          ['svg', svg, 300],
          ['hidden', make(2400, 1500, false, 'image/png'), 0],
        ]
        for (const [id, src, width] of images) {
          const image = document.createElement('img')
          image.id = id
          image.src = src
          image.style.width = `${width}px`
          if (width === 0) image.style.display = 'none'
          document.body.append(image)
        }
        await Promise.all([...document.images].map((image) => image.decode()))
      })

      const result = await compactImages(page)
      const images = await page.evaluate(() =>
        Object.fromEntries(
          [...document.images].map((image) => [
            image.id,
            { type: /^data:([^;]+)/.exec(image.src)?.[1], width: image.naturalWidth },
          ]),
        ),
      )

      // Brukt i 300 og 600 px: to enhetspiksler per CSS-piksel av det største.
      expect(images.photo).toEqual({ type: 'image/png', width: 1200 })
      expect(images['photo-again']).toEqual(images.photo)
      expect(images.webp).toEqual({ type: 'image/jpeg', width: 600 })
      expect(images.transparent).toEqual({ type: 'image/png', width: 600 })
      // Allerede liten nok, vektor, eller ikke vist: uendret.
      expect(images.small).toEqual({ type: 'image/png', width: 200 })
      expect(images.svg?.type).toBe('image/svg+xml')
      expect(images.hidden).toEqual({ type: 'image/png', width: 2400 })
      expect(result.rewritten).toBe(3)
      expect(result.bytesAfter).toBeLessThan(result.bytesBefore)
    } finally {
      await page.close()
    }
  }, 60_000)

  it('avviser et bilde som ikke kan vises, og bilder over grensen for bildeareal', async () => {
    opened = await browserProvider()
    const page = await opened.newPage()
    try {
      const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 100
        canvas.height = 50
        canvas.getContext('2d')!.fillRect(0, 0, 100, 50)
        return canvas.toDataURL('image/png')
      })
      const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>').toString('base64')}`
      const documentWith = async (sources: string[]) => {
        await page.setContent(`<body>${sources.map((src) => `<img src="${src}" style="width:50px">`).join('')}</body>`)
        await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode().catch(() => undefined))))
      }

      await documentWith([png, svg])
      await expect(requireImages(page, 5000)).resolves.toBeUndefined()
      // Samme bilde to ganger regnes én gang.
      await documentWith([png, png])
      await expect(requireImages(page, 5000)).resolves.toBeUndefined()
      await expect(requireImages(page, 4999)).rejects.toMatchObject({ code: 'PDF_TOO_LARGE' })

      for (const broken of ['data:image/png;base64,iVBORw0KGgoAAAAA', 'data:image/jpeg;base64,']) {
        await documentWith([png, broken])
        const refused = requireImages(page)
        await expect(refused).rejects.toBeInstanceOf(PdfContentError)
        await expect(refused).rejects.toMatchObject({ code: 'PDF_ASSET_MISSING' })
      }
    } finally {
      await page.close()
    }
  }, 60_000)

  it('regner med bakgrunnsbildene i CSS (stillbildene av mesh-gradientene), hver ulik adresse én gang', async () => {
    opened = await browserProvider()
    const page = await opened.newPage()
    try {
      // To varianter av samme bilde, som et heldekkende fyll og en bildetekst med gjennomsiktighet.
      const [opaque, translucent] = await page.evaluate(() =>
        [1, 0.5].map((alpha) => {
          const canvas = document.createElement('canvas')
          canvas.width = 100
          canvas.height = 50
          const context = canvas.getContext('2d')!
          context.fillStyle = `rgba(20, 90, 160, ${alpha})`
          context.fillRect(0, 0, 100, 50)
          return canvas.toDataURL('image/png')
        }),
      )
      const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>').toString('base64')}`
      const documentWith = async (backgrounds: string[], images: string[] = []) => {
        await page.setContent(
          `<body>${backgrounds.map((src) => `<div style="width:50px;height:50px;background:url('${src}') center / cover, linear-gradient(red, blue)"></div>`).join('')}${images.map((src) => `<img src="${src}" style="width:50px">`).join('')}</body>`,
        )
      }

      // Samme bakgrunn på flere flater, og det samme bildet som <img>, regnes én gang; SVG og gradienter ikke.
      await documentWith([opaque, opaque, svg], [opaque])
      await expect(requireImages(page, 5000)).resolves.toBeUndefined()
      await expect(requireImages(page, 4999)).rejects.toMatchObject({ code: 'PDF_TOO_LARGE' })
      // To varianter er to bilder.
      await documentWith([opaque, translucent])
      await expect(requireImages(page, 10_000)).resolves.toBeUndefined()
      await expect(requireImages(page, 9999)).rejects.toMatchObject({ code: 'PDF_TOO_LARGE' })
      // En bakgrunn som ikke kan dekodes, gir ingen PDF.
      await documentWith([opaque, 'data:image/png;base64,iVBORw0KGgoAAAAA'])
      await expect(requireImages(page)).rejects.toMatchObject({ code: 'PDF_ASSET_MISSING' })
    } finally {
      await page.close()
    }
  }, 60_000)

  it('skriver aldri ut et dokument med et bilde som ikke kan vises', async () => {
    const print = chromiumPdfPrinter({ browser: browserProvider })
    const request = (src: string) => ({
      html: `<!doctype html><html><head><style>@page{size:1600px 900px;margin:0}body{margin:0}</style></head><body><img src="${src}" style="width:400px"></body></html>`,
      width: 1600,
      height: 900,
      fontFamilies: [],
    })
    await expect(print(request('data:image/png;base64,iVBORw0KGgoAAAAA'))).rejects.toMatchObject({ code: 'PDF_ASSET_MISSING' })
  }, 60_000)

  describe('utskriften', () => {
    const page = (body: string) =>
      `<!doctype html><html><head><style>@page{size:1600px 900px;margin:0}body{margin:0}</style></head><body>${body}</body></html>`
    const png = encodePng(64, 32, new Uint8Array(64 * 32 * 3).fill(90))
    const files = (bytes: Uint8Array): Map<string, DocumentFile> => new Map([['/files/a', { mimeType: 'image/png', bytes }]])
    const request = (body: string, served: Map<string, DocumentFile>) => ({
      html: page(body),
      width: 1600,
      height: 900,
      fontFamilies: [],
      files: served,
    })

    it('henter et bilde som står mange steder, fra filene som følger med dokumentet', async () => {
      const print = chromiumPdfPrinter({ browser: browserProvider })
      const body =
        '<img src="/files/a" style="width:40px">'.repeat(30) +
        '<div style="width:40px;height:20px;background:url(/files/a) 0 0/100% 100%"></div>'
      const printed = await print(request(body, files(png)))
      expect(new TextDecoder().decode(printed.bytes.subarray(0, 5))).toBe('%PDF-')
      await expect(print(request(body, files(png.subarray(0, 40))))).rejects.toMatchObject({ code: 'PDF_ASSET_MISSING' })
    }, 60_000)

    it('lukker fanen og gir opp når eksporten avbrytes', async () => {
      const browser = await browserProvider()
      const before = (await browser.pages()).length
      const print = chromiumPdfPrinter({ browser: browserProvider })
      const abort = new AbortController()
      // Avbrutt idet fanen åpnes, før noe er lastet.
      browser.once('targetcreated', () => abort.abort())
      const printing = print({ ...request('<img src="/files/a">', files(png)), signal: abort.signal })
      await expect(printing).rejects.toBeDefined()
      expect((await browser.pages()).length).toBe(before)
    }, 60_000)
  })
})
