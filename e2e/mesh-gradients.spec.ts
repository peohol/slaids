import { expect, test, type Locator, type Page } from './fixtures'
import { decodePng } from '../src/render/png'
import { showThemeTab, themeWorkspace, backToLibrary, choosePresentationAction, stage, toast, waitForSaved, closeTheme, showThemeExample } from './helpers'
import { downloadPdf, pdfImages, routeExportFonts } from './pdfDownload'

/**
 * Mesh-gradienter som fyll (§ 14.2, etappe 1), prøvd i en ekte nettleser.
 *
 * Det enhetstestene ikke kan: at den delte WebGL-tegneren lager stillbildet i
 * en ekte nettleser, at det står på sliden som et bilde (ikke en flat farge),
 * at det overlever en omlasting og presentasjonsmodus, og at mesh-gradientene
 * finnes for alle i fargevelgeren.
 */

const SCREENSHOTS = process.env.MESH_SCREENSHOTS
const AURORA = '[data-gradient-id="builtin:mesh-aurora"]'

async function newDeck(page: Page, path: string): Promise<void> {
  await page.goto(path)
  await page.getByTestId('new-presentation').click()
  await page.getByTestId('presentation-title-input').fill('Mesh')
  await page.getByTestId('create-presentation').click()
  await expect(themeWorkspace(page)).toBeVisible()
  await showThemeTab(page, 'colors')
}

const backgroundImage = (target: Locator) => target.evaluate((node) => getComputedStyle(node).backgroundImage)

/** Hvor mange ulike farger et skjermbilde av elementet har: en flat farge har nesten én. */
async function distinctColors(page: Page, target: Locator): Promise<number> {
  const png = await target.screenshot()
  return page.evaluate(async (base64) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
    const canvas = new OffscreenCanvas(image.width, image.height)
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    const colors = new Set<number>()
    // Grovt: de øverste 5 bitene per kanal, så støy og kantutjevning ikke teller.
    for (let i = 0; i < data.length; i += 16) colors.add(((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3))
    return colors.size
  }, png.toString('base64'))
}

async function chooseAuroraForFront(page: Page): Promise<void> {
  await page.getByTestId('theme-front-background').click()
  const picker = page.locator('.popover').getByTestId('fill-picker')
  await picker.getByTestId('fill-mode-gradient').click()
  await picker.locator(AURORA).click()
  await expect(picker.locator(AURORA)).toHaveAttribute('aria-pressed', 'true')
}

