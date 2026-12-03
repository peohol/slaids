import { expect, test, type Locator, type Page } from './fixtures'
import { addContentToZone, stage, waitForSaved, zoneRects } from './helpers'

/**
 * Animerte mesh-gradienter (§ 14.2, etappe 3), prøvd i en ekte nettleser.
 *
 * Det enhetstestene ikke kan: at animatoren legger et lerret som faktisk
 * beveger seg, oppå stillbildet på scenen i editoren og i presentasjonen – og
 * ingen andre steder –, at «redusert bevegelse» og en nettleser uten WebGL 2
 * gir stillbildet, og at editorens «Animer», avspilling, «Ny variasjon» og
 * «Frys» virker og er ett angresteg hver.
 */

const SCREENSHOTS = process.env.MESH_SCREENSHOTS
const LAYER = '.mesh-animation-layer'

const undo = (page: Page) => page.keyboard.press('Control+z')
const redo = (page: Page) => page.keyboard.press('Control+Shift+z')

/** Et nytt dekk i prøven med editoren åpen på en ny mesh-gradient for forsidens bakgrunn (eller aksentfarge). */
async function openEditor(page: Page, field: 'background' | 'accent' = 'background'): Promise<Locator> {
  await page.goto('/?mesh')
  await page.getByTestId('new-presentation').click()
  await page.getByTestId('presentation-title-input').fill('Animasjon')
  await page.getByTestId('create-presentation').click()
  await expect(page.getByTestId('theme-modal')).toBeVisible()
  await page.getByTestId(`theme-front-${field}`).click()
  const picker = page.locator('.popover').getByTestId('fill-picker')
  await picker.getByTestId('fill-mode-gradient').click()
  await picker.getByTestId('fill-mesh-new').click()
  const dialog = page.getByTestId('gradient-dialog')
  await expect(dialog.getByTestId('mesh-editor')).toBeVisible()
  return dialog
}

/** En forside med en animert mesh-gradient som bakgrunn (eller aksentfarge). */
async function animatedFront(page: Page, field: 'background' | 'accent' = 'background'): Promise<void> {
  const dialog = await openEditor(page, field)
  await dialog.getByTestId('mesh-animate').click()
  await expect(dialog.getByTestId('mesh-play')).toBeVisible()
  await dialog.getByTestId('gradient-dialog-done').click()
  await page.keyboard.press('Escape')
  await page.getByTestId('theme-done').click()
  await waitForSaved(page)
}

/** Et lite utdrag av lagets piksler, til å se om det beveger seg. */
const pixels = (layer: Locator) =>
  layer.evaluate((canvas: HTMLCanvasElement) => {
    const probe = document.createElement('canvas')
    probe.width = 16
    probe.height = 16
    const context = probe.getContext('2d')!
    context.drawImage(canvas, 0, 0, 16, 16)
    return Array.from(context.getImageData(0, 0, 16, 16).data)
  })

const difference = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length

/** Laget beveger seg: pikslene endrer seg merkbart over et sekund. */
async function expectMoving(layer: Locator): Promise<void> {
  const before = await pixels(layer)
  await expect.poll(async () => difference(before, await pixels(layer)), { timeout: 5_000 }).toBeGreaterThan(0.5)
}

