/**
 * Forhåndsvisningen står fast i innstillingsdialogene (IMPLEMENTATION_PLAN.md
 * § 44.6): når innstillingene rulles til bunns, er bildet fortsatt helt på
 * skjermen og ikke dekket av noe, det følger endringene som gjøres der nede,
 * og knappene i bunnen kan nås – med mus, finger og tastatur. På en telefon er
 * bildet mindre, så det ikke tar plassen fra innstillingene.
 *
 * Det gjelder alle dialogene som viser resultatet av innstillingene sine:
 * temaeditoren, gradienteditoren (lineær og radiær), mesh-editoren (stille og
 * animert) og delingsdialogen.
 */

import { expect, test, type Locator, type Page } from './fixtures'
import { nestedDeck, openSplitDialog } from './helpers'

const SIZES = [
  { name: 'skrivebord', viewport: { width: 1440, height: 900 }, phone: false },
  { name: 'telefon', viewport: { width: 390, height: 844 }, phone: true },
  { name: 'telefon på siden', viewport: { width: 844, height: 390 }, phone: true },
] as const

/** Et nytt dekk, med temaeditoren åpen slik den er etter at dekket er laget. */
async function newDeck(page: Page): Promise<Locator> {
  await page.goto('/')
  await page.getByTestId('new-presentation').click()
  await page.getByTestId('presentation-title-input').fill('Faste forhåndsvisninger')
  await page.getByTestId('create-presentation').click()
  const dialog = page.getByTestId('theme-modal')
  await expect(dialog).toBeVisible()
  return dialog
}

/**
 * Et valg i fargevelgeren for forsidens bakgrunn. Trykket sendes rett til
 * knappen: på en telefon på siden rekker velgeren forbi skjermkanten, og det
 * er ikke det som prøves her.
 */
async function pickerChoice(page: Page, testId: string): Promise<void> {
  const picker = page.locator('.popover').getByTestId('fill-picker')
  if (!(await picker.isVisible())) await page.getByTestId('theme-front-background').click()
  await picker.getByTestId(testId).dispatchEvent('click')
}

/** Rull innstillingene til bunns, og si hvor langt det var å rulle. */
async function scrollSettingsToEnd(dialog: Locator): Promise<number> {
  const body = dialog.locator('.dialog__body')
  const room = await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight
    return element.scrollHeight - element.clientHeight
  })
  await expect
    .poll(() => body.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1))
    .toBe(true)
  return room
}

/**
 * Om bildet står helt på skjermen og i dialogens faste felt, uten å være dekket
 * av noe, og hvor stort det er.
 */
async function placement(preview: Locator) {
  return preview.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const area = element.closest('.dialog__preview')?.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return {
      onScreen:
        box.width > 0 &&
        box.height > 0 &&
        box.left >= -0.5 &&
        box.top >= -0.5 &&
        box.right <= window.innerWidth + 0.5 &&
        box.bottom <= window.innerHeight + 0.5,
      inFixedArea:
        area !== undefined &&
        element.closest('.dialog__body') === null &&
        box.left >= area.left - 0.5 &&
        box.top >= area.top - 0.5 &&
        box.right <= area.right + 0.5 &&
        box.bottom <= area.bottom + 0.5,
      uncovered: hit !== null && (element === hit || element.contains(hit)),
      width: box.width,
      height: box.height,
    }
  })
}

async function expectPinned(preview: Locator, label: string): Promise<{ width: number; height: number }> {
  const at = await placement(preview)
  expect({ onScreen: at.onScreen, inFixedArea: at.inFixedArea, uncovered: at.uncovered }, label).toEqual({
    onScreen: true,
    inFixedArea: true,
    uncovered: true,
  })
  return at
}

/**
 * Knappen i bunnen er helt på skjermen, og tastaturet når den: fra den går
 * Shift+Tab tilbake til den siste innstillingen, som da står synlig i det som
 * rulles, mens bildet blir stående.
 */
async function expectFooterReachable(page: Page, done: Locator, preview: Locator): Promise<void> {
  await expect(done).toBeInViewport({ ratio: 1 })
  await done.focus()
  await expect(done).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  const back = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null
    const body = active?.closest('.dialog__body')
    if (!active || !body) return null
    const box = active.getBoundingClientRect()
    const area = body.getBoundingClientRect()
    return box.top >= area.top - 1 && box.bottom <= area.bottom + 1
  })
  expect(back, 'Shift+Tab fra knappen i bunnen går til en synlig innstilling').toBe(true)
  await expectPinned(preview, 'bildet etter Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(done).toBeFocused()
}

