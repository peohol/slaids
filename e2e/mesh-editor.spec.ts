import { readFile } from 'node:fs/promises'
import { expect, test, type FileChooser, type Locator, type Page } from './fixtures'
import { showThemeTab, themeWorkspace, addContentToZone, backToLibrary, stage, toast, zoneRects, closeTheme, showThemeExample } from './helpers'
import { createMesh, defaultAnimation } from '../src/domain/mesh/model'
import { meshFillJson, normalizeMeshFill } from '../src/domain/meshFill'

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

/** Et nytt dekk, med fargevelgeren for forsidens bakgrunn åpen på gradienter. */
async function openPicker(page: Page): Promise<Locator> {
  await page.goto('/')
  return pickerInNewDeck(page)
}

/** Et nytt dekk fra biblioteket som står framme, med fargevelgeren for forsidens bakgrunn åpen på gradienter. */
async function pickerInNewDeck(page: Page): Promise<Locator> {
  await page.getByTestId('new-presentation').click()
  await page.getByTestId('presentation-title-input').fill('Mesh-editor')
  await page.getByTestId('create-presentation').click()
  await expect(themeWorkspace(page)).toBeVisible()
  await showThemeTab(page, 'colors')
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

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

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

/**
 * Fargene i et 5 × 5-rutenett av punkter inne i `region` av elementet (brøker
 * av elementet), med 15 % avstand fra kantene, så rammer og kantutjevning
 * ikke er med.
 */
async function samples(
  page: Page,
  target: Locator,
  region: { x: number; y: number; width: number; height: number },
): Promise<number[][]> {
  const png = await target.screenshot()
  return page.evaluate(
    async ({ base64, region }) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const canvas = new OffscreenCanvas(image.width, image.height)
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const out: number[][] = []
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 5; col++) {
          const fx = region.x + region.width * (0.15 + 0.175 * col)
          const fy = region.y + region.height * (0.15 + 0.175 * row)
          const { data } = context.getImageData(Math.floor(fx * image.width), Math.floor(fy * image.height), 1, 1)
          out.push([data[0], data[1], data[2]])
        }
      }
      return out
    },
    { base64: png.toString('base64'), region },
  )
}

/**
 * Sidens bakgrunn alene – det samme bildet, med samme størrelse, plassering
 * og beskjæring som sliden har det – uten innholdet oppå, i en kopi over alt.
 */
