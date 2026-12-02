import { expect, test, type Locator, type Page } from './fixtures'
import {
  addContentToZone,
  addPage,
  backToLibrary,
  caretInto,
  chooseFromToolbarMenu,
  chooseKindInInspector,
  createFromLibrary,
  stage,
  waitForSaved,
  zoneRects,
} from './helpers'

/**
 * Gradienter i fargevelgeren (§ 14.1, etappe 2 og 3), prøvd i en ekte
 * presentasjon med prøvebryteren `?gradienter` (lokal lagring, ingenting når
 * en server).
 *
 * Det som prøves, er det enhetstestene ikke kan: at håndtakene kan tas tak i
 * og dras med en ekte peker – mus og finger – at ett drag er ett angresteg i
 * presentasjonen, at tastaturet når alt, og at velgeren, biblioteket og
 * kontrastmerket virker der de brukes.
 */

const SCREENSHOTS = process.env.GRADIENT_SCREENSHOTS

/** Et nytt dekk med gradientene slått på, med temaeditoren åpen slik den er etter at dekket er laget. */
async function newDeck(page: Page, query = '?gradienter'): Promise<void> {
  await page.goto(`/${query}`)
  await page.getByTestId('new-presentation').click()
  await page.getByTestId('presentation-title-input').fill('Gradienter')
  await page.getByTestId('create-presentation').click()
  await expect(page.getByTestId('theme-modal')).toBeVisible()
}

async function setField(page: Page, testId: string, value: string): Promise<void> {
  const field = page.getByTestId(testId)
  await field.fill(value)
  await field.press('Enter')
}

/**
 * Editoren for forsidens bakgrunn, med den samme gradienten hver gang: tre
 * farger i 0–10, 55 og 90–100, midtpunkter 40 og 60, vinkel 135. Den lages
 * med editorens egne felt fra «Ny gradient».
 */
async function openEditor(page: Page): Promise<Locator> {
  await newDeck(page)
  await page.getByTestId('theme-front-background').click()
  await page.getByTestId('fill-mode-gradient').click()
  await page.getByTestId('fill-gradient-new').click()
  const dialog = page.getByTestId('gradient-dialog')
  await expect(dialog).toBeVisible()
  await page.getByTestId('gradient-add').click()
  await page.getByTestId('gradient-stop-0').focus()
  await setField(page, 'gradient-stop-end', '10')
  await page.getByTestId('gradient-stop-1').focus()
  await setField(page, 'gradient-stop-end', '55')
  await setField(page, 'gradient-stop-start', '55')
  await page.getByTestId('gradient-stop-2').focus()
  await setField(page, 'gradient-stop-start', '90')
  await page.getByTestId('gradient-transition-0').click()
  await setField(page, 'gradient-transition-midpoint', '40')
  await page.getByTestId('gradient-transition-1').click()
  await setField(page, 'gradient-transition-midpoint', '60')
  await setField(page, 'gradient-angle', '135')
  await page.getByTestId('gradient-stop-0').focus()
  return dialog
}

/** Angre og gjør om i presentasjonen, med tastaturet – også inne i dialogen. */
const undo = (page: Page) => page.keyboard.press('Control+z')
const redo = (page: Page) => page.keyboard.press('Control+Shift+z')

/** Midten av et håndtak, etter at det er rullet midt i dialogens synsfelt (ikke under overskriften). */
async function centreOf(target: Locator): Promise<{ x: number; y: number }> {
  await target.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'center' }))
  const box = await target.boundingBox()
  if (!box) throw new Error('Ikke synlig')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Et drag med musa i flere trinn, så editoren ser bevegelsen underveis. */
async function mouseDrag(page: Page, handle: Locator, dx: number, dy = 0): Promise<void> {
  const from = await centreOf(handle)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (dx * i) / 8, from.y + (dy * i) / 8)
  await page.mouse.up()
}

/** Et drag med en finger, gjennom nettleserens egne berøringshendelser. */
async function touchDrag(page: Page, handle: Locator, dx: number, dy = 0): Promise<void> {
  const from = await centreOf(handle)
  const session = await page.context().newCDPSession(page)
  const point = (i: number) => [{ x: from.x + (dx * i) / 8, y: from.y + (dy * i) / 8 }]
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) })
  for (let i = 1; i <= 8; i++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(i) })
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await session.detach()
}

const valueOf = async (handle: Locator) => Number(await handle.getAttribute('aria-valuenow'))

/**
 * Et håndtak har fått verdien – etter et angre eller gjør om, som kan vente et
 * øyeblikk mens editoren viser siden endringen er på.
 */
const expectValue = (handle: Locator, value: number) => expect(handle).toHaveAttribute('aria-valuenow', String(value))