for (const size of SIZES) {
  test.describe(`faste forhåndsvisninger, ${size.name}`, () => {
    test.use({ viewport: size.viewport, isMobile: size.phone, hasTouch: size.phone })
    const tag = size.name === 'telefon på siden' ? {} : { tag: '@pr' }

    test('temaeditoren: bildet står fast og følger endringene', tag, async ({ page }) => {
      const dialog = await newDeck(page)
      const preview = dialog.getByTestId('theme-preview')
      await expectPinned(preview, 'før rulling')
      expect(await scrollSettingsToEnd(dialog), 'innstillingene har noe å rulle').toBeGreaterThan(0)
      const pinned = await expectPinned(preview, 'etter rulling')

      // En liten andel av høyden, i slidens proporsjoner.
      expect(pinned.height).toBeLessThanOrEqual(size.viewport.height / 3 + 1)
      // Sliden i bildet har slidens proporsjoner, og hele komposisjonen står i feltet.
      const drawn = (await preview.locator('.theme-preview__drawing .slide').first().boundingBox())!
      expect(drawn.width / drawn.height).toBeCloseTo(16 / 9, 1)
      const [whole, field] = await Promise.all([
        preview.locator('.theme-preview__drawing').boundingBox(),
        page.locator('.dialog__preview').boundingBox(),
      ])
      expect(whole!.y + whole!.height, 'hele komposisjonen står i feltet').toBeLessThanOrEqual(field!.y + field!.height + 0.5)
      expect(whole!.x + whole!.width).toBeLessThanOrEqual(field!.x + field!.width + 0.5)

      // En innstilling langt nede endrer bildet, og bildet står der det sto.
      const before = await preview.innerHTML()
      await dialog.getByTestId('theme-shadows').click()
      await expect.poll(() => preview.innerHTML()).not.toBe(before)
      await expectPinned(preview, 'etter en endring')

      const done = dialog.getByTestId('theme-done')
      await expectFooterReachable(page, done, preview)
      await done.click()
      await expect(dialog).toBeHidden()
    })

    test('gradienteditoren og mesh-editoren: bildet står fast og følger endringene', tag, async ({ page }) => {
      await newDeck(page)
      const dialog = page.getByTestId('gradient-dialog')
      const done = dialog.getByTestId('gradient-dialog-done')

      // Lineær, så radiær.
      await pickerChoice(page, 'fill-mode-gradient')
      await pickerChoice(page, 'fill-gradient-new')
      await expect(dialog.getByTestId('gradient-editor')).toBeVisible()
      const preview = dialog.getByTestId('gradient-preview')
      await expectPinned(preview, 'lineær før rulling')
      await scrollSettingsToEnd(dialog)
      const linear = await expectPinned(preview, 'lineær etter rulling')
      expect(linear.height).toBeLessThanOrEqual(size.viewport.height / 3 + 1)
      const angle = dialog.getByTestId('gradient-angle')
      const before = await preview.getAttribute('style')
      await angle.fill('45')
      await angle.press('Enter')
      await expect.poll(() => preview.getAttribute('style')).not.toBe(before)
      await expectPinned(preview, 'lineær etter en endring')
      await dialog.getByRole('button', { name: 'Radiær' }).click()
      await expect(dialog.getByTestId('gradient-center')).toBeVisible()
      // Sentrumshåndtaket har håndtakets mål også i det faste feltet, utenfor editoren.
      const handle = await dialog.getByTestId('gradient-center').evaluate((element) => {
        const style = getComputedStyle(element)
        return { width: parseFloat(style.width), variable: style.getPropertyValue('--gradient-handle').trim() }
      })
      expect(handle.variable).not.toBe('')
      expect(handle.width).toBe(parseFloat(handle.variable))
      await scrollSettingsToEnd(dialog)
      await expectPinned(preview, 'radiær etter rulling')
      await expectFooterReachable(page, done, preview)
      await done.click()
      await expect(dialog).toBeHidden()

      // Mesh: arbeidsflaten står fast, også når gradienten er animert.
      await pickerChoice(page, 'fill-mesh-new')
      await expect(dialog.getByTestId('mesh-editor')).toBeVisible()
      const surface = dialog.getByTestId('mesh-surface')
      // Det som står fast: arbeidsflaten, eller fyllet slik det blir når flaten ikke får plass der (§ 44.6).
      const fixed = dialog.locator('.dialog__preview')
      const meshShown = fixed.locator('[data-testid="mesh-surface"], [data-testid="mesh-result"] .mesh-result__object').first()
      await expectPinned(meshShown, 'mesh før rulling')
      expect(await scrollSettingsToEnd(dialog), 'mesh-innstillingene har noe å rulle').toBeGreaterThan(0)
      await expectPinned(meshShown, 'mesh etter rulling')
      // Flaten og visningsknappene under den får plass i feltet uten å rulles.
      const area = await fixed.evaluate((element) => ({
        content: element.scrollHeight,
        shown: element.clientHeight,
      }))
      expect(area.content, 'ingenting å rulle i det faste feltet').toBeLessThanOrEqual(area.shown + 1)
      const nodes = surface.locator('[data-mesh-node]')
      const count = await nodes.count()
      await dialog.getByTestId('mesh-rows-more').click()
      await expect(nodes).toHaveCount(count + 3)
      await expectPinned(meshShown, 'mesh etter en endring')
      await dialog.getByTestId('mesh-animate').click()
      await expect(dialog.getByTestId('mesh-animated-note')).toBeVisible()
      await scrollSettingsToEnd(dialog)
      await expectPinned(meshShown, 'animert mesh etter rulling')
      // Høye og ytterliggående proporsjoner: feltet ruller aldri selv, noe står fast i det,
      // og punktene kan fortsatt dras – i det faste feltet eller i det som rulles.
      for (const ratio of ['0,33', '0,01', '100']) {
        await dialog.getByTestId('gradient-aspect').selectOption('custom')
        await dialog.getByTestId('gradient-aspect-ratio').fill(ratio)
        await dialog.getByTestId('gradient-aspect-ratio').press('Enter')
        await expect(dialog.getByTestId('mesh-stretch-note')).toBeVisible()
        await scrollSettingsToEnd(dialog)
        const area = await fixed.evaluate((element) => ({ content: element.scrollHeight, shown: element.clientHeight }))
        expect(area.content, `ingenting å rulle i det faste feltet ved ${ratio}`).toBeLessThanOrEqual(area.shown + 1)
        await expectPinned(meshShown, `fast bilde ved ${ratio}`)
        const box = (await surface.boundingBox())!
        expect(Math.min(box.width, box.height), `arbeidsflaten ved ${ratio}`).toBeGreaterThanOrEqual(60)
        const point = surface.locator('[data-mesh-node="4"]')
        await point.scrollIntoViewIfNeeded()
        const before = await point.getAttribute('data-x')
        const start = (await point.boundingBox())!
        await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
        await page.mouse.down()
        await page.mouse.move(start.x + start.width / 2 + 12, start.y + start.height / 2, { steps: 4 })
        await page.mouse.up()
        await expect(point).not.toHaveAttribute('data-x', before!)
      }
      await expectFooterReachable(page, done, meshShown)
      await done.click()
      await expect(dialog).toBeHidden()
    })

    test('delingsdialogen: bildet står fast og følger forholdstallene', tag, async ({ page }) => {
      // Dekket lages i et vanlig vindu, som i delingsdialogens egne tester; så krymper vinduet.
      await page.setViewportSize({ width: 1440, height: 900 })
      await nestedDeck(page, 'Fast deling')
      await page.setViewportSize(size.viewport)
      await openSplitDialog(page)
      const dialog = page.getByTestId('split-modal')
      const preview = dialog.getByTestId('split-preview')
      // Ti subsoner: en lang liste med forholdstall.
      const count = dialog.getByTestId('split-count')
      await count.fill('10')
      await count.press('Tab')
      await expect(dialog.getByTestId('split-weight-9')).toBeVisible()
      await expectPinned(preview, 'før rulling')
      expect(await scrollSettingsToEnd(dialog), 'forholdstallene har noe å rulle').toBeGreaterThan(0)
      await expectPinned(preview, 'etter rulling')
      const before = await preview.innerHTML()
      await dialog.getByTestId('split-weight-9').fill('5')
      await expect.poll(() => preview.innerHTML()).not.toBe(before)
      await expectPinned(preview, 'etter en endring')
      // «Bruk» står sist; «Avbryt» før den lukker uten å endre noe.
      await expect(dialog.getByTestId('split-apply')).toBeInViewport({ ratio: 1 })
      const cancel = dialog.getByRole('button', { name: 'Avbryt' })
      await expectFooterReachable(page, cancel, preview)
      await cancel.click()
      await expect(dialog).toBeHidden()
    })
  })
}
