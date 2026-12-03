import { expect, test, type Locator, type Page } from './fixtures'
import { addContentToZone, addPage, stage, waitForSaved, zoneRects } from './helpers'
import { decodePng } from './png'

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

/** De synlige pikslene i et område av siden (16 × 16 prøver), slik de faktisk vises. */
async function visible(page: Page, area: { x: number; y: number; width: number; height: number }): Promise<number[]> {
  const image = decodePng(await page.screenshot({ clip: area, animations: 'allow' }))
  const samples: number[] = []
  for (let j = 0; j < 16; j++) {
    for (let i = 0; i < 16; i++) {
      const [r, g, b] = image.at(Math.floor(((i + 0.5) * image.width) / 16), Math.floor(((j + 0.5) * image.height) / 16))
      samples.push(r, g, b)
    }
  }
  return samples
}

/** Et område av elementet på skjermen, som andeler av boksen. */
async function areaOf(target: Locator, part = { x: 0, y: 0, width: 1, height: 1 }) {
  const box = (await target.boundingBox())!
  return { x: box.x + part.x * box.width, y: box.y + part.y * box.height, width: part.width * box.width, height: part.height * box.height }
}

const difference = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length

/** Det som vises, beveger seg: de synlige pikslene endrer seg merkbart. */
async function expectMoving(page: Page, target: Locator): Promise<void> {
  const area = await areaOf(target)
  const before = await visible(page, area)
  await expect.poll(async () => difference(before, await visible(page, area)), { timeout: 5_000 }).toBeGreaterThan(0.5)
}

