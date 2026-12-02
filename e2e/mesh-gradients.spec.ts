import { expect, test, type Locator, type Page } from './fixtures'
import { stage, waitForSaved } from './helpers'

/**
 * Mesh-gradienter som fyll (§ 14.2, etappe 1), prøvd i en ekte nettleser.
 *
 * Det enhetstestene ikke kan: at den delte WebGL-tegneren lager stillbildet i
 * en ekte nettleser, at det står på sliden som et bilde (ikke en flat farge),
 * at det overlever en omlasting og presentasjonsmodus, og at mesh-gradientene
 * bare finnes i prøven (`?mesh`) til de slippes.
 */

const SCREENSHOTS = process.env.MESH_SCREENSHOTS
const AURORA = '[data-gradient-id="builtin:mesh-aurora"]'

async function newDeck(page: Page, path: string): Promise<void> {
  await page.goto(path)
  await page.getByTestId('new-presentation').click()
  await page.getByTestId('presentation-title-input').fill('Mesh')
  await page.getByTestId('create-presentation').click()
  await expect(page.getByTestId('theme-modal')).toBeVisible()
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
  test('finnes ikke uten prøven', { tag: '@pr' }, async ({ page }) => {
    await newDeck(page, '/')
    await page.getByTestId('theme-front-background').click()
    const picker = page.locator('.popover').getByTestId('fill-picker')
    await picker.getByTestId('fill-mode-gradient').click()
    await expect(picker.locator('[data-gradient-id="builtin:hav"]')).toBeVisible()
    await expect(picker.locator('[data-gradient-id^="builtin:mesh-"]')).toHaveCount(0)
  })

  test('fyller forsiden med et stillbilde som står seg etter omlasting og i presentasjonsmodus', { tag: '@pr' }, async ({ page }) => {
    await newDeck(page, '/?mesh')
    const preview = page.getByTestId('theme-preview').locator('.slide').first()
    await chooseAuroraForFront(page)
    // Fargeprøvene og forhåndsvisningen er bilder fra den delte tegneren.
    await expect.poll(() => backgroundImage(preview)).toMatch(/^url\("blob:/)
    if (SCREENSHOTS) await page.locator('.popover').screenshot({ path: `${SCREENSHOTS}/velger-mesh.png` })
    await page.keyboard.press('Escape')
    await page.getByTestId('theme-done').click()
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

  test.describe('på en telefon', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

    test('tegnes også her', { tag: '@pr' }, async ({ page }) => {
      await newDeck(page, '/?mesh')
      await chooseAuroraForFront(page)
      await page.keyboard.press('Escape')
      await page.getByTestId('theme-done').click()
      const slide = stage(page).locator('.slide').first()
      await expect.poll(() => backgroundImage(slide)).toMatch(/^url\("blob:/)
      expect(await distinctColors(page, slide)).toBeGreaterThan(40)
      if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/telefon.png` })
    })
  })
})