test.describe('animerte mesh-gradienter', () => {
  test('beveger seg på scenen og i presentasjonen, men ikke i miniatyrene', { tag: '@pr' }, async ({ page }) => {
    await animatedFront(page)
    const slide = stage(page).locator('.slide').first()
    const layer = slide.locator(`:scope > ${LAYER}`)
    await expect(layer).toHaveCount(1)
    await expect(layer).toBeVisible()
    await expectMoving(layer)
    // Stillbildet ligger fortsatt under, for alt som ikke animeres.
    expect(await slide.evaluate((node) => getComputedStyle(node).backgroundImage)).toMatch(/^url\("blob:/)
    // Miniatyrene og alt utenfor scenen viser stillbildet.
    await expect(page.locator(LAYER)).toHaveCount(1)
    await expect(page.getByTestId('filmstrip-item').first().locator(LAYER)).toHaveCount(0)
    if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/animert-scene.png` })

    await page.keyboard.press('F5')
    const shown = page.getByTestId('present-view').locator('.slide').first()
    await expect(shown).toBeVisible()
    const presented = shown.locator(`:scope > ${LAYER}`)
    await expect(presented).toHaveCount(1)
    await expectMoving(presented)
    if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/animert-presentasjon.png` })
    await page.keyboard.press('Escape')
  })

  test('en animert aksentfarge beveger seg også i overskriftene som arver den, i presentasjonen', { tag: '@pr' }, async ({ page }) => {
    await animatedFront(page, 'accent')
    const [zone] = await zoneRects(page)
    await addContentToZone(page, zone.id, 'titled-card')
    await stage(page).locator('.ProseMirror').last().click()
    await page.keyboard.type('# Overskrift')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Tekst')
    // Kortets tittelfelt har fargen i sin egen bakgrunn; overskriften får den fra
    // en CSS-variabel på sliden, og står stille mens teksten redigeres.
    await expect(stage(page).locator(`.card-header > ${LAYER}`)).toHaveCount(1)
    await expect(stage(page).locator(`.rd-heading > ${LAYER}`)).toHaveCount(0)
    await waitForSaved(page)

    await page.keyboard.press('Escape')
    await page.keyboard.press('F5')
    const shown = page.getByTestId('present-view')
    await expect(shown).toBeVisible()
    const heading = shown.locator('.rd-heading').first()
    await expect(heading.locator(`:scope > ${LAYER}`)).toHaveCount(1)
    await expectMoving(heading.locator(`:scope > ${LAYER}`))
    // Laget legger seg bak teksten: midt i overskriften er det overskriften som treffes.
    await expect(heading).toHaveText('Overskrift')
    const onTop = await heading.evaluate((node) => {
      const rect = node.getBoundingClientRect()
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === node
    })
    expect(onTop).toBe(true)
    if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/animert-overskrift.png` })
    await page.keyboard.press('Escape')
  })

  test('står stille med «redusert bevegelse»', { tag: '@pr' }, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await animatedFront(page)
    const slide = stage(page).locator('.slide').first()
    await expect.poll(() => slide.evaluate((node) => getComputedStyle(node).backgroundImage)).toMatch(/^url\("blob:/)
    await expect(page.locator(LAYER)).toHaveCount(0)
    // Slås det av, begynner den å bevege seg.
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(slide.locator(`:scope > ${LAYER}`)).toHaveCount(1)
  })

  test('står stille uten WebGL 2', { tag: '@pr' }, async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return kind === 'webgl2' ? null : (original as (...args: unknown[]) => unknown).call(this, kind, ...rest)
      } as typeof original
    })
    await animatedFront(page)
    const slide = stage(page).locator('.slide').first()
    await expect.poll(() => slide.evaluate((node) => getComputedStyle(node).backgroundImage)).toMatch(/^url\("blob:/)
    await expect(page.locator(LAYER)).toHaveCount(0)
  })

  test('editoren animerer, spiller av, gir en ny variasjon og fryser, ett angresteg hver', { tag: '@pr' }, async ({ page }) => {
    const dialog = await openEditor(page)
    const panel = dialog.getByTestId('mesh-animation-panel')
    const time = panel.getByTestId('mesh-time')
    await expect(panel.getByTestId('mesh-play')).toHaveCount(0)

    // «Animer»: avspillingen går, og flaten beveger seg.
    await panel.getByTestId('mesh-animate').click()
    await expect(panel.getByTestId('mesh-play')).toHaveText('Pause')
    await expect(time).not.toHaveText('0:00', { timeout: 5_000 })
    await expectMoving(dialog.getByTestId('mesh-surface').locator('canvas').first())
    if (SCREENSHOTS) await dialog.screenshot({ path: `${SCREENSHOTS}/animasjon-editor.png` })

    // Pause holder tiden.
    await panel.getByTestId('mesh-play').click()
    await expect(panel.getByTestId('mesh-play')).toHaveText('Spill av')
    const paused = await time.textContent()
    await page.waitForTimeout(1_200)
    await expect(time).toHaveText(paused!)

    // Et drag langs en glidebryter er ett angresteg.
    const speed = panel.getByTestId('mesh-motion-speed')
    const before = await speed.inputValue()
    const box = (await speed.boundingBox())!
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2)
    await page.mouse.down()
    for (let i = 1; i <= 6; i++) await page.mouse.move(box.x + box.width * (0.2 + 0.1 * i), box.y + box.height / 2)
    await page.mouse.up()
    await expect(speed).not.toHaveValue(before)
    await undo(page)
    await expect(speed).toHaveValue(before)

    // «Ny variasjon» er ett angresteg, og gradienten er fortsatt animert etterpå.
    await panel.getByTestId('mesh-new-seed').click()
    await undo(page)
    await expect(panel.getByTestId('mesh-play')).toBeVisible()

    // «Frys» gir en gradient som står stille; angre gir animasjonen tilbake.
    await panel.getByTestId('mesh-freeze').click()
    await expect(panel.getByTestId('mesh-animate')).toBeVisible()
    await undo(page)
    await expect(panel.getByTestId('mesh-play')).toBeVisible()
    await redo(page)
    await expect(panel.getByTestId('mesh-animate')).toBeVisible()
    // Og «Animer» angres helt tilbake til den statiske gradienten.
    await undo(page)
    await undo(page)
    await expect(panel.getByTestId('mesh-animate')).toBeVisible()
  })
})
