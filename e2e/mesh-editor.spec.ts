import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from './fixtures'
import { toast } from './helpers'

/**
 * Mesh-editoren (§ 14.2, etappe 2), prøvd i en ekte nettleser.
 *
 * Det enhetstestene ikke kan: at punktene og håndtakene kan tas tak i og dras
 * med en ekte peker – mus og finger –, at ett drag og én glidebryter er ett
 * angresteg i presentasjonen og Escape legger draget tilbake, at lerretet
 * tegnes med den delte WebGL-tegneren, og at import, eksport og biblioteket
 * virker der de brukes.
 */

const SCREENSHOTS = process.env.MESH_SCREENSHOTS

const undo = (page: Page) => page.keyboard.press('Control+z')
const redo = (page: Page) => page.keyboard.press('Control+Shift+z')

/** Et nytt dekk i prøven, med fargevelgeren for forsidens bakgrunn åpen på gradienter. */
async function openPicker(page: Page): Promise<Locator> {
  await page.goto('/?mesh')
  await page.getByTestId('new-presentation').click()
  await page.getByTestId('presentation-title-input').fill('Mesh-editor')
  await page.getByTestId('create-presentation').click()
  await expect(page.getByTestId('theme-modal')).toBeVisible()
  await page.getByTestId('theme-front-background').click()
  const picker = page.locator('.popover').getByTestId('fill-picker')
  await picker.getByTestId('fill-mode-gradient').click()
  return picker
}

/** Editoren med en ny mesh-gradient: 3 × 3 punkter rundt bakgrunnens farge. */
async function openEditor(page: Page): Promise<Locator> {
  const picker = await openPicker(page)
  await picker.getByTestId('fill-mesh-new').click()
  const dialog = page.getByTestId('gradient-dialog')
  await expect(dialog.getByTestId('mesh-editor')).toBeVisible()
  return dialog
}

const node = (page: Page, index: number) => page.locator(`[data-mesh-node="${index}"]`)

/** Hvor et punkt eller håndtak står på flaten, i flatens piksler. */
async function at(target: Locator): Promise<{ x: number; y: number }> {
  const [x, y] = await Promise.all([target.getAttribute('data-x'), target.getAttribute('data-y')])
  return { x: Number(x), y: Number(y) }
}

/** Midten av et punkt eller håndtak på skjermen. */
async function centreOf(target: Locator): Promise<{ x: number; y: number }> {
  await target.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'center' }))
  const box = await target.boundingBox()
  if (!box) throw new Error('Ikke synlig')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function mouseDrag(page: Page, target: Locator, dx: number, dy: number): Promise<void> {
  const from = await centreOf(target)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (dx * i) / 8, from.y + (dy * i) / 8)
  await page.mouse.up()
}

async function touchDrag(page: Page, target: Locator, dx: number, dy: number): Promise<void> {
  const from = await centreOf(target)
  const session = await page.context().newCDPSession(page)
  const point = (i: number) => [{ x: from.x + (dx * i) / 8, y: from.y + (dy * i) / 8 }]
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) })
  for (let i = 1; i <= 8; i++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(i) })
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await session.detach()
}

/** Et punkt står der det sto – etter et angre, som kan vente et øyeblikk. */
async function expectAt(target: Locator, position: { x: number; y: number }): Promise<void> {
  await expect(target).toHaveAttribute('data-x', position.x.toFixed(1))
  await expect(target).toHaveAttribute('data-y', position.y.toFixed(1))
}

/** Hvor mange ulike farger lerretet har: en flat farge har nesten én. */
async function canvasColors(page: Page): Promise<number> {
  const png = await page.locator('.mesh-surface__canvas').screenshot()
  return page.evaluate(async (base64) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
    const canvas = new OffscreenCanvas(image.width, image.height)
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    const colors = new Set<number>()
    for (let i = 0; i < data.length; i += 16) colors.add(((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3))
    return colors.size
  }, png.toString('base64'))
}

