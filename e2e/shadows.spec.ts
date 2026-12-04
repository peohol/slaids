/**
 * Justerbare skygger (§ 15.6 C): temaets skygge stilles i Effekter-fanen –
 * uskarphet, spredning, forskyvning begge veier, opasitet og farge – og vises
 * straks på gjeldende slide. Et nytt dekk har nøyaktig skyggen alle dekk hadde
 * før den kunne justeres. Av/på beholder verdiene, hver endring er ett
 * angresteg, og skyggen flytter ingenting.
 */

import { expect, test, type Locator, type Page } from './fixtures'
import { chooseFromToolbarMenu, createPresentation, stage, waitForSaved, watchForErrors } from './helpers'

const undo = (page: Page) => page.keyboard.press('Control+z')

/** Skyggen alle dekk hadde før den kunne justeres, slik nettleseren skriver den. */
const LEGACY_SHADOW = 'rgba(0, 0, 0, 0.28) 0px 5px 16px 0px, rgba(0, 0, 0, 0.2) 0px 1px 3px 0px'

const card = (page: Page) => stage(page).locator('.zone-content--card')

async function deckWithCard(page: Page): Promise<void> {
  await createPresentation(page, 'Skygger')
  await stage(page).getByTestId('empty-zone-untitled-card').first().click()
  await expect(card(page)).toHaveCount(1)
}

async function drawnShadow(target: Locator): Promise<string> {
  return target.evaluate((element) => getComputedStyle(element).boxShadow)
}

/** Temaarbeidsflaten åpnet på Effekter-fanen, med skyggegruppen synlig. */
async function openShadows(page: Page): Promise<Locator> {
  if (!(await page.getByTestId('theme-workspace').isVisible())) {
    await chooseFromToolbarMenu(page, 'presentation', 'open-theme')
  }
  const workspace = page.getByTestId('theme-workspace')
  await workspace.getByTestId('theme-tab-button-effects').click()
  const group = workspace.getByTestId('theme-group-shadows')
  await expect(group).toBeVisible()
  return group
}

async function setNumber(group: Locator, property: string, value: string): Promise<void> {
  const field = group.getByTestId(`theme-shadow-${property}-number`)
  await field.fill(value)
  await field.press('Enter')
}

/**
 * Kortets plass på sliden i logiske slide-px, avrundet: skyggen er maling og
 * skal aldri flytte det. Målt mot sliden, fordi sliden skaleres ned når
 * temaarbeidsflaten åpnes.
 */
async function cardBox(target: Locator) {
  return target.evaluate((element) => {
    const slide = (element.closest('.slide') as HTMLElement).getBoundingClientRect()
    const box = element.getBoundingClientRect()
    const unit = (value: number) => Math.round((value * 1600) / slide.width)
    return {
      left: unit(box.left - slide.left),
      top: unit(box.top - slide.top),
      width: unit(box.width),
      height: unit(box.height),
    }
  })
}

test.describe('justerbare skygger', () => {
  test('standardskyggen er den gamle, og hver endring vises straks og er ett angresteg', { tag: '@pr' }, async ({ page }) => {
    const { errors } = watchForErrors(page)
    await deckWithCard(page)
    expect(await drawnShadow(card(page))).toBe(LEGACY_SHADOW)

    const group = await openShadows(page)
    const before = await cardBox(card(page))
    await setNumber(group, 'blur', '0')
    await setNumber(group, 'offsetX', '-12')
    await setNumber(group, 'offsetY', '20')
    await setNumber(group, 'spread', '4')
    await setNumber(group, 'opacity', '50')
    // En skarp skygge har ikke noe kontaktlag, og forskyvningen går begge veier.
    await expect.poll(() => drawnShadow(card(page))).toBe('rgba(0, 0, 0, 0.5) -12px 20px 0px 4px')
    expect(await cardBox(card(page))).toEqual(before)

    // Fargen velges fra paletten; opasiteten står.
    await group.getByTestId('theme-shadow-color').click()
    const swatch = page.locator('.popover').getByTestId('palette').locator('[data-color]').nth(3)
    const color = await swatch.getAttribute('data-color')
    await swatch.click()
    await page.keyboard.press('Escape')
    const rgb = await page.evaluate((hex) => {
      const value = parseInt(hex.slice(1), 16)
      return `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`
    }, color!)
    await expect.poll(() => drawnShadow(card(page))).toBe(`rgba(${rgb}, 0.5) -12px 20px 0px 4px`)

    // Ett angresteg per endring: fargen, så opasiteten.
    await card(page).click()
    await undo(page)
    await expect.poll(() => drawnShadow(card(page))).toBe('rgba(0, 0, 0, 0.5) -12px 20px 0px 4px')
    await undo(page)
    await expect.poll(() => drawnShadow(card(page))).toBe('rgba(0, 0, 0, 0.28) -12px 20px 0px 4px')
    expect(errors).toEqual([])
  })

  test('glidebryteren viser utkastet under draget og blir ett angresteg; Escape legger tilbake', async ({ page }) => {
    await deckWithCard(page)
    const group = await openShadows(page)
    const slider = group.getByTestId('theme-shadow-blur-slider')
    const box = await slider.boundingBox()
    if (!box) throw new Error('Glidebryteren er ikke synlig')
    const y = box.y + box.height / 2

    // Avbrutt: Escape midt i draget legger utkastet tilbake.
    await page.mouse.move(box.x + box.width * 0.25, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.9, y, { steps: 6 })
    await expect.poll(() => drawnShadow(card(page))).not.toBe(LEGACY_SHADOW)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect.poll(() => drawnShadow(card(page))).toBe(LEGACY_SHADOW)

    // Fullført: ett steg, som ett angre tar tilbake.
    await page.mouse.move(box.x + box.width * 0.25, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.9, y, { steps: 6 })
    await page.mouse.up()
    const dragged = await drawnShadow(card(page))
    expect(dragged).not.toBe(LEGACY_SHADOW)
    await card(page).click()
    await undo(page)
    await expect.poll(() => drawnShadow(card(page))).toBe(LEGACY_SHADOW)
  })

  test('av beholder verdiene, og verdiene står etter ny innlasting', async ({ page }) => {
    await deckWithCard(page)
    const group = await openShadows(page)
    await setNumber(group, 'offsetY', '-8')
    const adjusted = await drawnShadow(card(page))
    expect(adjusted).toContain('0px -8px 16px')

    const toggle = group.getByTestId('theme-shadows')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await expect.poll(() => drawnShadow(card(page))).toBe('none')
    await expect(group.getByTestId('theme-shadow-offsetY-number')).toBeDisabled()
    await expect(group.getByTestId('theme-shadow-offsetY-number')).toHaveValue('-8')

    await toggle.click()
    await expect.poll(() => drawnShadow(card(page))).toBe(adjusted)

    await waitForSaved(page)
    await page.reload()
    await expect(card(page)).toHaveCount(1)
    expect(await drawnShadow(card(page))).toBe(adjusted)

    // Tilbakestilling gir den gamle skyggen tilbake, som ett steg.
    const reopened = await openShadows(page)
    await reopened.getByTestId('theme-group-shadows-reset').click()
    await expect.poll(() => drawnShadow(card(page))).toBe(LEGACY_SHADOW)
    await expect(reopened.getByTestId('theme-group-shadows-reset')).toBeDisabled()
  })
})