test.describe('gradienteditoren', () => {
  test('flytter farger, kanter og midtpunkter med musa, og hvert drag er ett angresteg', { tag: '@pr' }, async ({ page }) => {
    await openEditor(page)

    const middle = page.getByTestId('gradient-stop-1')
    const before = await valueOf(middle)
    await mouseDrag(page, middle, 60)
    const after = await valueOf(middle)
    expect(after).toBeGreaterThan(before + 5)

    // Midtpunktet i den første overgangen.
    const midpoint = page.getByTestId('gradient-midpoint-0')
    const midpointBefore = await valueOf(midpoint)
    await mouseDrag(page, midpoint, -25)
    expect(await valueOf(midpoint)).toBeLessThan(midpointBefore)

    // En kant av en overgang.
    const edge = page.getByTestId('gradient-edge-1-to')
    const edgeBefore = await valueOf(edge)
    await mouseDrag(page, edge, 30)
    expect(await valueOf(edge)).toBeGreaterThan(edgeBefore)

    // Et trykk som ikke flytter noe, er ingen endring.
    await mouseDrag(page, middle, 0)

    // Escape midt i et drag legger alt tilbake, og lukker ikke dialogen.
    const held = await centreOf(middle)
    const heldAt = await valueOf(middle)
    await page.mouse.move(held.x, held.y)
    await page.mouse.down()
    await page.mouse.move(held.x - 80, held.y, { steps: 4 })
    expect(await valueOf(middle)).not.toBe(heldAt)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    expect(await valueOf(middle)).toBe(heldAt)
    await expect(page.getByTestId('gradient-dialog')).toBeVisible()

    // Tre angresteg – ett per drag, og ingen for trykket eller Escape – tar alle tre tilbake.
    await undo(page)
    await expectValue(edge, edgeBefore)
    await undo(page)
    await expectValue(midpoint, midpointBefore)
    await undo(page)
    await expectValue(middle, before)
  })

  test('legger til, fjerner, ordner og snur farger, og bytter type', { tag: '@pr' }, async ({ page }) => {
    await openEditor(page)
    const stops = page.locator('[data-testid^="gradient-stop-"][role="slider"]')
    await expect(stops).toHaveCount(3)
    await page.getByTestId('gradient-add').click()
    await expect(stops).toHaveCount(4)
    await page.getByTestId('gradient-stop-remove').click()
    await expect(stops).toHaveCount(3)

    const first = await page.getByTestId('gradient-stop-0').getAttribute('data-color')
    await page.getByTestId('gradient-stop-0').focus()
    await page.getByTestId('gradient-stop-later').click()
    await expect(page.getByTestId('gradient-stop-1')).toHaveAttribute('data-color', first!)

    await page.getByTestId('gradient-reverse').click()
    await expect(page.getByTestId('gradient-stop-1')).toHaveAttribute('data-color', first!)
    const reversed = await valueOf(page.getByTestId('gradient-stop-1'))
    await page.getByTestId('gradient-distribute').click()
    const distributed = await valueOf(page.getByTestId('gradient-stop-1'))
    expect(distributed).not.toBe(reversed)
    // En gradient som alt er jevnt fordelt, endres ikke – og får ikke et angresteg til.
    await page.getByTestId('gradient-distribute').click()
    await undo(page)
    await expectValue(page.getByTestId('gradient-stop-1'), reversed)
    await redo(page)
    await expectValue(page.getByTestId('gradient-stop-1'), distributed)

    await page.getByTestId('gradient-type-radial').click()
    await expect(page.getByTestId('gradient-center')).toBeVisible()
    // Sentrum dras i forhåndsvisningen.
    await mouseDrag(page, page.getByTestId('gradient-center'), -60, 20)
    expect(await valueOf(page.getByTestId('gradient-center'))).toBeLessThan(50)
    await page.getByTestId('gradient-center-reset').click()
    expect(await valueOf(page.getByTestId('gradient-center'))).toBe(50)

    // Tilbake til lineær: vinkelen fra før er husket.
    await page.getByTestId('gradient-type-linear').click()
    await expect(page.getByTestId('gradient-angle')).toHaveValue('135')

    // Egne proporsjoner begynner på proporsjonene til det som fylles: en 16:9-side.
    await page.getByTestId('gradient-aspect').selectOption('custom')
    await expect(page.getByTestId('gradient-aspect')).toHaveValue('custom')
    await expect(page.getByTestId('gradient-aspect-ratio')).toHaveValue(/^1,77/)
  })

  test('når alt med tastaturet', { tag: '@pr' }, async ({ page }) => {
    await openEditor(page)
    const middle = page.getByTestId('gradient-stop-1')
    await middle.focus()
    const before = await valueOf(middle)
    await page.keyboard.press('ArrowRight')
    expect(await valueOf(middle)).toBe(before + 1)
    await page.keyboard.press('Shift+ArrowLeft')
    expect(await valueOf(middle)).toBe(before - 9)
    // To tastetrykk, to angresteg.
    await undo(page)
    await expectValue(middle, before + 1)
    await undo(page)
    await expectValue(middle, before)

    const angle = page.getByTestId('gradient-angle')
    // Escape i et tallfelt forkaster det som er skrevet, ikke dialogen.
    await angle.fill('12')
    await angle.press('Escape')
    await expect(angle).toHaveValue('135')
    await expect(page.getByTestId('gradient-dialog')).toBeVisible()
    await angle.fill('90,5')
    await angle.press('Enter')
    expect(await valueOf(page.getByTestId('gradient-angle-dial'))).toBe(90.5)
    await page.getByTestId('gradient-angle-dial').focus()
    await page.keyboard.press('Shift+ArrowRight')
    expect(await valueOf(page.getByTestId('gradient-angle-dial'))).toBe(105)

    await page.getByTestId('gradient-stop-1').focus()
    await page.keyboard.press('Delete')
    await expect(page.locator('[data-testid^="gradient-stop-"][role="slider"]')).toHaveCount(2)
  })

  test('et tall som er skrevet, lagres på sin farge før en annen velges', { tag: '@pr' }, async ({ page }) => {
    await openEditor(page)
    await page.getByTestId('gradient-stop-0').focus()
    // Skrevet, ikke lagret – så trykkes en annen farge.
    await page.getByTestId('gradient-stop-end').fill('20')
    await mouseDrag(page, page.getByTestId('gradient-stop-1'), 0)
    await expect(page.getByTestId('gradient-stop-panel').locator('legend')).toHaveText('Farge 2 av 3')
    await expect(page.getByTestId('gradient-stop-start')).toHaveValue('55')
    await expect(page.getByTestId('gradient-stop-end')).toHaveValue('55')
    await expect(page.getByTestId('gradient-stop-0')).toHaveAttribute('aria-valuenow', '20')
    // Tallet ble ett angresteg.
    await undo(page)
    await expect(page.getByTestId('gradient-stop-0')).toHaveAttribute('aria-valuenow', '10')
    await redo(page)
    await expect(page.getByTestId('gradient-stop-0')).toHaveAttribute('aria-valuenow', '20')

    // Et drag rett etter et skrevet tall regner fra tallet, ikke fra det gamle.
    await page.getByTestId('gradient-stop-start').fill('50')
    await mouseDrag(page, page.getByTestId('gradient-stop-0'), 30)
    await page.getByTestId('gradient-stop-1').focus()
    await expect(page.getByTestId('gradient-stop-start')).toHaveValue('50')

    // «Fra» forbi «Til» flytter ikke «Til».
    await page.getByTestId('gradient-stop-start').fill('70')
    await page.getByTestId('gradient-stop-start').press('Enter')
    await expect(page.getByTestId('gradient-stop-start')).toHaveValue('55')
    await expect(page.getByTestId('gradient-stop-end')).toHaveValue('55')
  })

  test('et drag av en kant eller et midtpunkt regner fra tallet som nettopp ble skrevet', { tag: '@pr' }, async ({ page }) => {
    await openEditor(page)
    await page.getByTestId('gradient-transition-0').click()
    const edge = page.getByTestId('gradient-edge-0-from')
    const pixelsPerPercent = (await page.getByTestId('gradient-stripe-bar').boundingBox())!.width / 100

    // «Fra» 25, ikke lagret – og så dras den samme kanten 5 prosentpoeng.
    await page.getByTestId('gradient-transition-from').fill('25')
    await mouseDrag(page, edge, 5 * pixelsPerPercent)
    expect(await valueOf(edge)).toBeCloseTo(30, 0)

    // Midtpunkt 20, ikke lagret – og så dras midtpunktet.
    const midpoint = page.getByTestId('gradient-midpoint-0')
    await page.getByTestId('gradient-transition-midpoint').fill('20')
    await mouseDrag(page, midpoint, 3 * pixelsPerPercent)
    // 3 prosentpoeng av aksen i en overgang fra 30 til 55 er 12 % av overgangen.
    expect(await valueOf(midpoint)).toBeCloseTo(32, 0)

    // Overgangen gjøres smalere (til 45) før midtpunktet dras: draget regner med den nye bredden.
    await page.getByTestId('gradient-transition-to').fill('45')
    const before = await valueOf(midpoint)
    await mouseDrag(page, midpoint, 3 * pixelsPerPercent)
    // 3 prosentpoeng av en overgang fra 30 til 45 er 20 % av den.
    expect((await valueOf(midpoint)) - before).toBeCloseTo(20, 0)
  })

  test('angre midt i et drag avbryter draget', { tag: '@pr' }, async ({ page }) => {
    await openEditor(page)
    const middle = page.getByTestId('gradient-stop-1')
    const start = await valueOf(middle)
    await mouseDrag(page, middle, 40)
    const dragged = await valueOf(middle)
    expect(dragged).not.toBe(start)
    const held = await centreOf(middle)
    await page.mouse.move(held.x, held.y)
    await page.mouse.down()
    await page.mouse.move(held.x + 50, held.y, { steps: 4 })
    await undo(page)
    await page.mouse.move(held.x + 60, held.y, { steps: 2 })
    await page.mouse.up()
    // Angret, og draget som var i gang, la ikke den gamle gradienten tilbake.
    await expectValue(middle, start)
    await redo(page)
    await expectValue(middle, dragged)
  })

  test('fyller forsiden fra biblioteket, og egne gradienter lagres, får nytt navn og slettes', { tag: '@pr' }, async ({ page }) => {
    await newDeck(page)
    const preview = page.getByTestId('theme-preview').locator('.slide').first()
    const backgroundImage = () => preview.evaluate((node) => getComputedStyle(node).backgroundImage)
    await page.getByTestId('theme-front-background').click()
    const picker = page.locator('.popover').getByTestId('fill-picker')
    await expect(picker.getByTestId('fill-mode-solid')).toHaveAttribute('aria-pressed', 'true')

    // En innebygd gradient: en kopi fyller forsiden.
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:hav"]').click()
    await expect(picker.locator('[data-gradient-id="builtin:hav"]')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(backgroundImage).toContain('linear-gradient')

    // Lagres i eget bibliotek, endres og lagres tilbake i den.
    await picker.getByTestId('fill-gradient-edit').click()
    const dialog = page.getByTestId('gradient-dialog')
    await dialog.getByTestId('gradient-save-new').click()
    await dialog.getByTestId('gradient-save-name').fill('Min hav')
    await dialog.getByTestId('gradient-save-submit').click()
    await expect(dialog.getByTestId('gradient-save-new')).toBeVisible()
    await expect(dialog.getByTestId('gradient-save-origin')).toHaveCount(0)
    await dialog.getByTestId('gradient-reverse').click()
    await dialog.getByTestId('gradient-save-origin').click()
    await expect(dialog.getByTestId('gradient-save-origin')).toHaveCount(0)
    await dialog.getByTestId('gradient-dialog-done').click()
    await expect(dialog).toHaveCount(0)
    const own = picker.getByRole('group', { name: 'Mine gradienter' }).getByRole('button')
    await expect(own).toHaveCount(1)
    await expect(own).toHaveAttribute('aria-label', 'Min hav')
    await expect(own).toHaveAttribute('aria-pressed', 'true')
    // Hav selv er ikke endret.
    await expect(picker.locator('[data-gradient-id="builtin:hav"]')).toHaveAttribute('aria-pressed', 'false')

    // Nytt navn.
    await picker.getByTestId('gradient-library-manage').click()
    const library = page.getByTestId('gradient-library-dialog')
    await library.getByTestId('gradient-library-name').fill('Dyphav')
    await library.getByTestId('gradient-library-name').press('Enter')
    await library.getByRole('button', { name: 'Ferdig' }).click()
    await expect(own).toHaveAttribute('aria-label', 'Dyphav')

    // Ensfarget igjen: paletten, og forsiden er en farge.
    await picker.getByTestId('fill-mode-solid').click()
    await picker.getByTestId('palette').locator('[data-color]').first().click()
    await expect.poll(backgroundImage).toBe('none')
    await page.keyboard.press('Escape')
    await page.getByTestId('theme-done').click()

    // Biblioteket er lagret: det er der etter en omlasting.
    await page.reload()
    await chooseFromToolbarMenu(page, 'presentation', 'open-theme')
    await page.getByTestId('theme-front-background').click()
    await picker.getByTestId('fill-mode-gradient').click()
    await expect(own).toHaveAttribute('aria-label', 'Dyphav')

    // Slettet fra biblioteket – forsiden beholder det den har.
    await picker.getByTestId('gradient-library-manage').click()
    await library.getByTestId('gradient-library-delete').click()
    await page.getByRole('button', { name: 'Slett', exact: true }).click()
    await library.getByRole('button', { name: 'Ferdig' }).click()
    await expect(own).toHaveCount(0)
  })

  test('kontrastmerket vises i redigeringen, og aldri når presentasjonen vises', { tag: '@pr' }, async ({ page }) => {
    await openEditor(page)
    // Svart til hvitt: verken svart eller hvit tekst kan leses over hele flaten.
    for (const [index, color] of [[0, '#000000'], [2, '#ffffff']] as const) {
      await page.getByTestId(`gradient-stop-${index}`).focus()
      await page.getByTestId('gradient-stop-color').click()
      await page.locator('.popover').last().locator(`[data-color="${color}"]`).click()
      await page.keyboard.press('Escape')
    }
    await page.getByTestId('gradient-stop-1').focus()
    await page.getByTestId('gradient-stop-remove').click()
    await expect(page.getByTestId('gradient-dialog').getByTestId('contrast-note')).toBeVisible()
    await page.getByTestId('gradient-dialog-done').click()
    await page.keyboard.press('Escape')
    await page.getByTestId('theme-done').click()

    const badge = page.getByTestId('contrast-badge')
    await expect(badge).toBeVisible()
    await badge.click()
    await expect(page.getByTestId('contrast-badge-detail')).toContainText('bakgrunnen')
    await page.keyboard.press('Escape')

    // Presentasjonsmodus har ikke merket.
    await page.keyboard.press('F5')
    await expect(badge).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(badge).toBeVisible()
  })

  test('uten prøvebryteren er fargevelgeren bare paletten', { tag: '@pr' }, async ({ page }) => {
    await newDeck(page, '')
    await page.getByTestId('theme-front-background').click()
    await expect(page.locator('.popover').getByTestId('palette')).toBeVisible()
    await expect(page.getByTestId('fill-picker')).toHaveCount(0)
  })

  test('prøven lagrer for seg: et vanlig dekk er urørt, og prøvens dekk kan åpnes igjen', { tag: '@pr' }, async ({ page, context }) => {
    // Et vanlig dekk først, i en vanlig fane.
    const ordinary = await context.newPage()
    await ordinary.goto('/')
    await createFromLibrary(ordinary, 'Vanlig')
    await backToLibrary(ordinary)

    // Prøven ser det ikke, og dens eget dekk får en gradient.
    await page.goto('/?gradienter')
    await expect(page.getByTestId('presentation-grid')).toBeVisible()
    await expect(page.getByTestId('presentation-grid')).not.toContainText('Vanlig')
    await page.getByTestId('new-presentation').click()
    await page.getByTestId('presentation-title-input').fill('Gradienter')
    await page.getByTestId('create-presentation').click()
    await page.getByTestId('theme-front-background').click()
    await page.locator('.popover').getByTestId('fill-mode-gradient').click()
    await page.locator('.popover [data-gradient-id="builtin:hav"]').click()
    await page.keyboard.press('Escape')
    await page.getByTestId('theme-done').click()
    await waitForSaved(page)

    // Den vanlige fanen: det vanlige dekket åpnes som før, prøvens finnes ikke.
    await ordinary.reload()
    await expect(ordinary.getByTestId('presentation-grid')).not.toContainText('Gradienter')
    await ordinary.getByTestId('presentation-card').filter({ hasText: 'Vanlig' }).click()
    await expect(ordinary.getByTestId('stage-slide')).toBeVisible()

    // Prøvens dekk åpnes igjen etter en omlasting, med gradienten.
    await page.reload()
    await expect(page.getByTestId('stage-slide')).toBeVisible()
    await expect
      .poll(() => stage(page).locator('.slide').first().evaluate((element) => getComputedStyle(element).backgroundImage))
      .toContain('linear-gradient')
    await backToLibrary(page)
    await expect(page.getByTestId('presentation-grid')).toContainText('Gradienter')
    await expect(page.getByTestId('presentation-grid')).not.toContainText('Vanlig')
  })

  test.describe('på en telefon', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

    test('flytter en farge og sentrum med fingeren', { tag: '@pr' }, async ({ page }) => {
      await openEditor(page)
      const middle = page.getByTestId('gradient-stop-1')
      const before = await valueOf(middle)
      await touchDrag(page, middle, 50)
      const moved = await valueOf(middle)
      expect(moved).toBeGreaterThan(before + 5)

      await page.getByTestId('gradient-type-radial').tap()
      await touchDrag(page, page.getByTestId('gradient-center'), 40, 20)
      expect(await valueOf(page.getByTestId('gradient-center'))).toBeGreaterThan(50)
      // Ingenting stikker ut på siden av skjermen.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow).toBeLessThanOrEqual(0)
      if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/telefon.png`, fullPage: true })
    })

    test('velger og flytter farger og overganger som ligger oppå hverandre', { tag: '@pr' }, async ({ page }) => {
      await openEditor(page)
      // Farge 2 skyves helt bort til farge 3: håndtakene ligger oppå hverandre,
      // og overgangen mellom dem er skarp.
      await page.getByTestId('gradient-stop-1').focus()
      for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight')
      const stack = await centreOf(page.getByTestId('gradient-stop-2'))
      expect(await centreOf(page.getByTestId('gradient-stop-1'))).toEqual(stack)
      const legend = page.getByTestId('gradient-stop-panel').locator('legend')
      await expect(legend).toHaveText('Farge 2 av 3')

      // Et nytt trykk på det samme stedet velger den som ligger under, og tilbake.
      await page.touchscreen.tap(stack.x, stack.y)
      await expect(legend).toHaveText('Farge 3 av 3')
      await page.touchscreen.tap(stack.x, stack.y)
      await expect(legend).toHaveText('Farge 2 av 3')
      // Forrige og neste i panelet.
      await page.getByTestId('gradient-select-next').tap()
      await expect(legend).toHaveText('Farge 3 av 3')
      await page.getByTestId('gradient-select-previous').tap()
      await expect(legend).toHaveText('Farge 2 av 3')

      // Den skarpe overgangen mellom dem flyttes som en helhet i feltet over
      // kantene, selv om kantene og midtpunktet står oppå hverandre.
      const edges = async () => [
        await valueOf(page.getByTestId('gradient-edge-1-from')),
        await valueOf(page.getByTestId('gradient-edge-1-to')),
      ]
      expect(await edges()).toEqual([90, 90])
      await touchDrag(page, page.getByTestId('gradient-transition-1'), 20)
      const [from, to] = await edges()
      expect(from).toBeGreaterThan(90)
      expect(to).toBe(from)
      await expect(page.getByTestId('gradient-transition-panel')).toBeVisible()

      // Tilbake til fargene oppå hverandre. Den valgte ligger øverst og er den et drag flytter.
      await undo(page)
      await expect.poll(edges).toEqual([90, 90])
      await page.getByTestId('gradient-stop-1').focus()
      const stopsBefore = [await valueOf(page.getByTestId('gradient-stop-1')), await valueOf(page.getByTestId('gradient-stop-2'))]
      await touchDrag(page, page.getByTestId('gradient-stop-1'), -40)
      expect(await valueOf(page.getByTestId('gradient-stop-1'))).toBeLessThan(stopsBefore[0])
      expect(await valueOf(page.getByTestId('gradient-stop-2'))).toBe(stopsBefore[1])
    })

    test('et tall som er skrevet, lagres på sin farge når fingeren velger en annen', { tag: '@pr' }, async ({ page }) => {
      await openEditor(page)
      await page.getByTestId('gradient-stop-0').tap()
      await page.getByTestId('gradient-stop-end').fill('25')
      await touchDrag(page, page.getByTestId('gradient-stop-2'), 0)
      await expect(page.getByTestId('gradient-stop-panel').locator('legend')).toHaveText('Farge 3 av 3')
      await expect(page.getByTestId('gradient-stop-start')).toHaveValue('90')
      await expect(page.getByTestId('gradient-stop-0')).toHaveAttribute('aria-valuenow', '25')
    })
  })

  test('skjermbilder på en vanlig skjerm', async ({ page }) => {
    test.skip(!SCREENSHOTS, 'Bare når skjermbilder er bedt om')
    await openEditor(page)
    await page.getByTestId('gradient-transition-0').click()
    await page.getByTestId('gradient-dialog').screenshot({ path: `${SCREENSHOTS}/editor.png` })
    await page.getByTestId('gradient-dialog-done').click()
    await page.locator('.popover').screenshot({ path: `${SCREENSHOTS}/velger-gradient.png` })
    await page.getByTestId('fill-mode-solid').click()
    await page.locator('.popover').screenshot({ path: `${SCREENSHOTS}/velger-ensfarget.png` })
    await page.keyboard.press('Escape')
    await page.getByTestId('theme-done').click()
    await page.screenshot({ path: `${SCREENSHOTS}/editor-med-gradient.png` })
  })
})

/* ------------------------------------------------------------------ *
 * Der fargene faktisk velges
 * ------------------------------------------------------------------ */

/** Et nytt dekk med gradientene slått på, temaeditoren lukket. */
async function trialDeck(page: Page, title: string): Promise<void> {
  await page.goto('/?gradienter')
  await createFromLibrary(page, title)
  await expect(stage(page)).toBeVisible()
}

/** Filmstripens side nummer `index`, forsiden medregnet. */
async function selectPage(page: Page, index: number): Promise<void> {
  await page.getByTestId('filmstrip-item').nth(index).getByTestId('filmstrip-thumb').click()
}

const backgroundImage = (target: Locator) => () =>
  target.evaluate((element) => getComputedStyle(element).backgroundImage)

/** Fyllvelgeren i inspektørens del med denne overskriften. */
const inspectorPicker = (page: Page, heading: string) =>
  page.getByTestId('inspector').locator('section').filter({ hasText: heading }).getByTestId('fill-picker')

/** Et drag som holdes: tar tak og flytter, uten å slippe. */
async function holdDrag(page: Page, handle: Locator, dx: number): Promise<void> {
  const from = await centreOf(handle)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  for (let i = 1; i <= 6; i++) await page.mouse.move(from.x + (dx * i) / 6, from.y)
}

test.describe('gradienter der fargene velges', () => {
  test('inndelingene: valget, fanen og opphavet følger aldri med til en annen inndeling', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'Inndelinger')
    await addPage(page, 'section')
    await page.getByTestId('section-title-input').fill('Del to')
    await page.getByTestId('create-section').click()
    await expect(page.getByTestId('filmstrip-item')).toHaveCount(3)
    const sectionIndex = 2
    await selectPage(page, sectionIndex)
    const picker = inspectorPicker(page, 'Bakgrunnsfarge')
    const slide = stage(page).locator('.slide').first()

    // En gradient fra biblioteket på inndelingen, lagret som egen.
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:hav"]').click()
    await expect.poll(backgroundImage(slide)).toContain('linear-gradient')
    await picker.getByTestId('fill-gradient-edit').click()
    const dialog = page.getByTestId('gradient-dialog')
    await dialog.getByTestId('gradient-save-new').click()
    await dialog.getByTestId('gradient-save-name').fill('Min hav')
    await dialog.getByTestId('gradient-save-submit').click()
    await expect(dialog.getByTestId('gradient-save-new')).toBeVisible()
    await dialog.getByTestId('gradient-dialog-done').click()

    // Forsiden: en annen velger. Ensfarget, som den er, og ingen «Lagre i Min hav».
    await selectPage(page, 0)
    await expect(picker.getByTestId('fill-mode-solid')).toHaveAttribute('aria-pressed', 'true')
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:skog"]').click()
    await picker.getByTestId('fill-gradient-edit').click()
    await dialog.getByTestId('gradient-reverse').click()
    await expect(dialog.getByTestId('gradient-save-new')).toBeVisible()
    await expect(dialog.getByTestId('gradient-save-origin')).toHaveCount(0)
    await dialog.getByTestId('gradient-dialog-done').click()
    await expect(dialog).toHaveCount(0)

    // En fane som bare er valgt, gjelder til fyllet endres – også av et angre.
    await picker.getByTestId('fill-mode-solid').click()
    await expect(picker.getByTestId('palette')).toBeVisible()
    await undo(page)
    await expect(picker.getByTestId('fill-mode-gradient')).toHaveAttribute('aria-pressed', 'true')
    await expect(picker.locator('[data-gradient-id="builtin:skog"]')).toHaveAttribute('aria-pressed', 'true')

    // Inndelingen har fortsatt sin egen.
    await selectPage(page, sectionIndex)
    await expect(picker.getByTestId('fill-mode-gradient')).toHaveAttribute('aria-pressed', 'true')
    await expect(picker.getByRole('group', { name: 'Mine gradienter' }).getByRole('button')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  test('utkastet vises på sliden mens det dras, og lagres først når det slippes', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'Utkast')
    await selectPage(page, 0)
    const picker = inspectorPicker(page, 'Bakgrunnsfarge')
    const slide = stage(page).locator('.slide').first()
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:skumring"]').click()
    await picker.getByTestId('fill-gradient-edit').click()
    const before = await backgroundImage(slide)()

    await holdDrag(page, page.getByTestId('gradient-stop-1'), 120)
    await expect.poll(backgroundImage(slide)).not.toBe(before)
    const during = await backgroundImage(slide)()
    // Escape legger utkastet bort: ingenting er lagret.
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect.poll(backgroundImage(slide)).toBe(before)

    await holdDrag(page, page.getByTestId('gradient-stop-1'), 120)
    await expect.poll(backgroundImage(slide)).toBe(during)
    await page.mouse.up()
    await expect.poll(backgroundImage(slide)).toBe(during)
    // Ett angresteg for draget, og utkastet før det var aldri et.
    await undo(page)
    await expect.poll(backgroundImage(slide)).toBe(before)

    // Angre midt i et drag: utkastet er borte, og angre gjelder det som var lagret.
    await holdDrag(page, page.getByTestId('gradient-stop-1'), 120)
    await expect.poll(backgroundImage(slide)).toBe(during)
    await undo(page)
    await page.mouse.up()
    await expect.poll(backgroundImage(slide)).toBe('none')
  })

  test('en korttittel: Standard, gradient, angre og kontekstmenyen', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'Kort')
    const [zone] = await zoneRects(page)
    await addContentToZone(page, zone.id, 'titled-card')
    await stage(page).getByTestId('slide-title').locator('.ProseMirror').click()
    const header = stage(page).locator('.card-header')
    const picker = inspectorPicker(page, 'Tittelfarge')

    await expect(picker.getByTestId('fill-mode-standard')).toHaveAttribute('aria-pressed', 'true')
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:hav"]').click()
    await expect.poll(backgroundImage(header)).toContain('linear-gradient')
    await expect(picker.getByTestId('fill-mode-gradient')).toHaveAttribute('aria-pressed', 'true')

    // Angre: tilbake til Standard, og fanen følger med.
    await undo(page)
    await expect.poll(backgroundImage(header)).toBe('none')
    await expect(picker.getByTestId('fill-mode-standard')).toHaveAttribute('aria-pressed', 'true')

    // Kontekstmenyen har gradientene på en egen rad.
    await header.click({ button: 'right' })
    await page.getByTestId('menu-card-color').click()
    await page.getByTestId('menu-card-color-content').locator('[data-gradient-id="builtin:skog"]').click()
    await expect.poll(backgroundImage(header)).toContain('linear-gradient')
    await expect(picker.locator('[data-gradient-id="builtin:skog"]')).toHaveAttribute('aria-pressed', 'true')

    // Standard igjen fra velgeren.
    await picker.getByTestId('fill-mode-standard').click()
    await expect.poll(backgroundImage(header)).toBe('none')
  })

  test('en bildetekst får gradient fra inspektøren', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'Bildetekst')
    await page.getByTestId('empty-zone-image').click()
    await page.getByTestId('image-input').setInputFiles({
      name: 'bånd.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 200"><rect width="800" height="200" fill="#4070d0"/></svg>',
      ),
    })
    const picture = stage(page).locator('.image-panel')
    await expect(stage(page).locator('img.image-panel__img')).toBeVisible()
    await picture.click({ button: 'right' })
    await page.getByTestId('menu-caption').click()
    await page.getByTestId('menu-caption-bottom').click()
    await expect(stage(page).locator('.image-caption .tiptap')).toBeFocused()
    await page.keyboard.type('En bildetekst')
    await expect(stage(page).locator('.image-caption')).toContainText('En bildetekst')
    const caption = stage(page).locator('.image-caption')
    const picker = inspectorPicker(page, 'Bakgrunnsfarge for bildeteksten')
    await expect(picker.getByTestId('fill-mode-standard')).toHaveAttribute('aria-pressed', 'true')
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:sand"]').click()
    await expect.poll(backgroundImage(caption)).toContain('gradient')

    // Svart til hvitt på bildeteksten alene: merket, med bildetekstens egen forklaring.
    await expect(page.getByTestId('contrast-badge')).toHaveCount(0)
    await picker.getByTestId('fill-gradient-edit').click()
    for (const [index, color] of [[0, '#000000'], [1, '#ffffff']] as const) {
      await page.getByTestId(`gradient-stop-${index}`).focus()
      await page.getByTestId('gradient-stop-color').click()
      await page.locator('.popover').last().locator(`[data-color="${color}"]`).click()
      await page.keyboard.press('Escape')
    }
    while ((await page.getByTestId('gradient-stop-2').count()) > 0) {
      await page.getByTestId('gradient-stop-2').focus()
      await page.getByTestId('gradient-stop-remove').click()
    }
    await expect(page.getByTestId('gradient-dialog').getByTestId('contrast-note')).toContainText('Bildeteksten er hvit')
    await page.getByTestId('gradient-dialog-done').click()
    await page.getByTestId('contrast-badge').click()
    await expect(page.getByTestId('contrast-badge-detail')).toContainText('en bildetekst')
    await expect(page.getByTestId('contrast-badge-detail')).toContainText('Bildeteksten er hvit')
    await page.keyboard.press('Escape')

    await picker.getByTestId('fill-mode-standard').click()
    await expect.poll(backgroundImage(caption)).toBe('none')
    await expect(page.getByTestId('contrast-badge')).toHaveCount(0)
  })

  test('en overskrift: hvert valg er ett angresteg, også rett etter skriving, og aldri på feil overskrift', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'Overskrifter')
    const [zone] = await zoneRects(page)
    await addContentToZone(page, zone.id, 'untitled-card')
    const body = stage(page).locator('.subfield .tiptap').first()
    await caretInto(body)
    await page.keyboard.type('Første')
    await page.getByTestId('format-heading').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Andre')
    await page.getByTestId('format-heading').click()
    const headings = stage(page).locator('.subfield h1')
    await expect(headings).toHaveCount(2)
    const second = headings.nth(1)

    // To raske valg rett etter skriving: to angresteg, ingen slått sammen med teksten.
    await page.getByTestId('heading-color').click()
    const popover = page.locator('.popover')
    await popover.getByTestId('fill-mode-gradient').click()
    await popover.locator('[data-gradient-id="builtin:hav"]').click()
    await expect(second).toHaveAttribute('data-color', /linear/)
    const hav = await second.getAttribute('data-color')
    await popover.locator('[data-gradient-id="builtin:skog"]').click()
    await expect(second).not.toHaveAttribute('data-color', hav!)
    const skog = await second.getAttribute('data-color')

    // Editoren har overskriftens egne proporsjoner, og utkastet vises på den.
    await popover.getByTestId('fill-gradient-edit').click()
    const box = await second.boundingBox()
    const aspect = await page
      .getByTestId('gradient-preview')
      .evaluate((element) => Number((element as HTMLElement).style.getPropertyValue('--gradient-aspect')))
    expect(aspect).toBeCloseTo(box!.width / box!.height, 1)
    const painted = backgroundImage(second)
    const shownBefore = await painted()
    await holdDrag(page, page.getByTestId('gradient-stop-0'), 100)
    await expect.poll(painted).not.toBe(shownBefore)
    await expect(second).toHaveAttribute('data-color', skog!)
    await page.mouse.up()
    await expect(second).not.toHaveAttribute('data-color', skog!)

    // Angre i dialogen: draget, så Skog – og den første overskriften er aldri rørt.
    await undo(page)
    await expect(second).toHaveAttribute('data-color', skog!)
    await expect(headings.first()).not.toHaveAttribute('data-color')
    await page.getByTestId('gradient-dialog-done').click()
    await page.keyboard.press('Escape')

    // Skriving etter valget er sitt eget steg.
    await caretInto(second)
    await page.keyboard.press('End')
    await page.keyboard.type(' mer')
    await expect(second).toHaveText('Andre mer')
    await undo(page)
    await expect(second).toHaveText('Andre')
    await expect(second).toHaveAttribute('data-color', skog!)
    await undo(page)
    await expect(second).toHaveAttribute('data-color', hav!)
    await undo(page)
    await expect(second).not.toHaveAttribute('data-color')
    await expect(second).toHaveText('Andre')
    await expect(headings.first()).not.toHaveAttribute('data-color')

    // Fra kontekstmenyen rett etter skriving: også sitt eget steg.
    await caretInto(second)
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await second.click({ button: 'right' })
    await page.getByTestId('menu-accent-color').click()
    await page.getByTestId('menu-accent-color-content').locator('[data-gradient-id="builtin:sand"]').click()
    await expect(second).toHaveAttribute('data-color', /linear/)
    await undo(page)
    await expect(second).not.toHaveAttribute('data-color')
    await expect(second).toHaveText('Andre!')
  })

  test('«Lagre i …» bare i gradienten fyllet kom fra: kontekstmenyen, lik verdi, angre og en annen korttype', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'Opphav')
    const [zone] = await zoneRects(page)
    await addContentToZone(page, zone.id, 'titled-card')
    await stage(page).getByTestId('slide-title').locator('.ProseMirror').click()
    const picker = inspectorPicker(page, 'Tittelfarge')
    const dialog = page.getByTestId('gradient-dialog')
    const own = (scope: Locator, name = 'Mitt nordlys') => scope.locator(`[data-gradient-id][aria-label="${name}"]`)

    // «Mitt nordlys» i biblioteket, og valgt derfra: opphavet er den.
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:nordlys"]').click()
    await picker.getByTestId('fill-gradient-edit').click()
    await dialog.getByTestId('gradient-save-new').click()
    await dialog.getByTestId('gradient-save-name').fill('Mitt nordlys')
    await dialog.getByTestId('gradient-save-submit').click()
    await expect(dialog.getByTestId('gradient-save-new')).toBeVisible()
    await dialog.getByTestId('gradient-dialog-done').click()
    await own(picker).click()

    // En annen gradient fra kontekstmenyen: den endres, men lagres aldri i «Mitt nordlys».
    const header = stage(page).locator('.card-header')
    await header.click({ button: 'right' })
    await page.getByTestId('menu-card-color').click()
    await page.getByTestId('menu-card-color-content').locator('[data-gradient-id="builtin:skog"]').click()
    await picker.getByTestId('fill-gradient-edit').click()
    await dialog.getByTestId('gradient-reverse').click()
    await expect(dialog.getByTestId('gradient-save-new')).toBeVisible()
    await expect(dialog.getByTestId('gradient-save-origin')).toHaveCount(0)

    // Angret tilbake til «Mitt nordlys»: da er den opphavet igjen.
    await undo(page)
    await undo(page)
    await dialog.getByTestId('gradient-reverse').click()
    await expect(dialog.getByTestId('gradient-save-origin')).toHaveText('Lagre i «Mitt nordlys»')

    // Lik verdi er ikke opphav: «Snudd nordlys» fra kontekstmenyen, snudd tilbake
    // så den er lik «Mitt nordlys», er en endring av «Snudd nordlys».
    await dialog.getByTestId('gradient-save-new').click()
    await dialog.getByTestId('gradient-save-name').fill('Snudd nordlys')
    await dialog.getByTestId('gradient-save-submit').click()
    await expect(dialog.getByTestId('gradient-save-new')).toBeVisible()
    await dialog.getByTestId('gradient-dialog-done').click()
    await own(picker).click()
    await header.click({ button: 'right' })
    await page.getByTestId('menu-card-color').click()
    await own(page.getByTestId('menu-card-color-content'), 'Snudd nordlys').click()
    await picker.getByTestId('fill-gradient-edit').click()
    await dialog.getByTestId('gradient-reverse').click()
    await expect(dialog.getByTestId('gradient-save-new')).toBeVisible()
    await expect(dialog.getByTestId('gradient-save-origin')).toHaveCount(0)
    await setField(page, 'gradient-angle', '30')
    await expect(dialog.getByTestId('gradient-save-origin')).toHaveCount(0)
    await dialog.getByTestId('gradient-dialog-done').click()

    // En annen korttype er et annet fyll: opphavet følger ikke med, selv til den samme gradienten.
    await chooseKindInInspector(page, 'untitled-card')
    const cardPicker = inspectorPicker(page, 'Kortfarge')
    await stage(page).locator(`.slide-zone[data-node-id="${zone.id}"]`).click({ button: 'right' })
    await page.getByTestId('menu-card-color').click()
    await own(page.getByTestId('menu-card-color-content')).click()
    await expect(cardPicker.getByTestId('fill-mode-gradient')).toHaveAttribute('aria-pressed', 'true')
    await cardPicker.getByTestId('fill-gradient-edit').click()
    await dialog.getByTestId('gradient-reverse').click()
    await expect(dialog.getByTestId('gradient-save-new')).toBeVisible()
    await expect(dialog.getByTestId('gradient-save-origin')).toHaveCount(0)
  })

  test('et utvalg over to overskrifter: velgeren gjelder bare den markøren står i, også ved angre og gjør om', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'To overskrifter')
    const [zone] = await zoneRects(page)
    await addContentToZone(page, zone.id, 'untitled-card')
    const body = stage(page).locator('.subfield .tiptap').first()
    await caretInto(body)
    await page.keyboard.type('Første')
    await page.getByTestId('format-heading').click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Andre')
    await page.getByTestId('format-heading').click()
    const headings = stage(page).locator('.subfield h1')
    await expect(headings).toHaveCount(2)
    const [first, second] = [headings.first(), headings.nth(1)]

    // Et utvalg fra inni den første til inni den andre: markøren står i den første.
    await caretInto(first)
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+ArrowDown')
    await page.keyboard.press('Shift+End')
    await page.getByTestId('heading-color').click()
    const popover = page.locator('.popover')
    await popover.getByTestId('fill-mode-gradient').click()
    await popover.locator('[data-gradient-id="builtin:hav"]').click()
    await expect(first).toHaveAttribute('data-color', /linear/)
    await expect(second).not.toHaveAttribute('data-color')
    const hav = await first.getAttribute('data-color')

    // Utkastet og den ferdige endringen gjelder den samme.
    await popover.getByTestId('fill-gradient-edit').click()
    const painted = backgroundImage(first)
    const before = await painted()
    await holdDrag(page, page.getByTestId('gradient-stop-0'), 100)
    await expect.poll(painted).not.toBe(before)
    await expect(second).not.toHaveAttribute('style', /gradient/)
    await page.mouse.up()
    await expect(first).not.toHaveAttribute('data-color', hav!)
    const dragged = await first.getAttribute('data-color')
    await expect(second).not.toHaveAttribute('data-color')

    await undo(page)
    await expect(first).toHaveAttribute('data-color', hav!)
    await redo(page)
    await expect(first).toHaveAttribute('data-color', dragged!)
    await undo(page)
    await undo(page)
    await expect(first).not.toHaveAttribute('data-color')
    await redo(page)
    await expect(first).toHaveAttribute('data-color', hav!)
    await expect(second).not.toHaveAttribute('data-color')
  })

  test('utkastet tegnes i miniatyren også, mens dokumentet og angreloggen er urørt', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'Miniatyr')
    const [zone] = await zoneRects(page)
    await addContentToZone(page, zone.id, 'untitled-card')
    const picker = inspectorPicker(page, 'Kortfarge')
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:skumring"]').click()
    const card = backgroundImage(stage(page).locator('[data-content-kind="untitled-card"]'))
    const thumb = backgroundImage(page.locator('.filmstrip__item--active [data-content-kind="untitled-card"]'))
    await expect.poll(card).toContain('linear-gradient')
    await expect.poll(thumb).toContain('linear-gradient')
    const [cardBefore, thumbBefore] = [await card(), await thumb()]

    await picker.getByTestId('fill-gradient-edit').click()
    await holdDrag(page, page.getByTestId('gradient-stop-1'), 120)
    await expect.poll(card).not.toBe(cardBefore)
    await expect.poll(thumb).not.toBe(thumbBefore)
    // Escape legger utkastet bort overalt: det ble aldri lagret.
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect.poll(card).toBe(cardBefore)
    await expect.poll(thumb).toBe(thumbBefore)
    // Og det ble aldri et angresteg: ett angre tar bort selve valget av Skumring.
    await undo(page)
    await expect.poll(card).not.toContain('linear-gradient')
    await expect.poll(thumb).not.toContain('linear-gradient')
  })

  test('aksenten redigeres i tittelpillens egne proporsjoner, i inndelingen og i temaeditoren', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'Pillen')
    await addPage(page, 'section')
    await page.getByTestId('section-title-input').fill('En ganske lang overskrift')
    await page.getByTestId('create-section').click()
    await expect(page.getByTestId('filmstrip-item')).toHaveCount(3)
    await selectPage(page, 2)
    const dialog = page.getByTestId('gradient-dialog')
    const editorAspect = () =>
      dialog
        .getByTestId('gradient-preview')
        .evaluate((element) => Number((element as HTMLElement).style.getPropertyValue('--gradient-aspect')))
    const aspectOf = async (target: Locator) => {
      const box = await target.boundingBox()
      return box!.width / box!.height
    }

    // Inndelingen: pillen på scenen.
    const picker = inspectorPicker(page, 'Aksentfarge')
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:hav"]').click()
    await picker.getByTestId('fill-gradient-edit').click()
    const pill = stage(page).locator('[data-section-line="title"]')
    expect(await editorAspect()).toBeCloseTo(await aspectOf(pill), 1)
    await dialog.getByTestId('gradient-dialog-done').click()

    // Temaeditoren: forsidens pille, i filmstripen – scenen viser inndelingen.
    await chooseFromToolbarMenu(page, 'presentation', 'open-theme')
    await page.getByTestId('theme-front-accent').click()
    const themePicker = page.locator('.popover').getByTestId('fill-picker')
    await themePicker.getByTestId('fill-mode-gradient').click()
    await themePicker.locator('[data-gradient-id="builtin:skog"]').click()
    await themePicker.getByTestId('fill-gradient-edit').click()
    const frontPill = page.getByTestId('filmstrip-item').first().locator('[data-section-line="title"]')
    const front = await aspectOf(frontPill)
    expect(front).not.toBeCloseTo(await aspectOf(pill), 1)
    expect(await editorAspect()).toBeCloseTo(front, 1)
  })

  test('kontekstmenyen holder mange egne gradienter innenfor menyen og skjermen, også på en smal skjerm', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'Mange')
    const [zone] = await zoneRects(page)
    await addContentToZone(page, zone.id, 'titled-card')
    await stage(page).getByTestId('slide-title').locator('.ProseMirror').click()
    const picker = inspectorPicker(page, 'Tittelfarge')
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:hav"]').click()
    await picker.getByTestId('fill-gradient-edit').click()
    const dialog = page.getByTestId('gradient-dialog')
    await dialog.getByTestId('gradient-save-new').click()
    await dialog.getByTestId('gradient-save-name').fill('Nr. 0')
    await dialog.getByTestId('gradient-save-submit').click()
    await expect(dialog.getByTestId('gradient-save-new')).toBeVisible()
    await dialog.getByTestId('gradient-dialog-done').click()
    // Tittelen tilbake til Standard, så det synes når en gradient velges fra menyen.
    await picker.getByTestId('fill-mode-standard').click()
    await expect.poll(backgroundImage(stage(page).locator('.card-header'))).toBe('none')
    await waitForSaved(page)

    // Førti egne gradienter, lagt rett i prøvens lager.
    const COUNT = 40
    await page.evaluate(async (count) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('slaids-gradienter')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const store = () => database.transaction('gradients', 'readwrite').objectStore('gradients')
      const first = await new Promise<Record<string, unknown>>((resolve) => {
        const request = store().getAll()
        request.onsuccess = () => resolve(request.result[0])
      })
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('gradients', 'readwrite')
        for (let index = 1; index < count; index++) {
          const createdAt = new Date(Date.parse(first.createdAt as string) + index).toISOString()
          transaction.objectStore('gradients').put({ ...first, id: `mange-${index}`, name: `Nr. ${index}`, createdAt })
        }
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
      })
      database.close()
    }, COUNT)

    await page.setViewportSize({ width: 390, height: 700 })
    await page.reload()
    const header = stage(page).locator('.card-header')
    await header.click({ button: 'right' })
    // Ytterst på «Tittelfarge»: undermenyen dekker resten av den når den er flyttet inn.
    const trigger = page.getByTestId('menu-card-color')
    const triggerBox = (await trigger.boundingBox())!
    await trigger.click({ position: { x: triggerBox.width - 12, y: triggerBox.height / 2 } })
    const menu = page.getByTestId('menu-card-color-content')
    const own = menu.locator('[data-gradient-id]:not([data-gradient-id^="builtin:"])')
    await expect(own).toHaveCount(COUNT)

    // Menyen er innenfor skjermen – også når det ikke er plass ved siden av
    // menyen den kom fra – og gradientene gjør den ikke bredere enn paletten.
    // Hver rute er innenfor menyen i bredden.
    await expect.poll(async () => (await menu.boundingBox())!.x).toBeGreaterThanOrEqual(0)
    const menuBox = (await menu.boundingBox())!
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(390)
    const paletteRow = (await menu.locator('.context-menu__swatch-row').first().boundingBox())!
    const gradientRow = (await menu.locator('.context-menu__swatch-row--gradients').boundingBox())!
    expect(gradientRow.width).toBeLessThanOrEqual(paletteRow.width + 4)
    expect(menuBox.y).toBeGreaterThanOrEqual(0)
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(700)
    const swatches = await menu
      .locator('[data-gradient-id]')
      .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON() as DOMRect))
    for (const box of swatches) {
      expect(box.x).toBeGreaterThanOrEqual(menuBox.x)
      expect(box.x + box.width).toBeLessThanOrEqual(menuBox.x + menuBox.width)
    }

    // Den siste nås ved å rulle, og kan velges – av en peker på vei fra den delen av
    // «Tittelfarge» som ikke er dekket, inn i undermenyen.
    const from = { x: triggerBox.x + triggerBox.width - 12, y: triggerBox.y + triggerBox.height / 2 }
    await page.mouse.move(menuBox.x + menuBox.width + 4, from.y, { steps: 4 })
    const target = (await menu.locator('[data-color]').first().boundingBox())!
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 })
    const last = own.last()
    await last.scrollIntoViewIfNeeded()
    await last.click()
    await expect.poll(backgroundImage(header)).toContain('linear-gradient')
  })

  test('kontekstmenyen viser egne gradienter også når den åpnes før biblioteket er hentet', { tag: '@pr' }, async ({ page }) => {
    await trialDeck(page, 'Meny')
    const [zone] = await zoneRects(page)
    await addContentToZone(page, zone.id, 'titled-card')
    await stage(page).getByTestId('slide-title').locator('.ProseMirror').click()
    const picker = inspectorPicker(page, 'Tittelfarge')
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:nordlys"]').click()
    await picker.getByTestId('fill-gradient-edit').click()
    const dialog = page.getByTestId('gradient-dialog')
    await dialog.getByTestId('gradient-save-new').click()
    await dialog.getByTestId('gradient-save-name').fill('Mitt nordlys')
    await dialog.getByTestId('gradient-save-submit').click()
    await expect(dialog.getByTestId('gradient-save-new')).toBeVisible()
    await dialog.getByTestId('gradient-dialog-done').click()
    await waitForSaved(page)

    // Etter en omlasting er biblioteket ikke hentet: menyen er det første som ber om det.
    await page.reload()
    const header = stage(page).locator('.card-header')
    await header.click({ button: 'right' })
    await page.getByTestId('menu-card-color').click()
    const own = page.getByTestId('menu-card-color-content').locator('[data-gradient-id]:not([data-gradient-id^="builtin:"])')
    await expect(own).toHaveCount(1)
    await expect(own).toHaveAttribute('aria-label', 'Mitt nordlys')
  })
})
