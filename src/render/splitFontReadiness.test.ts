// @vitest-environment node
/**
 * Den hodeløse tegningens svar på «er skriftene klare» gjelder teksten siden
 * faktisk tegner, med en ekte nettleser og en ekte font delt etter tegnområde.
 *
 * Google deler en familie i filer etter `unicode-range`. Uten tekst laster og
 * kontrollerer `document.fonts` bare filen for mellomrom, så en side med
 * kyrillisk i en referanse ble meldt klar mens den kyrilliske filen manglet –
 * og tegnet med reservefonten. Her er den latinske filen innebakt og den
 * kyrilliske hentet over «nettet», som testen styrer.
 */

import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import puppeteer, { type Browser } from 'puppeteer-core'
import { SYMBOL_FALLBACK_WEB_FONT } from '../domain/fonts'
import { resolveExecutable, waitForFonts } from './chromium'

const BROWSER_TIMEOUT_MS = 120_000
const FAMILY = 'Inter'
const CYRILLIC_URL = 'https://fonts.gstatic.com/s/split-test/cyrillic.ttf'

const LATIN = readFileSync('/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf').toString('base64')
const CYRILLIC = readFileSync('/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf')

/** Familien slik Google leverer den: én fil per tegnområde, og symbolfonten. */
function page(text: string): string {
  const face = (family: string, src: string, range: string) =>
    `@font-face{font-family:'${family}';font-weight:100 900;src:${src};unicode-range:${range};}`
  const latin = `url(data:font/ttf;base64,${LATIN}) format('truetype')`
  return `<!doctype html><html><head><style>
    ${face(FAMILY, latin, 'U+0000-00FF')}
    ${face(FAMILY, `url(${CYRILLIC_URL}) format('truetype')`, 'U+0400-04FF')}
    ${face(SYMBOL_FALLBACK_WEB_FONT, latin, 'U+2190-21FF')}
    body { font-family: '${FAMILY}', sans-serif; }
  </style></head><body><p>${text}</p></body></html>`
}

let browser: Browser

beforeAll(async () => {
  const resolved = await resolveExecutable(process.env as Record<string, string | undefined>)
  browser = await puppeteer.launch({ executablePath: resolved.executablePath, args: resolved.args, headless: true })
}, BROWSER_TIMEOUT_MS)

afterAll(async () => {
  await browser?.close()
})

/** Svaret for en side med denne teksten, når den kyrilliske filen lastes eller feiler. */
async function ready(text: string, cyrillic: 'serve' | 'fail'): Promise<boolean> {
  const tab = await browser.newPage()
  try {
    await tab.setRequestInterception(true)
    tab.on('request', (request) => {
      if (request.url() !== CYRILLIC_URL) return void request.continue()
      if (cyrillic === 'fail') return void request.abort('failed')
      return void request.respond({ status: 200, contentType: 'font/ttf', body: CYRILLIC })
    })
    await tab.setContent(page(text), { waitUntil: 'load' })
    return await waitForFonts(tab, [FAMILY], 5_000)
  } finally {
    await tab.close()
  }
}

describe('skriftene i den hodeløse tegningen', () => {
  it(
    'er klare for latinsk tekst selv om den kyrilliske filen ikke kan lastes',
    async () => {
      expect(await ready('Blåbærsyltetøy', 'fail')).toBe(true)
    },
    BROWSER_TIMEOUT_MS,
  )

  it(
    'er ikke klare når siden tegner kyrillisk og filen for det ikke kan lastes',
    async () => {
      expect(await ready('Иванов, Пётр (2021)', 'fail')).toBe(false)
    },
    BROWSER_TIMEOUT_MS,
  )

  it(
    'er klare når filen for de kyrilliske tegnene er lastet',
    async () => {
      expect(await ready('Иванов, Пётр (2021)', 'serve')).toBe(true)
    },
    BROWSER_TIMEOUT_MS,
  )
})
