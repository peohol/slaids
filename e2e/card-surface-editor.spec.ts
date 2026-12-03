/**
 * Gjennomsiktige og uskarpe kort (§ 14.3), etappe 2: innstillingene i
 * temaeditoren og egenskapspanelet, prøvd i en ekte nettleser.
 *
 * Det enhetstestene ikke kan: at et drag i glidebryteren vises straks på
 * sliden og blir ett angresteg når det slippes, at Escape midt i draget
 * legger det tilbake uten å lukke dialogen, at tallfeltet lagrer uten noe
 * drag, og at «Standard» gir kortet temaets verdi tilbake – også på en
 * telefon.
 */

import { devices } from '@playwright/test'
import { expect, test, type Locator, type Page } from './fixtures'
import { chooseFromToolbarMenu, createPresentation, stage, watchForErrors } from './helpers'
import { openPanel } from './compactHelpers'

const undo = (page: Page) => page.keyboard.press('Control+z')

/** Et nytt dekk med ett kort uten tittel på innholdssliden. */
async function deckWithCard(page: Page): Promise<void> {
  await createPresentation(page, 'Gjennomsiktige kort')
  await stage(page).getByTestId('empty-zone-untitled-card').first().click()
  await expect(card(page)).toHaveCount(1)
}

const card = (page: Page) => stage(page).locator('.zone-content--card')

/** Den første kortflatens dekkevne slik den tegnes: 1 når den ikke har noen gjennomsiktige lag. */
async function drawnOpacity(target: Locator): Promise<number> {
  return target.evaluate((element) => {
    const fill = element.querySelector('.surface-layer--fill')
    return fill ? Number(getComputedStyle(fill).opacity) : 1
  })
}

async function expectOpacity(target: Locator, value: number): Promise<void> {
  await expect.poll(() => drawnOpacity(target)).toBeCloseTo(value, 2)
}

/** Pekeren ned på glidebryteren ved brøken `from` av sporet, flyttet til `to`. */
async function pressAndMove(page: Page, slider: Locator, from: number, to: number): Promise<void> {
  await slider.scrollIntoViewIfNeeded()
  const box = await slider.boundingBox()
  if (!box) throw new Error('Glidebryteren er ikke synlig')
  const at = (share: number) => box.x + box.width * share
  const y = box.y + box.height / 2
  await page.mouse.move(at(from), y)
  await page.mouse.down()
  await page.mouse.move(at(to), y, { steps: 6 })
}

async function openTheme(page: Page): Promise<Locator> {
  await chooseFromToolbarMenu(page, 'presentation', 'open-theme')
  const modal = page.getByTestId('theme-modal')
  await expect(modal.getByTestId('theme-card-effects')).toBeVisible()
  return modal
}

async function closeTheme(page: Page): Promise<void> {
  await page.getByTestId('theme-modal').getByRole('button', { name: 'Ferdig' }).click()
  await expect(page.getByTestId('theme-modal')).toBeHidden()
}