test.describe('mesh-editoren', () => {
  test('drar punkter og håndtak, og hvert drag er ett angresteg', { tag: '@pr' }, async ({ page }) => {
    const dialog = await openEditor(page)
    // Lerretet er tegnet: ikke en flat farge.
    await expect.poll(() => canvasColors(page)).toBeGreaterThan(20)
    if (SCREENSHOTS) await dialog.screenshot({ path: `${SCREENSHOTS}/editor.png` })

    // Midtpunktet dras med musa.
    const middle = node(page, 4)
    const start = await at(middle)
    await mouseDrag(page, middle, 50, 30)
    const moved = await at(middle)
    expect(moved.x).toBeGreaterThan(start.x + 30)
    expect(moved.y).toBeGreaterThan(start.y + 15)
    await expect(page.getByTestId('mesh-node-select')).toHaveValue('4')

    // Et håndtak på det valgte punktet, tatt i grepet ytterst.
    const handle = page.locator('[data-mesh-handle="u+"]')
    const handleStart = await at(handle)
    await mouseDrag(page, handle.locator('.mesh-overlay__handle-knob'), 0, -40)
    expect((await at(handle)).y).toBeLessThan(handleStart.y - 20)
    await expect(page.getByTestId('mesh-node-auto-handles')).toBeEnabled()

    // Escape midt i et drag legger det tilbake, og lukker ikke dialogen.
    const held = await centreOf(middle)
    const heldAt = await at(middle)
    await page.mouse.move(held.x, held.y)
    await page.mouse.down()
    await page.mouse.move(held.x - 60, held.y, { steps: 4 })
    expect((await at(middle)).x).toBeLessThan(heldAt.x - 30)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expectAt(middle, heldAt)
    await expect(dialog).toBeVisible()

    // Et punkt på kanten dras med en finger: det følger kanten.
    const edge = node(page, 1)
    const edgeStart = await at(edge)
    await touchDrag(page, edge, 30, 20)
    expect((await at(edge)).x).toBeGreaterThan(edgeStart.x + 15)
    expect((await at(edge)).y).toBe(edgeStart.y)

    // Tre angresteg – ett per drag, ingen for Escape – tar alt tilbake.
    await undo(page)
    await expectAt(edge, edgeStart)
    // Håndtakene som vises, er det valgte punktets: midtpunktet velges igjen i panelet.
    await page.getByTestId('mesh-node-select').selectOption('4')
    await undo(page)
    await expectAt(handle, handleStart)
    await undo(page)
    await expectAt(middle, start)
    await redo(page)
    await expectAt(middle, moved)

    // Piltastene flytter det valgte punktet, ett angresteg per trykk.
    await page.getByTestId('mesh-surface').focus()
    await page.keyboard.press('Shift+ArrowLeft')
    expect((await at(middle)).x).toBeLessThan(moved.x - 5)
    await undo(page)
    await expectAt(middle, moved)

    // «Rett ut rutenettet» legger punktet tilbake der det begynte.
    await page.getByTestId('mesh-reset-geometry').click()
    await expectAt(middle, start)
  })

  test('endrer farger, rutenett, blanding og visning', { tag: '@pr' }, async ({ page }) => {
    const dialog = await openEditor(page)
    await page.getByTestId('mesh-node-select').selectOption('0')
    const hex = page.getByTestId('mesh-node-hex')

    // Heksfeltet.
    await hex.fill('#2050c0')
    await hex.press('Enter')
    await expect(hex).toHaveValue('#2050c0')

    // En glidebryter som dras, er ett angresteg.
    const lightness = page.getByTestId('mesh-node-lightness')
    const box = (await lightness.boundingBox())!
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2)
    await page.mouse.down()
    for (let i = 1; i <= 6; i++) await page.mouse.move(box.x + box.width * (0.5 + i * 0.06), box.y + box.height / 2)
    await page.mouse.up()
    await expect(hex).not.toHaveValue('#2050c0')
    await undo(page)
    await expect(hex).toHaveValue('#2050c0')

    // Full fargestyrke er sterkere enn skjermen kan vise: merket, og «Bruk den» retter det.
    await page.getByTestId('mesh-node-chroma').focus()
    await page.keyboard.press('End')
    await expect(page.getByTestId('mesh-node-gamut')).toBeVisible()
    await page.getByTestId('mesh-node-gamut-fix').click()
    await expect(page.getByTestId('mesh-node-gamut')).toHaveCount(0)

    // Rader og kolonner.
    await page.getByTestId('mesh-rows-more').click()
    await expect(page.getByTestId('mesh-rows')).toHaveText('4')
    await expect(page.locator('[data-mesh-node]')).toHaveCount(12)
    await page.getByTestId('mesh-cols-less').click()
    await expect(page.getByTestId('mesh-cols')).toHaveText('2')
    await expect(page.locator('[data-mesh-node]')).toHaveCount(8)
    await expect(page.getByTestId('mesh-cols-less')).toBeDisabled()
    await undo(page)
    await expect(page.locator('[data-mesh-node]')).toHaveCount(12)

    // Blanding.
    await page.getByTestId('mesh-blend-linear').click()
    await expect(page.getByTestId('mesh-blend-linear')).toHaveAttribute('aria-pressed', 'true')

    // Visningen skjuler punktene, linjene og håndtakene hver for seg.
    await page.getByTestId('mesh-view-nodes').click()
    await expect(page.locator('[data-mesh-node]')).toHaveCount(0)
    await expect(page.locator('[data-mesh-handle]')).toHaveCount(0)
    await page.getByTestId('mesh-view-nodes').click()
    await expect(page.locator('[data-mesh-node]')).toHaveCount(12)
    await page.getByTestId('mesh-view-grid').click()
    await expect(page.locator('.mesh-overlay__line')).toHaveCount(0)

    // Egne proporsjoner gir flaten en annen form.
    await page.getByTestId('gradient-aspect').selectOption('square')
    const stage = page.getByTestId('mesh-surface')
    await expect.poll(async () => {
      const b = (await stage.boundingBox())!
      return Math.round((b.width / b.height) * 10) / 10
    }).toBe(1)
    if (SCREENSHOTS) await dialog.screenshot({ path: `${SCREENSHOTS}/editor-endret.png` })
  })

  test('eksporterer, importerer og lagrer i biblioteket', { tag: '@pr' }, async ({ page }) => {
    const picker = await openPicker(page)
    await picker.locator('[data-gradient-id="builtin:mesh-aurora"]').click()
    await picker.getByTestId('fill-gradient-edit').click()
    const dialog = page.getByTestId('gradient-dialog')
    await expect(dialog.getByTestId('mesh-editor')).toBeVisible()

    // Last ned JSON: prototypens format, med navnet i filnavnet.
    const downloading = page.waitForEvent('download')
    await page.getByTestId('mesh-export-file').click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(/\.json$/)
    const json = await readFile(await download.path(), 'utf8')
    const document = JSON.parse(json)
    expect(document.mesh.rows).toBeGreaterThan(1)
    await dialog.getByTestId('gradient-dialog-done').click()

    // Importen forklarer det som ikke holder, og bruker det som gjør.
    await picker.getByTestId('fill-mesh-import').click()
    const importing = page.getByTestId('mesh-import-dialog')
    await importing.getByTestId('mesh-import-text').fill('{ "mesh": 1 }')
    await importing.getByTestId('mesh-import-submit').click()
    await expect(importing.getByTestId('mesh-import-error')).toBeVisible()
    await importing.getByTestId('mesh-import-text').fill(JSON.stringify({ ...document, name: 'Nordlys' }))
    if (SCREENSHOTS) await importing.screenshot({ path: `${SCREENSHOTS}/import.png` })
    await importing.getByTestId('mesh-import-submit').click()
    await expect(importing).toHaveCount(0)
    await expect(dialog.getByTestId('mesh-editor')).toBeVisible()

    // Lagret i «Mine», med definisjonens navn som forslag.
    await dialog.getByTestId('gradient-save-new').click()
    await expect(dialog.getByTestId('gradient-save-name')).toHaveValue('Nordlys')
    await dialog.getByTestId('gradient-save-submit').click()
    await expect(toast(page, '«Nordlys» er lagret i biblioteket.')).toBeVisible()
    await dialog.getByTestId('gradient-dialog-done').click()
    await expect(picker.getByRole('group', { name: 'Mine gradienter' }).locator('[data-gradient-id]')).toHaveCount(1)
    await expect(picker.getByRole('group', { name: 'Mine gradienter' }).locator('[data-gradient-id]').first()).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  test.describe('på en telefon', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

    test('flater, punkter og panel får plass, og et punkt dras med fingeren', { tag: '@pr' }, async ({ page }) => {
      const dialog = await openEditor(page)
      const surface = page.getByTestId('mesh-surface')
      const box = (await surface.boundingBox())!
      // Flaten får plass i bredden, med grepene utenfor kanten.
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(390)
      const middle = node(page, 4)
      const start = await at(middle)
      await touchDrag(page, middle, 30, 0)
      expect((await at(middle)).x).toBeGreaterThan(start.x + 15)
      await undo(page)
      await expectAt(middle, start)
      if (SCREENSHOTS) await dialog.screenshot({ path: `${SCREENSHOTS}/telefon-editor.png` })
    })
  })
})