test.describe('mesh-gradienter', () => {
  test('finnes for alle i fargevelgeren', { tag: '@omr-tema' }, async ({ page }) => {
    await newDeck(page, '/')
    await page.getByTestId('theme-front-background').click()
    const picker = page.locator('.popover').getByTestId('fill-picker')
    await picker.getByTestId('fill-mode-gradient').click()
    await expect(picker.locator('[data-gradient-id="builtin:hav"]')).toBeVisible()
    await expect(picker.locator('[data-gradient-id^="builtin:mesh-"]')).toHaveCount(6)
    await expect(picker.getByTestId('fill-mesh-new')).toBeVisible()
    await expect(picker.getByTestId('fill-mesh-import')).toBeVisible()
  })

  test('fyller forsiden med et stillbilde som står seg etter omlasting og i presentasjonsmodus', { tag: ['@pr', '@omr-tema'] }, async ({ page }) => {
    await newDeck(page, '/')
    await showThemeExample(page)
    const preview = page.getByTestId('theme-preview').locator('.slide').first()
    await chooseAuroraForFront(page)
    // Fargeprøvene og forhåndsvisningen er bilder fra den delte tegneren.
    await expect.poll(() => backgroundImage(preview)).toMatch(/^url\("blob:/)
    if (SCREENSHOTS) await page.locator('.popover').screenshot({ path: `${SCREENSHOTS}/velger-mesh.png` })
    await page.keyboard.press('Escape')
    await closeTheme(page)
    await waitForSaved(page)

    const slide = stage(page).locator('.slide').first()
    await expect.poll(() => backgroundImage(slide)).toMatch(/^url\("blob:/)
    expect(await distinctColors(page, slide)).toBeGreaterThan(40)
    if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/redigering.png` })

    // Fyllet er lagret som en definisjon og tegnes på nytt etter en omlasting.
    await page.reload()
    await expect(stage(page)).toBeVisible()
    await expect.poll(() => backgroundImage(stage(page).locator('.slide').first())).toMatch(/^url\("blob:/)

    await page.keyboard.press('F5')
    const shown = page.getByTestId('present-view').locator('.slide').first()
    await expect(shown).toBeVisible()
    await expect.poll(() => backgroundImage(shown)).toMatch(/^url\("blob:/)
    if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/presentasjon.png` })
    await page.keyboard.press('Escape')
  })

  test('den lokale PDF-eksporten har stillbildet, likt det som vises', { tag: ['@omr-tema', '@omr-eksport'] }, async ({ page }) => {
    await routeExportFonts(page)
    await newDeck(page, '/')
    await chooseAuroraForFront(page)
    await page.keyboard.press('Escape')
    await closeTheme(page)
    await waitForSaved(page)
    // Forsiden på scenen, til sammenligning.
    await page.getByTestId('filmstrip-item').first().click()
    const slide = stage(page).locator('.slide').first()
    await expect.poll(() => backgroundImage(slide)).toMatch(/^url\("blob:/)
    const shown = decodePng(await slide.screenshot())
    await backToLibrary(page)

    const [front] = pdfImages(await downloadPdf(page, 'mesh.pdf'))
    expect(front.width / front.height).toBeCloseTo(16 / 9, 2)
    // Fire punkter nær hjørnene, unna tittelen: like på skjermen og i PDF-en, og ulike innbyrdes.
    const corners = [[0.06, 0.08], [0.94, 0.08], [0.06, 0.92], [0.94, 0.92]] as const
    const sample = (bitmap: typeof front, [x, y]: readonly [number, number]) =>
      bitmap.at(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height)).slice(0, 3)
    for (const corner of corners) {
      const [pdf, screen] = [sample(front, corner), sample(shown, corner)]
      pdf.forEach((value, channel) => expect(Math.abs(value - screen[channel]), JSON.stringify({ corner, pdf, screen })).toBeLessThanOrEqual(12))
    }
    const colors = corners.map((corner) => sample(front, corner))
    const spread = Math.max(...colors.flatMap((a) => colors.map((b) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0))))
    expect(spread).toBeGreaterThan(60)
  })

  test('den lokale PDF-eksporten stopper med en forklaring når et stillbilde ikke kan leses', { tag: ['@omr-tema', '@omr-eksport'] }, async ({ page }) => {
    await routeExportFonts(page)
    await newDeck(page, '/')
    await chooseAuroraForFront(page)
    await page.keyboard.press('Escape')
    await closeTheme(page)
    await waitForSaved(page)
    const slide = stage(page).locator('.slide').first()
    await expect.poll(() => backgroundImage(slide)).toMatch(/^url\("blob:/)
    const shown = await page.evaluate(() =>
      [...document.querySelectorAll('[style*="blob:"]')].flatMap((element) => [...(element.getAttribute('style') ?? '').matchAll(/blob:[^"')]+/g)].map(([url]) => url)),
    )
    expect(shown.length).toBeGreaterThan(0)
    await backToLibrary(page)
    // Bildene ødelegges bak hurtiglagerets rygg: adressene finnes, men kan ikke leses.
    await page.evaluate((urls) => urls.forEach((url) => URL.revokeObjectURL(url)), shown)
    let downloads = 0
    page.on('download', () => void (downloads += 1))
    await choosePresentationAction(page, 'export-presentation-pdf')
    await expect(toast(page, 'Et bilde kunne ikke tegnes. PDF-en ble ikke eksportert.')).toBeVisible()
    await expect(page.getByTestId('pdf-export-status')).toHaveCount(0)
    expect(downloads).toBe(0)
  })

  test.describe('på en telefon', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

    test('tegnes også her', { tag: ['@omr-tema', '@omr-mobil'] }, async ({ page }) => {
      await newDeck(page, '/')
      await chooseAuroraForFront(page)
      await page.keyboard.press('Escape')
      await closeTheme(page)
      const slide = stage(page).locator('.slide').first()
      await expect.poll(() => backgroundImage(slide)).toMatch(/^url\("blob:/)
      expect(await distinctColors(page, slide)).toBeGreaterThan(40)
      if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/telefon.png` })
    })
  })
})
