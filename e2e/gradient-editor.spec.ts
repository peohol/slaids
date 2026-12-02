import { expect, test, type Locator, type Page } from './fixtures'
import { chooseFromToolbarMenu } from './helpers'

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

  test('prøven lagrer for seg, så en vanlig fane aldri ser prøvens presentasjoner', { tag: '@pr' }, async ({ page, context }) => {
    await newDeck(page)
    await page.getByTestId('theme-done').click()
    // En ny fane uten bryteren: appens vanlige bibliotek, uten prøvens presentasjon.
    const ordinary = await context.newPage()
    await ordinary.goto('/')
    await expect(ordinary.getByTestId('presentation-grid')).toBeVisible()
    await expect(ordinary.getByTestId('presentation-grid')).not.toContainText('Gradienter')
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
