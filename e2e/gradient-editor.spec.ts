import { expect, test, type Locator, type Page } from './fixtures'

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

  test('legger til, fjerner, ordner og snur farger, og bytter type', async ({ page }) => {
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

  test('når alt med tastaturet', async ({ page }) => {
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
