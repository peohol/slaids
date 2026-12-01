// @vitest-environment node
/**
 * Bildene i PDF-en tegnes i den størrelsen de vises: fotografier komprimert
 * med tap blir JPEG, PNG og gjennomsiktige bilder forblir tapsfrie, og SVG
 * røres ikke.
 */

import { afterAll, describe, expect, it } from 'vitest'
import type { Browser } from 'puppeteer-core'
import { sharedBrowser } from './chromium'
import { compactImages } from './pdfImages'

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
})