async function bareBackground(page: Page, slide: Locator): Promise<Locator> {
  await slide.evaluate((node) => {
    const style = getComputedStyle(node)
    const box = node.getBoundingClientRect()
    const copy = document.createElement('div')
    copy.id = 'bare-background'
    Object.assign(copy.style, {
      position: 'fixed',
      left: '0px',
      top: '0px',
      width: `${box.width}px`,
      height: `${box.height}px`,
      zIndex: '2147483647',
      backgroundImage: style.backgroundImage,
      backgroundSize: style.backgroundSize,
      backgroundPosition: style.backgroundPosition,
      backgroundRepeat: style.backgroundRepeat,
    })
    document.body.append(copy)
  })
  return page.locator('#bare-background')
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
    // Fargeprøven og punktet viser fargen slik lerretet tegner den, ikke sterkere.
    await page.getByTestId('mesh-node-select').selectOption('4')
    await page.getByTestId('mesh-node-chroma').focus()
    await page.keyboard.press('End')
    await expect(page.getByTestId('mesh-node-gamut')).toBeVisible()
    const chip = (await samples(page, page.getByTestId('mesh-node-color').locator('.color-trigger__chip'), { x: 0, y: 0, width: 1, height: 1 }))[12]
    const dot = (await samples(page, page.locator('[data-mesh-node="4"] .mesh-overlay__node-fill'), { x: 0, y: 0, width: 1, height: 1 }))[12]
    await page.getByTestId('mesh-view-nodes').click()
    await page.getByTestId('mesh-view-grid').click()
    const canvas = (await samples(page, page.locator('.mesh-surface__canvas'), { x: 0.4, y: 0.4, width: 0.2, height: 0.2 }))[12]
    await page.getByTestId('mesh-view-nodes').click()
    await page.getByTestId('mesh-view-grid').click()
    expect(Math.hypot(...chip.map((v, k) => v - canvas[k]))).toBeLessThan(12)
    expect(Math.hypot(...dot.map((v, k) => v - canvas[k]))).toBeLessThan(12)
    await page.getByTestId('mesh-node-select').selectOption('0')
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

    // Før den er lagret, eksporteres den under navnet den ble importert med.
    const again = page.waitForEvent('download')
    await page.getByTestId('mesh-export-file').click()
    expect((await again).suggestedFilename()).toBe('nordlys.json')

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

  test('en animert definisjon velges med tastaturet, lagres og er merket i «Mine» også etter omlasting, og i kontekstmenyen', { tag: '@pr' }, async ({ page }) => {
    const animated = normalizeMeshFill({
      type: 'mesh',
      mesh: createMesh(3, 3, (row, col) => ({ l: 0.4 + 0.15 * row, c: 0.12, h: 40 + 60 * col })),
      animation: defaultAnimation(4),
      aspectRatio: null,
    })
    if (!animated.ok) throw new Error(animated.message)
    // Filvelgeren fanges fra starten: Playwright slår fangsten på i bakgrunnen,
    // og et tastetrykk rett etter at den ble bedt om, kan rekke å åpne en
    // ekte filvelger som lukkes med én gang.
    const choosing = new Promise<FileChooser>((resolve) => page.once('filechooser', resolve))
    const picker = await openPicker(page)
    await picker.getByTestId('fill-mesh-import').click()
    const importing = page.getByTestId('mesh-import-dialog')

    // «Velg fil …» er en knapp rett etter tekstfeltet: Tab dit, og Enter åpner filvelgeren.
    await expect(importing.getByTestId('mesh-import-text')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(importing.getByTestId('mesh-import-choose')).toBeFocused()
    await page.keyboard.press('Enter')
    await (await choosing).setFiles({
      name: 'levende.json',
      mimeType: 'application/json',
      buffer: Buffer.from(meshFillJson(animated.value, 'Levende')),
    })
    const dialog = page.getByTestId('gradient-dialog')
    await expect(dialog.getByTestId('mesh-animated-note')).toBeVisible()
    await dialog.getByTestId('gradient-save-new').click()
    await expect(dialog.getByTestId('gradient-save-name')).toHaveValue('Levende')
    await dialog.getByTestId('gradient-save-submit').click()
    await expect(toast(page, '«Levende» er lagret i biblioteket.')).toBeVisible()
    await dialog.getByTestId('gradient-dialog-done').click()

    const mine = (at: Locator) => at.getByRole('group', { name: 'Mine gradienter' })
    await expect(mine(picker).getByRole('button', { name: 'Levende (animert)' })).toBeVisible()
    await expect(mine(picker).getByTestId('gradient-animated-mark')).toHaveCount(1)
    if (SCREENSHOTS) await picker.screenshot({ path: `${SCREENSHOTS}/mine-animert.png` })

    // Etter omlasting, i et nytt dekk: fortsatt der, fortsatt merket.
    await page.keyboard.press('Escape')
    await closeTheme(page)
    await page.reload()
    await backToLibrary(page)
    const again = await pickerInNewDeck(page)
    await expect(mine(again).getByRole('button', { name: 'Levende (animert)' })).toBeVisible()
    await expect(mine(again).getByTestId('gradient-animated-mark')).toHaveCount(1)

    // Kontekstmenyen for en korttittel: den animerte gradienten har ett merke.
    await page.keyboard.press('Escape')
    await closeTheme(page)
    const [zone] = await zoneRects(page)
    await addContentToZone(page, zone.id, 'titled-card')
    await stage(page).locator('.card-header').click({ button: 'right' })
    await page.getByTestId('menu-card-color').click()
    const menu = page.getByTestId('menu-card-color-content')
    const levende = menu.getByRole('menuitemradio', { name: 'Levende (animert)' })
    await expect(levende).toBeVisible()
    await expect(levende.getByTestId('gradient-animated-mark')).toHaveCount(1)
    await expect(menu.getByTestId('gradient-animated-mark')).toHaveCount(1)
  })

  test('forhåndsvisningen viser det som faktisk synes når gradienten har egne proporsjoner', { tag: '@pr' }, async ({ page }) => {
    const dialog = await openEditor(page)
    // En skjev gradient: sterke farger i tre hjørner, så et feil utsnitt synes.
    for (const [index, color] of [['0', 'e02020'], ['2', '2040e0'], ['6', '20c040']] as const) {
      await page.getByTestId('mesh-node-select').selectOption(index)
      await page.getByTestId('mesh-node-hex').fill(color)
      await page.getByTestId('mesh-node-hex').press('Enter')
    }
    await expect(page.getByTestId('mesh-crop')).toHaveCount(0)

    for (const { choose, width, height } of [
      // Smalere enn siden (kvadratisk): hele bredden, 9/16 av høyden.
      { choose: async () => page.getByTestId('gradient-aspect').selectOption('square'), width: 1, height: 9 / 16 },
      // Bredere enn siden (4:1): hele høyden, (16/9)/4 av bredden.
      {
        choose: async () => {
          await page.getByTestId('gradient-aspect').selectOption('custom')
          await page.getByTestId('gradient-aspect-ratio').fill('4')
          await page.getByTestId('gradient-aspect-ratio').press('Enter')
        },
        width: 16 / 9 / 4,
        height: 1,
      },
    ]) {
      await choose()
      // Punktene og linjene skjules, så bare fargene sammenlignes.
      await page.getByTestId('mesh-view-nodes').click()
      await page.getByTestId('mesh-view-grid').click()
      const crop = page.getByTestId('mesh-crop')
      await expect(crop).toBeVisible()
      await expect(page.getByTestId('mesh-crop-note')).toBeVisible()
      const stage = (await page.getByTestId('mesh-surface').boundingBox())!
      const frame = {
        x: Number(await crop.getAttribute('data-x')) / stage.width,
        y: Number(await crop.getAttribute('data-y')) / stage.height,
        width: Number(await crop.getAttribute('data-width')) / stage.width,
        height: Number(await crop.getAttribute('data-height')) / stage.height,
      }
      expect(frame.width).toBeCloseTo(width, 1)
      expect(frame.height).toBeCloseTo(height, 1)
      if (SCREENSHOTS) await dialog.screenshot({ path: `${SCREENSHOTS}/utsnitt-${width < 1 ? 'bred' : 'smal'}.png` })

      // Fargene inne i rammen er fargene på siden.
      const shown = await samples(page, page.locator('.mesh-surface__canvas'), frame)
      await dialog.getByTestId('gradient-dialog-done').click()
      await page.keyboard.press('Escape')
      await showThemeExample(page)
      const slide = page.getByTestId('theme-preview').locator('.slide').first()
      await expect.poll(() => slide.evaluate((node) => getComputedStyle(node).backgroundImage)).toMatch(/^url\("blob:/)
      const filled = await samples(page, await bareBackground(page, slide), { x: 0, y: 0, width: 1, height: 1 })
      await page.evaluate(() => document.getElementById('bare-background')?.remove())
      const alike = shown.filter((color, i) => Math.hypot(...color.map((v, k) => v - filled[i][k])) < 40).length
      expect(alike).toBeGreaterThanOrEqual(shown.length - 5)

      // Tilbake i editoren for neste runde.
      await page.getByTestId('theme-front-background').click()
      await page.locator('.popover').getByTestId('fill-picker').getByTestId('fill-gradient-edit').click()
    }
  })

  test.describe('med høy pikseltetthet', () => {
    test.use({ deviceScaleFactor: 3 })

    for (const webgl of [true, false]) {
      test(`ved ytterproporsjonene er forhåndsvisningen av fyllet tegnet, avgrenset og lik fyllet på siden${webgl ? '' : ', uten WebGL'}`, { tag: '@pr' }, async ({ page }) => {
        if (!webgl) {
          await page.addInitScript(() => {
            const original = HTMLCanvasElement.prototype.getContext
            // Som en nettleser uten WebGL 2: alt tegnes med programvaretegneren.
            HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
              return kind === 'webgl2' ? null : (original as (...args: unknown[]) => unknown).call(this, kind, ...rest)
            } as typeof original
          })
        }
        const dialog = await openEditor(page)
        // Farger som skiller seg langs midtlinjene, der utsnittet ligger ved ytterproporsjonene.
        for (const [index, color] of [['3', 'e02020'], ['5', '2040e0'], ['1', '20c040'], ['7', 'e0c020']] as const) {
          await page.getByTestId('mesh-node-select').selectOption(index)
          await page.getByTestId('mesh-node-hex').fill(color)
          await page.getByTestId('mesh-node-hex').press('Enter')
        }

        for (const ratio of ['0,01', '100']) {
          await page.getByTestId('gradient-aspect').selectOption('custom')
          await page.getByTestId('gradient-aspect-ratio').fill(ratio)
          await page.getByTestId('gradient-aspect-ratio').press('Enter')
          await expect(page.getByTestId('mesh-stretch-note')).toBeVisible()

          // Lerretet har objektets størrelse i skjermens pikseltetthet – ikke hele den avlange flaten.
          const object = page.getByTestId('mesh-result').locator('.mesh-result__object')
          const canvas = object.locator('canvas')
          const box = (await object.boundingBox())!
          const size = await canvas.evaluate((element: HTMLCanvasElement) => ({ width: element.width, height: element.height }))
          expect(size.width).toBeLessThanOrEqual(2400)
          expect(size.height).toBeLessThanOrEqual(2400)
          expect(size.width).toBeCloseTo(box.width * 3, -1)
          expect(size.height).toBeCloseTo(box.height * 3, -1)
          const canvasBox = (await canvas.boundingBox())!
          expect(canvasBox.width).toBeCloseTo(box.width, 0)
          expect(canvasBox.height).toBeCloseTo(box.height, 0)

          // Forhåndsvisningen er tegnet: fargene skiller seg over flaten …
          const shown = await samples(page, canvas, { x: 0, y: 0, width: 1, height: 1 })
          const spread = Math.max(...shown.map((color) => Math.hypot(...color.map((v, k) => v - shown[0][k]))))
          expect(spread).toBeGreaterThan(60)

          // … og er det fyllet sliden faktisk får.
          await dialog.getByTestId('gradient-dialog-done').click()
          await page.keyboard.press('Escape')
          await showThemeExample(page)
          const slide = page.getByTestId('theme-preview').locator('.slide').first()
          await expect.poll(() => slide.evaluate((node) => getComputedStyle(node).backgroundImage)).toMatch(/^url\("blob:/)
          const filled = await samples(page, await bareBackground(page, slide), { x: 0, y: 0, width: 1, height: 1 })
          await page.evaluate(() => document.getElementById('bare-background')?.remove())
          const alike = shown.filter((color, i) => Math.hypot(...color.map((v, k) => v - filled[i][k])) < 40).length
          expect(alike).toBeGreaterThanOrEqual(shown.length - 3)

          await page.getByTestId('theme-front-background').click()
          await page.locator('.popover').getByTestId('fill-picker').getByTestId('fill-gradient-edit').click()
        }
      })
    }
  })

  test.describe('på en telefon', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

    test('ytterproporsjonene gir en arbeidsflate som kan brukes, og fyllet vises for seg', { tag: '@pr' }, async ({ page }) => {
      const dialog = await openEditor(page)
      for (let i = 0; i < 3; i++) {
        await page.getByTestId('mesh-rows-more').click()
        await page.getByTestId('mesh-cols-more').click()
      }
      await expect(page.locator('[data-mesh-node]')).toHaveCount(36)

      // Håndtaket som dras, ligger langs den lange siden av cellene, der det er plass til å forlenge det.
      for (const { ratio, axis, drag } of [
        { ratio: '0,01', axis: 'v+', drag: { x: 0, y: 20 } },
        { ratio: '100', axis: 'u+', drag: { x: 20, y: 0 } },
      ]) {
        await page.getByTestId('gradient-aspect').selectOption('custom')
        await page.getByTestId('gradient-aspect-ratio').fill(ratio)
        await page.getByTestId('gradient-aspect-ratio').press('Enter')
        await expect(page.getByTestId('mesh-stretch-note')).toBeVisible()
        // Hver runde starter fra et rett rutenett, så flyttingen i forrige runde ikke klemmer cellene.
        await page.getByTestId('mesh-reset-geometry').click()

        // Arbeidsflaten holdes innenfor 1:3 og 3:1, så punktene ligger fra hverandre.
        const stage = (await page.getByTestId('mesh-surface').boundingBox())!
        const aspect = stage.width / stage.height
        expect(aspect).toBeGreaterThan(0.3)
        expect(aspect).toBeLessThan(3.1)
        const [a, b, c] = await Promise.all([at(node(page, 14)), at(node(page, 15)), at(node(page, 20))])
        expect(b.x - a.x).toBeGreaterThan(15)
        expect(c.y - a.y).toBeGreaterThan(15)

        // Fyllet slik det blir: objektets proporsjoner.
        const result = (await page.getByTestId('mesh-result').locator('.mesh-result__object').boundingBox())!
        expect(result.width / result.height).toBeCloseTo(16 / 9, 0)

        // Et punkt og et håndtak flyttes med fingeren. Punktet flyttes bort fra
        // retningen håndtaket forlenges i, så cellen der får mer plass.
        const middle = node(page, 14)
        const start = await at(middle)
        await touchDrag(page, middle, -12, -8)
        await expect.poll(async () => distance(await at(middle), start)).toBeGreaterThan(6)
        await expect(page.getByTestId('mesh-node-select')).toHaveValue('14')
        const handle = page.locator(`[data-mesh-handle="${axis}"]`)
        const handleStart = await at(handle)
        await touchDrag(page, handle.locator('.mesh-overlay__handle-knob'), drag.x, drag.y)
        await expect.poll(async () => distance(await at(handle), handleStart)).toBeGreaterThan(10)
        await expect(page.getByTestId('mesh-node-select')).toHaveValue('14')
        await page.getByTestId('mesh-node-auto-handles').click()
        await expectAt(handle, handleStart)
        if (SCREENSHOTS) {
          await page.getByTestId('mesh-surface').evaluate((element) => element.scrollIntoView({ block: 'start' }))
          await dialog.screenshot({ path: `${SCREENSHOTS}/telefon-${ratio === '100' ? 'bred' : 'smal'}.png` })
        }
      }
    })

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
