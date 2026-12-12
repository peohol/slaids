/**
 * Skriftene er klare for tegnene som faktisk tegnes – også i referansene.
 *
 * Google deler en familie i filer etter tegnområde (`unicode-range`). Her
 * serveres hver familie slik: én fil for latin og én for kyrillisk, ekte
 * fontfiler, så det er nettleserens egen lasting og kontroll som prøves, ikke
 * en stubbet `check()`. Den kyrilliske filen hentes bare når en side tegner
 * kyrillisk, og testen bestemmer om den kommer, kommer sent eller feiler.
 */

import { readFileSync } from 'node:fs'
import { expect, familiesFrom, test, type Page } from './fixtures'
import { downloadPdf } from './pdfDownload'
import {
  addContentToZone,
  backToLibrary,
  choosePresentationAction,
  createPresentation,
  stage,
  toast,
  zoneRects,
} from './helpers'

const LATIN_URL = 'https://fonts.gstatic.com/s/slaids-split/latin.ttf'
const CYRILLIC_URL = 'https://fonts.gstatic.com/s/slaids-split/cyrillic.ttf'
const LATIN = readFileSync('/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf')
const CYRILLIC = readFileSync('/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf')
const CORS = { 'access-control-allow-origin': '*' }

type CyrillicFile = 'serve' | 'hold' | 'fail' | 'corrupt'

/** Familien delt i to filer etter tegnområde, slik Google leverer den. */
function splitFaceCss(family: string): string {
  const face = (url: string, range: string) =>
    `@font-face{font-family:'${family}';font-style:normal;font-weight:100 900;` +
    `font-display:swap;src:url('${url}') format('truetype');unicode-range:${range};}`
  return [face(LATIN_URL, 'U+0000-024F, U+2000-206F'), face(CYRILLIC_URL, 'U+0400-04FF')].join('\n')
}

async function routeSplitFonts(page: Page, cyrillic: CyrillicFile): Promise<{ release: () => void; requests: () => number }> {
  let release = (): void => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let requests = 0
  await page.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({
      contentType: 'text/css',
      headers: CORS,
      body: familiesFrom(route.request().url()).map(splitFaceCss).join('\n'),
    }),
  )
  await page.route(LATIN_URL, (route) => route.fulfill({ contentType: 'font/ttf', headers: CORS, body: LATIN }))
  await page.route(CYRILLIC_URL, async (route) => {
    requests += 1
    if (cyrillic === 'hold') await held
    if (cyrillic === 'fail') return route.abort('failed')
    return route.fulfill({
      contentType: 'font/ttf',
      headers: CORS,
      // En fil som kommer, men ikke er en font: nettleseren kan ikke bruke den.
      body: cyrillic === 'corrupt' ? Buffer.from('ikke en font') : CYRILLIC,
    })
  })
  return { release, requests: () => requests }
}

/** Et kort med en påstand som siterer en kilde med kyrillisk forfatter og tittel. */
async function citeCyrillicSource(page: Page): Promise<void> {
  const [zone] = await zoneRects(page)
  await addContentToZone(page, zone.id, 'untitled-card')
  await stage(page).locator('.subfield .tiptap').first().click()
  await page.keyboard.type('Påstand med kilde ')
  await page.getByTestId('insert-reference').click()
  const references = page.getByTestId('reference-modal')
  await references.getByTestId('reference-title').fill('Исследование')
  await references.getByLabel('Forfatter(e)').fill('Иванов, Пётр')
  await references.getByTestId('save-reference').click()
  await references.getByRole('button', { name: 'Lukk', exact: true }).click()
  await expect(page.getByTestId('filmstrip-derived')).toHaveCount(1)
}

test.describe('skriftene og tegnene som tegnes', () => {
  test('editoren er ikke klar før filen for nye tegn i en referanse er lastet', { tag: '@omr-eksport' }, async ({ page }) => {
    const route = await routeSplitFonts(page, 'hold')
    await createPresentation(page, 'Kyrillisk kilde')
    const editor = page.getByTestId('editor')
    await expect(editor).toHaveAttribute('data-fonts', 'ready')

    await citeCyrillicSource(page)
    // Familien er lastet, men ikke filen for de kyrilliske tegnene.
    await expect.poll(route.requests).toBeGreaterThan(0)
    await expect(editor).toHaveAttribute('data-fonts', 'pending')

    route.release()
    await expect(editor).toHaveAttribute('data-fonts', 'ready')
  })

  test('editoren sier fra når filen for nye tegn ikke kan lastes', { tag: '@omr-eksport' }, async ({ page }) => {
    await routeSplitFonts(page, 'fail')
    await createPresentation(page, 'Kyrillisk uten fil')
    await expect(page.getByTestId('editor')).toHaveAttribute('data-fonts', 'ready')

    await citeCyrillicSource(page)
    await expect(page.getByTestId('editor')).toHaveAttribute('data-fonts', 'failed')
    await expect(toast(page, 'kunne ikke lastes')).toBeVisible()
  })

  test('PDF-en eksporteres med de kyrilliske tegnene i referansen', { tag: '@omr-eksport' }, async ({ page }) => {
    await routeSplitFonts(page, 'serve')
    await createPresentation(page, 'Kyrillisk PDF')
    await citeCyrillicSource(page)
    await expect(page.getByTestId('editor')).toHaveAttribute('data-fonts', 'ready')
    await backToLibrary(page)

    const pdf = await downloadPdf(page, 'kyrillisk-pdf.pdf')
    expect([...pdf.matchAll(/\/Type\s*\/Page\b/g)]).toHaveLength(3)
  })

  test('PDF-en eksporteres ikke med reservefonten når filen for referansens tegn ikke virker', { tag: '@omr-eksport' }, async ({ page }) => {
    await routeSplitFonts(page, 'corrupt')
    await createPresentation(page, 'Kyrillisk uten font')
    await citeCyrillicSource(page)
    await backToLibrary(page)

    let downloads = 0
    page.on('download', () => {
      downloads += 1
    })
    await choosePresentationAction(page, 'export-presentation-pdf')
    // Sidene med latinsk tekst er klare; referansesiden (side 3) er det ikke.
    await expect(toast(page, 'Skrifttypene for side 3 er ikke klare')).toBeVisible()
    await expect(page.getByTestId('pdf-export-status')).toHaveCount(0)
    expect(downloads).toBe(0)
  })
})
