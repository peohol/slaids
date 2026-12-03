/**
 * PDF med gjennomsiktige og uskarpe kort (§ 14.3, etappe 1).
 *
 * Serverens PDF skrives av Chromium (`src/render/chromium.ts`), som ikke kan
 * skrive `backdrop-filter` til PDF. `flattenBackdropFilters` tegner da den
 * uskarpe flaten inn som et bilde bak fyllet; teksten forblir tekst. Her prøves
 * det på prøvesidens ekte slide, og «Bilde-PDF»-veien (html-to-image) ved siden
 * av. Resultatene skrives til `TRIAL_OUT` (standard: `trial-results/pdf`).
 */

import { execFileSync } from 'node:child_process'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import puppeteer, { type Page } from 'puppeteer-core'
import { decode } from 'fast-png'
import { describe, expect, it } from 'vitest'
import { flattenBackdropFilters } from '../../src/render/chromium'

const LAB = process.env.LAB_URL ?? 'http://localhost:4181/'
const OUT = process.env.TRIAL_OUT ?? 'trial-results/pdf'
const CHROMIUM = process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium/chrome-linux64/chrome'

const CASES = {
  'pdf-tab-pattern': 'bg=pattern&style=tab&cards=6&kinds=mixed&align=mixed&o=0.5&b=16&to=0.7&tb=16',
  'pdf-joined-mesh': 'bg=mesh&style=joined&cards=8&kinds=mixed&o=0.4&b=24&to=0.6&tb=24',
  'pdf-floating-24': 'bg=pattern&style=floating&cards=24&kinds=mixed&o=0.3&b=16&to=0.5&tb=16',
}

function meanDifference(a: Uint8Array | Uint8ClampedArray | Uint16Array, b: typeof a, channelsA: number, channelsB: number, pixels: number): number {
  let sum = 0
  for (let i = 0; i < pixels; i++) {
    for (let c = 0; c < 3; c++) sum += Math.abs(a[i * channelsA + c] - b[i * channelsB + c])
  }
  return sum / (pixels * 3)
}

async function open(page: Page, query: string): Promise<void> {
  await page.setViewport({ width: 1600, height: 900, deviceScaleFactor: 1 })
  await page.goto(`${LAB}?${query}&bare=1&scale=1`)
  await page.waitForFunction(() => window.__lab !== undefined)
  await page.evaluate(() => document.fonts.ready)
  await new Promise((resolve) => setTimeout(resolve, 900))
}

describe('PDF med gjennomsiktige og uskarpe kort', () => {
  it('skriver begge eksportveiene for prøvesidens slider', async () => {
    mkdirSync(OUT, { recursive: true })
    const browser = await puppeteer.launch({ executablePath: CHROMIUM, headless: true, args: ['--no-sandbox'] })
    const report: Record<string, unknown> = {}
    try {
      for (const [name, query] of Object.entries(CASES)) {
        const page = await browser.newPage()
        await open(page, query)
        await page.emulateMediaType('screen')
        const screen = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1600, height: 900 } })
        writeFileSync(join(OUT, `${name}-skjerm.png`), screen)

        // «Bilde-PDF»: html-to-image i nettleseren.
        const raster = await page.evaluate(() => window.__lab!.rasterize())
        const rasterPng = Buffer.from(raster.split(',')[1], 'base64')
        writeFileSync(join(OUT, `${name}-bilde-pdf.png`), rasterPng)

        // Serverens PDF: filterlagene tegnes inn som bilder, så skrives PDF-en.
        const started = Date.now()
        const flattened = await flattenBackdropFilters(page)
        const flattenMs = Date.now() - started
        const pdf = await page.pdf({ width: '1600px', height: '900px', printBackground: true, pageRanges: '1' })
        const pdfPath = join(OUT, `${name}.pdf`)
        writeFileSync(pdfPath, pdf)
        execFileSync('pdftoppm', ['-png', '-r', '72', '-singlefile', '-scale-to-x', '1600', '-scale-to-y', '900', pdfPath, join(OUT, `${name}-pdf`)])
        const text = execFileSync('pdftotext', [pdfPath, '-']).toString()
        const images = execFileSync('pdfimages', ['-list', pdfPath]).toString().trim().split('\n').length - 2

        const a = decode(screen)
        const pdfPng = decode(execFileSync('cat', [join(OUT, `${name}-pdf.png`)]))
        const r = decode(rasterPng)
        const pixels = 1600 * 900
        report[name] = {
          filterLayers: flattened,
          flattenMs,
          pdfKb: Math.round(statSync(pdfPath).size / 1024),
          pdfImages: images,
          textKept: /Skarp\s+tekst/.test(text) && /Tekst\s+og\s+innhold/.test(text),
          meanDiffPdfVsScreen: Number(meanDifference(a.data, pdfPng.data, a.channels, pdfPng.channels, pixels).toFixed(2)),
          meanDiffRasterVsScreen: r.width === 1600 ? Number(meanDifference(a.data, r.data, a.channels, r.channels, pixels).toFixed(2)) : null,
        }
        await page.close()
      }
    } finally {
      await browser.close()
    }
    writeFileSync(join(OUT, 'pdf-results.json'), JSON.stringify(report, null, 2))
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    expect(Object.values(report).every((r) => (r as { textKept: boolean }).textKept)).toBe(true)
  })
})