test.describe('animerte mesh-gradienter', () => {
  test('beveger seg på scenen og i presentasjonen, men ikke i miniatyrene', { tag: '@pr' }, async ({ page }) => {
    await animatedFront(page)
    const slide = stage(page).locator('.slide').first()
    const layer = slide.locator(`:scope > ${LAYER}`)
    await expect(layer).toHaveCount(1)
    await expect(layer).toBeVisible()
    await expectMoving(page, slide)
    // Stillbildet står fortsatt i sliden, men skjules mens laget har et bilde.
    expect(await slide.evaluate((node) => node.style.backgroundImage || node.style.background)).toMatch(/url\("blob:/)
    expect(await slide.evaluate((node) => getComputedStyle(node).backgroundImage)).toBe('none')
    // Miniatyrene og alt utenfor scenen viser stillbildet.
    await expect(page.locator(LAYER)).toHaveCount(1)
    await expect(page.getByTestId('filmstrip-item').first().locator(LAYER)).toHaveCount(0)
    if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/animert-scene.png` })

    await page.keyboard.press('F5')
    const shown = page.getByTestId('present-view').locator('.slide').first()
    await expect(shown).toBeVisible()
    const presented = shown.locator(`:scope > ${LAYER}`)
    await expect(presented).toHaveCount(1)
    await expectMoving(page, shown)
    if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/animert-presentasjon.png` })
    await page.keyboard.press('Escape')
  })

  test('går videre i samme fase når neste slide arver bakgrunnen, også etter en annen bakgrunn, uten at stillbildet blinker fram', { tag: '@pr' }, async ({ page }) => {
    await page.clock.install()
    await animatedFront(page)
    // Forsiden, en slide som arver bakgrunnen, og en inndeling med sin egen.
    await addPage(page, 'section')
    await page.getByTestId('section-title-input').fill('Annen bakgrunn')
    await page.getByTestId('create-section').click()
    await expect(page.getByTestId('filmstrip-item')).toHaveCount(3)
    const picker = page.getByTestId('inspector').locator('section').filter({ hasText: 'Bakgrunnsfarge' }).getByTestId('fill-picker')
    await picker.getByTestId('fill-mode-solid').click()
    await picker.locator('[data-color]').first().click()
    await expect(stage(page).locator(LAYER)).toHaveCount(0)
    await waitForSaved(page)

    await page.keyboard.press('F5')
    const view = page.getByTestId('present-view')
    await expect(view).toBeVisible()
    await page.keyboard.press('Home')
    const slide = () => view.locator('.slide').first()
    await expect(slide().locator(`:scope > ${LAYER}`)).toHaveCount(1)
    // Hver gang siden endres: før nettleseren viser noe, har hver flate med et
    // animert stillbilde et tegnet lag over det.
    await view.evaluate((root) => {
      const record = window as unknown as { stillShown: number }
      record.stillShown = 0
      new MutationObserver(() => {
        for (const host of root.querySelectorAll<HTMLElement>('[style*="blob:"]')) {
          if (!host.hasAttribute('data-mesh-drawn')) record.stillShown += 1
        }
      }).observe(root, { subtree: true, childList: true, attributes: true })
    })

    // Tiden står stille, så det som vises, kan sammenlignes på tvers av slidene.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5_000)
    // Ett bilde tegnes på det tidspunktet tiden står stille på.
    await page.clock.runFor(100)
    const corner = async () => visible(page, await areaOf(slide(), { x: 0.01, y: 0.02, width: 0.12, height: 0.12 }))
    const front = await corner()
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(600)
    const next = await corner()
    // Samme fase på den felles klokken: den arvede bakgrunnen fortsetter, den begynner ikke på nytt.
    expect(difference(front, next)).toBeLessThan(1.5)

    // Til inndelingen med en annen bakgrunn, og tilbake mens tiden står stille: det samme bildet.
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(600)
    expect(difference(next, await corner())).toBeGreaterThan(5)
    await page.keyboard.press('ArrowLeft')
    await page.waitForTimeout(600)
    expect(difference(next, await corner())).toBeLessThan(1.5)

    // Og den beveger seg når tiden går.
    await page.clock.runFor(3_000)
    await page.waitForTimeout(200)
    expect(difference(next, await corner())).toBeGreaterThan(0.5)
    expect(await page.evaluate(() => (window as unknown as { stillShown: number }).stillShown)).toBe(0)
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
    await expectMoving(page, heading)
    // Laget legger seg bak teksten: midt i overskriften er det overskriften som treffes.
    await expect(heading).toHaveText('Overskrift')
    const onTop = await heading.evaluate((node) => {
      const rect = node.getBoundingClientRect()
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === node
    })
    expect(onTop).toBe(true)
    if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/animert-overskrift.png` })

    const layer = heading.locator(`:scope > ${LAYER}`)
    const drawn = () => heading.evaluate((node) => node.hasAttribute('data-mesh-drawn'))
    // En annen endring i scenen: overskriften fortsetter å bevege seg.
    await shown.evaluate((root) => {
      const other = document.createElement('div')
      root.querySelector('.slide')!.append(other)
      other.style.color = 'red'
    })
    await expect(layer).toHaveCount(1)
    expect(await drawn()).toBe(true)
    await expectMoving(page, heading)

    // Fargen den arver, byttes til en ensfarge: laget forsvinner, og fargen vises.
    // (Den nærmeste som setter variabelen, er den overskriften arver fra.)
    const inherit = (value: string | null) =>
      heading.evaluate((node, next) => {
        let holder = node.parentElement
        while (holder && !holder.style.getPropertyValue('--slaids-heading-pill')) holder = holder.parentElement
        const before = holder!.style.getPropertyValue('--slaids-heading-pill')
        if (next !== null) holder!.style.setProperty('--slaids-heading-pill', next)
        return before
      }, value)
    const original = await inherit('rgb(200, 30, 30)')
    await expect(layer).toHaveCount(0)
    expect(await heading.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgb(200, 30, 30)')
    // Og tilbake: animert igjen.
    await inherit(original)
    await expect(layer).toHaveCount(1)
    await expectMoving(page, heading)

    // Med «redusert bevegelse» vises stillbildet, også i overskriften.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(layer).toHaveCount(0)
    expect(await heading.evaluate((node) => getComputedStyle(node).backgroundImage)).toMatch(/^url\("blob:/)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(layer).toHaveCount(1)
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
    await expectMoving(page, dialog.getByTestId('mesh-surface').locator('canvas').first())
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
    await speed.scrollIntoViewIfNeeded()
    const box = (await speed.boundingBox())!
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2)
    await page.mouse.down()
    for (let i = 1; i <= 6; i++) await page.mouse.move(box.x + box.width * (0.2 + 0.1 * i), box.y + box.height / 2)
    await page.mouse.up()
    await expect(speed).not.toHaveValue(before)
    await undo(page)
    await expect(speed).toHaveValue(before)

    // Punktets egne regler: «Lås fargen» og en egen fargetone er ett angresteg hver,
    // og «Felles» lar punktet følge hele gradienten igjen.
    const rules = dialog.getByTestId('mesh-node-rules')
    const inherit = rules.getByTestId('mesh-node-hue-inherit')
    await expect(inherit).toBeDisabled()
    await rules.getByTestId('mesh-node-locked').check()
    await expect(rules.getByTestId('mesh-node-hue')).toHaveCount(0)
    await undo(page)
    await expect(rules.getByTestId('mesh-node-locked')).not.toBeChecked()
    const hue = rules.getByTestId('mesh-node-hue')
    await hue.scrollIntoViewIfNeeded()
    await hue.focus()
    await page.keyboard.press('End')
    await expect(hue).toHaveValue('180')
    await expect(inherit).toBeEnabled()
    await inherit.click()
    await expect(inherit).toBeDisabled()
    await expect(hue).not.toHaveValue('180')
    await undo(page)
    await expect(hue).toHaveValue('180')
    await undo(page)
    await expect(inherit).toBeDisabled()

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
