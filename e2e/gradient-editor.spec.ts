import { expect, test, type Locator, type Page } from './fixtures'
import { createPresentation } from './helpers'

/**
 * Gradienteditoren (§ 14.1, etappe 2), prøvd på prøvesiden `?gradienteditor`
 * til den er bygget inn i fargevelgeren.
 *
 * Det som prøves, er det enhetstestene ikke kan: at håndtakene kan tas tak i
 * og dras med en ekte peker – mus og finger – at ett drag blir ett angresteg,
 * og at tastaturet når alt.
 */

const SCREENSHOTS = process.env.GRADIENT_SCREENSHOTS

async function openTrial(page: Page): Promise<Locator> {
  await page.goto('/?gradienteditor')
  const dialog = page.getByTestId('gradient-trial')
  await expect(dialog).toBeVisible()
  return dialog
}

const steps = (page: Page) => page.getByTestId('gradient-trial-steps')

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

test.describe('gradienteditoren', () => {
  test('flytter farger, kanter og midtpunkter med musa, og hvert drag er ett angresteg', { tag: '@pr' }, async ({ page }) => {
    await openTrial(page)
    await expect(steps(page)).toHaveText('0 angresteg')

    const middle = page.getByTestId('gradient-stop-1')
    const before = await valueOf(middle)
    await mouseDrag(page, middle, 60)
    const after = await valueOf(middle)
    expect(after).toBeGreaterThan(before + 5)
    await expect(steps(page)).toHaveText('1 angresteg')

    // Midtpunktet i den første overgangen.
    const midpoint = page.getByTestId('gradient-midpoint-0')
    const midpointBefore = await valueOf(midpoint)
    await mouseDrag(page, midpoint, -25)
    expect(await valueOf(midpoint)).toBeLessThan(midpointBefore)
    await expect(steps(page)).toHaveText('2 angresteg')

    // En kant av en overgang.
    const edge = page.getByTestId('gradient-edge-1-to')
    const edgeBefore = await valueOf(edge)
    await mouseDrag(page, edge, 30)
    expect(await valueOf(edge)).toBeGreaterThan(edgeBefore)
    await expect(steps(page)).toHaveText('3 angresteg')

    // Et trykk som ikke flytter noe, er ingen endring.
    await mouseDrag(page, middle, 0)
    await expect(steps(page)).toHaveText('3 angresteg')

    // Escape midt i et drag legger alt tilbake.
    const held = await centreOf(middle)
    const heldAt = await valueOf(middle)
    await page.mouse.move(held.x, held.y)
    await page.mouse.down()
    await page.mouse.move(held.x - 80, held.y, { steps: 4 })
    expect(await valueOf(middle)).not.toBe(heldAt)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    expect(await valueOf(middle)).toBe(heldAt)
    await expect(page.getByTestId('gradient-trial')).toBeVisible()
    await expect(steps(page)).toHaveText('3 angresteg')

    // Angre tar hele draget tilbake på én gang.
    await page.getByTestId('gradient-trial-undo').click()
    await page.getByTestId('gradient-trial-undo').click()
    await page.getByTestId('gradient-trial-undo').click()
    expect(await valueOf(middle)).toBe(before)
  })

  test('legger til, fjerner, ordner og snur farger, og bytter type', { tag: '@pr' }, async ({ page }) => {
    await openTrial(page)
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
    await page.getByTestId('gradient-distribute').click()
    // En gradient som alt er jevnt fordelt, endres ikke – og får ikke et angresteg til.
    const distributed = await steps(page).textContent()
    await page.getByTestId('gradient-distribute').click()
    await expect(steps(page)).toHaveText(distributed!)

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

    // Egne proporsjoner, også på et kvadratisk objekt, der de begynner på 1.
    await page.getByTestId('gradient-trial-object').selectOption('card')
    await page.getByTestId('gradient-aspect').selectOption('custom')
    await expect(page.getByTestId('gradient-aspect')).toHaveValue('custom')
    await expect(page.getByTestId('gradient-aspect-ratio')).toHaveValue('1')
  })

  test('når alt med tastaturet', { tag: '@pr' }, async ({ page }) => {
    await openTrial(page)
    const middle = page.getByTestId('gradient-stop-1')
    await middle.focus()
    const before = await valueOf(middle)
    await page.keyboard.press('ArrowRight')
    expect(await valueOf(middle)).toBe(before + 1)
    await page.keyboard.press('Shift+ArrowLeft')
    expect(await valueOf(middle)).toBe(before - 9)
    await expect(steps(page)).toHaveText('2 angresteg')

    const angle = page.getByTestId('gradient-angle')
    // Escape i et tallfelt forkaster det som er skrevet, ikke dialogen.
    await angle.fill('12')
    await angle.press('Escape')
    await expect(angle).toHaveValue('135')
    await expect(page.getByTestId('gradient-trial')).toBeVisible()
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

  test('er skilt fra presentasjonen som var åpen, også for angre', { tag: '@pr' }, async ({ page }) => {
    await createPresentation(page, 'Ekte dekk')
    await openTrial(page)
    // Ingen presentasjon er åpen bak prøven.
    await expect(page.getByTestId('stage-slide')).toHaveCount(0)
    await mouseDrag(page, page.getByTestId('gradient-stop-1'), 40)
    await expect(steps(page)).toHaveText('1 angresteg')
    await page.getByTestId('gradient-stop-1').focus()
    await page.keyboard.press('Control+z')
    await expect(steps(page)).toHaveText('0 angresteg')
    // Lukket: presentasjonen er tilbake, og prøven er borte fra adressen.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('stage-slide')).toBeVisible()
    expect(new URL(page.url()).searchParams.has('gradienteditor')).toBe(false)
  })

  test('et tall som er skrevet, lagres på sin farge før en annen velges', { tag: '@pr' }, async ({ page }) => {
    await openTrial(page)
    await page.getByTestId('gradient-stop-0').focus()
    // Skrevet, ikke lagret – så trykkes en annen farge.
    await page.getByTestId('gradient-stop-end').fill('20')
    await mouseDrag(page, page.getByTestId('gradient-stop-1'), 0)
    await expect(page.getByTestId('gradient-stop-panel').locator('legend')).toHaveText('Farge 2 av 3')
    await expect(page.getByTestId('gradient-stop-start')).toHaveValue('55')
    await expect(page.getByTestId('gradient-stop-end')).toHaveValue('55')
    await expect(steps(page)).toHaveText('1 angresteg')
    await expect(page.getByTestId('gradient-stop-0')).toHaveAttribute('aria-valuenow', '20')

    // Et drag rett etter et skrevet tall regner fra tallet, ikke fra det gamle.
    await page.getByTestId('gradient-stop-start').fill('50')
    await mouseDrag(page, page.getByTestId('gradient-stop-0'), 30)
    await expect(steps(page)).toHaveText('3 angresteg')
    await page.getByTestId('gradient-stop-1').focus()
    await expect(page.getByTestId('gradient-stop-start')).toHaveValue('50')

    // «Fra» forbi «Til» flytter ikke «Til».
    await page.getByTestId('gradient-stop-start').fill('70')
    await page.getByTestId('gradient-stop-start').press('Enter')
    await expect(page.getByTestId('gradient-stop-start')).toHaveValue('55')
    await expect(page.getByTestId('gradient-stop-end')).toHaveValue('55')
  })

  test('et drag av en kant eller et midtpunkt regner fra tallet som nettopp ble skrevet', { tag: '@pr' }, async ({ page }) => {
    await openTrial(page)
    await page.getByTestId('gradient-transition-0').click()
    const edge = page.getByTestId('gradient-edge-0-from')
    const pixelsPerPercent = (await page.getByTestId('gradient-stripe-bar').boundingBox())!.width / 100

    // «Fra» 25, ikke lagret – og så dras den samme kanten 5 prosentpoeng.
    await page.getByTestId('gradient-transition-from').fill('25')
    await mouseDrag(page, edge, 5 * pixelsPerPercent)
    expect(await valueOf(edge)).toBeCloseTo(30, 0)
    await expect(steps(page)).toHaveText('2 angresteg')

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
    await expect(steps(page)).toHaveText('6 angresteg')
  })

  test('angre midt i et drag avbryter draget', { tag: '@pr' }, async ({ page }) => {
    await openTrial(page)
    const middle = page.getByTestId('gradient-stop-1')
    const start = await valueOf(middle)
    await mouseDrag(page, middle, 40)
    await expect(steps(page)).toHaveText('1 angresteg')
    const held = await centreOf(middle)
    await page.mouse.move(held.x, held.y)
    await page.mouse.down()
    await page.mouse.move(held.x + 50, held.y, { steps: 4 })
    await page.keyboard.press('Control+z')
    await page.mouse.move(held.x + 60, held.y, { steps: 2 })
    await page.mouse.up()
    // Angret, og draget som var i gang, la ikke den gamle gradienten tilbake.
    await expect(steps(page)).toHaveText('0 angresteg')
    expect(await valueOf(middle)).toBe(start)
    await expect(page.getByTestId('gradient-trial-redo')).toBeEnabled()
  })

  test.describe('på en telefon', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

    test('flytter en farge og sentrum med fingeren', { tag: '@pr' }, async ({ page }) => {
      await openTrial(page)
      const middle = page.getByTestId('gradient-stop-1')
      const before = await valueOf(middle)
      await touchDrag(page, middle, 50)
      expect(await valueOf(middle)).toBeGreaterThan(before + 5)
      await expect(steps(page)).toHaveText('1 angresteg')

      await page.getByTestId('gradient-type-radial').tap()
      await touchDrag(page, page.getByTestId('gradient-center'), 40, 20)
      expect(await valueOf(page.getByTestId('gradient-center'))).toBeGreaterThan(50)
      await expect(steps(page)).toHaveText('3 angresteg')
      // Ingenting stikker ut på siden av skjermen.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow).toBeLessThanOrEqual(0)
      if (SCREENSHOTS) await page.screenshot({ path: `${SCREENSHOTS}/telefon.png`, fullPage: true })
    })

    test('velger og flytter farger og overganger som ligger oppå hverandre', { tag: '@pr' }, async ({ page }) => {
      await openTrial(page)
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
      await page.getByTestId('gradient-trial-undo').tap()
      expect(await edges()).toEqual([90, 90])
      await page.getByTestId('gradient-stop-1').focus()
      const stopsBefore = [await valueOf(page.getByTestId('gradient-stop-1')), await valueOf(page.getByTestId('gradient-stop-2'))]
      await touchDrag(page, page.getByTestId('gradient-stop-1'), -40)
      expect(await valueOf(page.getByTestId('gradient-stop-1'))).toBeLessThan(stopsBefore[0])
      expect(await valueOf(page.getByTestId('gradient-stop-2'))).toBe(stopsBefore[1])
    })

    test('et tall som er skrevet, lagres på sin farge når fingeren velger en annen', { tag: '@pr' }, async ({ page }) => {
      await openTrial(page)
      await page.getByTestId('gradient-stop-0').tap()
      await page.getByTestId('gradient-stop-end').fill('25')
      await touchDrag(page, page.getByTestId('gradient-stop-2'), 0)
      await expect(page.getByTestId('gradient-stop-panel').locator('legend')).toHaveText('Farge 3 av 3')
      await expect(page.getByTestId('gradient-stop-start')).toHaveValue('90')
      await expect(page.getByTestId('gradient-stop-0')).toHaveAttribute('aria-valuenow', '25')
      await expect(steps(page)).toHaveText('1 angresteg')
    })
  })

  test('skjermbilde på en vanlig skjerm', async ({ page }) => {
    test.skip(!SCREENSHOTS, 'Bare når skjermbilder er bedt om')
    await openTrial(page)
    await page.getByTestId('gradient-transition-0').click()
    await page.getByTestId('gradient-trial').screenshot({ path: `${SCREENSHOTS}/skjerm-lineaer.png` })
    await page.getByTestId('gradient-type-radial').click()
    await page.getByTestId('gradient-trial-object').selectOption('pill')
    await page.getByTestId('gradient-trial').screenshot({ path: `${SCREENSHOTS}/skjerm-radiaer-pille.png` })
  })
})