test.describe('kortenes gjennomsiktighet i editoren', () => {
  test('temaets glidebryter: utkast under draget, ett angresteg, Escape legger tilbake', { tag: '@pr' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await deckWithCard(page)
    await expectOpacity(card(page), 1)

    const modal = await openTheme(page)
    const slider = modal.getByTestId('theme-card-effect-opacity-slider')
    const number = modal.getByTestId('theme-card-effect-opacity-number')
    await expect(slider).toHaveValue('100')

    // Under draget vises utkastet både i forhåndsvisningen og på sliden bak.
    await pressAndMove(page, slider, 0.98, 0.5)
    const preview = modal.getByTestId('theme-preview')
    await expect.poll(() => drawnOpacity(card(page))).toBeLessThan(0.7)
    await expect.poll(() => drawnOpacity(preview)).toBeLessThan(0.7)
    await page.mouse.up()
    const dragged = Number(await slider.inputValue())
    expect(dragged).toBeGreaterThan(30)
    expect(dragged).toBeLessThan(70)
    await expect(number).toHaveValue(String(dragged))

    // Escape midt i et drag legger det tilbake og lukker ikke dialogen.
    await pressAndMove(page, slider, dragged / 100, 0.1)
    await expect.poll(() => drawnOpacity(card(page))).toBeLessThan(0.25)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(modal).toBeVisible()
    await expect(slider).toHaveValue(String(dragged))
    await expectOpacity(card(page), dragged / 100)

    // Tallfeltet lagrer uten noe drag.
    await number.fill('30')
    await number.press('Enter')
    await expect(slider).toHaveValue('30')
    await expectOpacity(card(page), 0.3)

    // Uskarpheten har sin egen rad, i piksler.
    await expect(modal.getByTestId('theme-card-effect-blur-number')).toHaveValue('0')
    await expect(modal.getByTestId('theme-cardTitle-effect-opacity-slider')).toHaveValue('100')

    // To angresteg – tallfeltet og draget – og kortet er heldekkende igjen.
    await closeTheme(page)
    await undo(page)
    await expectOpacity(card(page), dragged / 100)
    await undo(page)
    await expectOpacity(card(page), 1)
    expect(watcher.errors).toEqual([])
  })

  test('kortets eget valg i egenskapspanelet, og «Standard» gir temaets verdi tilbake', { tag: '@pr' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await deckWithCard(page)
    await card(page).click()
    const group = page.getByTestId('inspector-surface-effects')
    await expect(group).toBeVisible()
    // Et kort uten tittel har bare kortbakgrunnen.
    await expect(group.getByTestId('inspector-cardTitle-effect')).toHaveCount(0)
    const standard = group.getByTestId('inspector-card-effect-opacity-standard')
    await expect(standard).toHaveAttribute('aria-pressed', 'true')

    await group.getByTestId('inspector-card-effect-opacity-number').fill('40')
    await group.getByTestId('inspector-card-effect-opacity-number').press('Enter')
    await expectOpacity(card(page), 0.4)
    await expect(standard).toHaveAttribute('aria-pressed', 'false')

    // Piltastene: ett angresteg per trykk.
    const slider = group.getByTestId('inspector-card-effect-opacity-slider')
    await slider.focus()
    await page.keyboard.press('ArrowLeft')
    await expect(slider).toHaveValue('39')
    await expectOpacity(card(page), 0.39)

    // Temaet endrer ikke et kort med eget valg.
    const modal = await openTheme(page)
    await modal.getByTestId('theme-card-effect-opacity-number').fill('70')
    await modal.getByTestId('theme-card-effect-opacity-number').press('Enter')
    await closeTheme(page)
    await expectOpacity(card(page), 0.39)

    // «Standard» gir arven tilbake – nå temaets 70 %.
    await standard.click()
    await expect(standard).toHaveAttribute('aria-pressed', 'true')
    await expectOpacity(card(page), 0.7)
    await expect(slider).toHaveValue('70')

    await undo(page)
    await expectOpacity(card(page), 0.39)
    await undo(page)
    await expectOpacity(card(page), 0.39)
    await undo(page)
    await expectOpacity(card(page), 0.4)
    expect(watcher.errors).toEqual([])
  })
})

test.describe('kortenes gjennomsiktighet på en telefon', () => {
  // Uten nettlesertypen, som bare kan velges for hele prosjektet.
  const { defaultBrowserType: _browser, ...phone } = devices['Pixel 7']
  test.use(phone)

  test('tallfeltene stiller kortet uten å dra', async ({ page }) => {
    const watcher = watchForErrors(page)
    await createPresentation(page, 'Gjennomsiktige kort')
    await openPanel(page, 'zone')
    await page.getByTestId('inspector-add-untitled-card').click()
    await expect(card(page)).toHaveCount(1)

    await openPanel(page, 'zone')
    const number = page.getByTestId('inspector-card-effect-opacity-number')
    await number.scrollIntoViewIfNeeded()
    await number.fill('25')
    await number.press('Enter')
    await expectOpacity(card(page), 0.25)
    await page.getByTestId('inspector-card-effect-blur-number').fill('8')
    await page.getByTestId('inspector-card-effect-blur-number').press('Enter')
    await expect(page.getByTestId('inspector-card-effect-blur-slider')).toHaveValue('8')
    await page.getByTestId('inspector-card-effect-opacity-standard').tap()
    await expectOpacity(card(page), 1)
    expect(watcher.errors).toEqual([])
  })
})
