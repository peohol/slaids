/**
 * Temaarbeidsflaten (IMPLEMENTATION_PLAN.md § 15.6 A): en ikke-modal flate
 * under gjeldende slide, med seks faner, et eksempel som kan skjules, og
 * «Opprinnelig» som viser temaet fra åpningen uten å endre dokumentet.
 *
 * Det som prøves her, er selve flaten: fanene, høyden, sammenfolding mot
 * lukking, at sliden og navigasjonen virker mens den er åpen, at endringer
 * vises straks og kan angres også etter lukking, og at telefonen får den
 * samme flaten med sammenleggbare grupper. Det hver fane inneholder, prøves i
 * sine egne spesifikasjoner.
 */

import { expect, test, type Page } from './fixtures'
import {
  closeTheme,
  expectCurrentPage,
  openTheme,
  showThemeTab,
  stage,
  themeWorkspace,
  watchForErrors,
} from './helpers'

const TABS = ['templates', 'logo', 'layout', 'fonts', 'colors', 'effects'] as const

/** Et nytt dekk: temaflaten åpner seg straks under det. */
async function newDeck(page: Page, title: string): Promise<void> {
  await page.goto('/')
  await page.getByTestId('new-presentation').click()
  await page.getByTestId('presentation-title-input').fill(title)
  await page.getByTestId('create-presentation').click()
  await expect(themeWorkspace(page)).toBeVisible()
}

/** Om gjeldende slides tittel tegnes som pille. */
function stagePill(page: Page) {
  return stage(page).locator('.slide-title--pill')
}

/** Høyden flaten tegnes med. */
async function workspaceHeight(page: Page): Promise<number> {
  return themeWorkspace(page).evaluate((element) => Math.round(element.getBoundingClientRect().height))
}

test.describe('temaflaten på stor skjerm', () => {
  test('fanene nås med mus og tastatur, og statuslinjen er borte', { tag: '@pr' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await newDeck(page, 'Faner')
    await expect(page.getByTestId('statusbar')).toHaveCount(0)
    for (const tab of TABS) {
      const panel = await showThemeTab(page, tab)
      await expect(panel).toBeVisible()
    }
    // Piltastene flytter mellom fanene, og Home går til den første.
    await page.getByTestId('theme-tab-button-effects').focus()
    await page.keyboard.press('ArrowLeft')
    await expect(page.getByTestId('theme-tab-colors')).toBeVisible()
    await page.keyboard.press('Home')
    await expect(page.getByTestId('theme-tab-templates')).toBeVisible()
    expect(watcher.errors).toEqual([])
  })

  test('en endring vises straks, «Opprinnelig» endrer ingenting, og angre virker etter lukking', { tag: '@pr' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await newDeck(page, 'Endringer')
    // Et nytt dekk har forsiden og én slide med overskrift; den vises.
    await page.getByTestId('filmstrip-thumb').nth(1).click()
    await expectCurrentPage(page, 'Slide 2 av 2')
    await expect(themeWorkspace(page)).toBeVisible()
    await expect(stagePill(page)).toHaveCount(0)
    const origin = page.getByTestId('theme-show-origin')
    await expect(origin).toBeDisabled()

    await showThemeTab(page, 'layout')
    await page.getByTestId('theme-slide-title-pill').click()
    await expect(stagePill(page)).toHaveCount(1)
    // Eksemplet tegnes av den samme rendreren og følger med.
    await expect(themeWorkspace(page).getByTestId('theme-preview').locator('.slide-title--pill')).toHaveCount(1)

    // «Opprinnelig» viser temaet fra åpningen, uten å bli et angresteg.
    const undoButton = page.getByTestId('undo')
    const undoBefore = await undoButton.isEnabled()
    await origin.click()
    await expect(origin).toHaveAttribute('aria-pressed', 'true')
    await expect(stagePill(page)).toHaveCount(0)
    expect(await undoButton.isEnabled()).toBe(undoBefore)
    await origin.click()
    await expect(origin).toHaveAttribute('aria-pressed', 'false')
    await expect(stagePill(page)).toHaveCount(1)

    // Lukket mens «Opprinnelig» er inne: endringen står, utkastet forsvinner.
    await origin.click()
    await expect(stagePill(page)).toHaveCount(0)
    await closeTheme(page)
    await expect(stagePill(page)).toHaveCount(1)

    // Angre virker etter lukking.
    await page.keyboard.press('Control+z')
    await expect(stagePill(page)).toHaveCount(0)
    expect(watcher.errors).toEqual([])
  })

  test('navigasjon virker med åpen flate, og sliden får plass over den', async ({ page }) => {
    const watcher = watchForErrors(page)
    await newDeck(page, 'Navigasjon')
    await page.getByTestId('add-slide').click()
    await page.getByTestId('new-slide-with-title').click()
    await openTheme(page, 'colors')
    await expectCurrentPage(page, 'Slide 3 av 3')
    await page.getByTestId('filmstrip-thumb').nth(1).click()
    await expectCurrentPage(page, 'Slide 2 av 3')
    await expect(themeWorkspace(page)).toBeVisible()
    await expect(page.getByTestId('theme-tab-colors')).toBeVisible()
    // Hele sliden står over flaten, uten å være dekket.
    const slide = stage(page).locator('.slide').first()
    const slideBox = (await slide.boundingBox())!
    const workspaceBox = (await themeWorkspace(page).boundingBox())!
    expect(slideBox.y + slideBox.height).toBeLessThanOrEqual(workspaceBox.y + 1)
    expect(slideBox.height).toBeGreaterThan(100)
    expect(watcher.errors).toEqual([])
  })

  test('høyden stilles med tastaturet, og sammenfolding er ikke lukking', async ({ page }) => {
    await newDeck(page, 'Høyde')
    const handle = page.getByTestId('theme-workspace-resize')
    const start = await workspaceHeight(page)
    await handle.focus()
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    await expect.poll(() => workspaceHeight(page)).toBeGreaterThan(start + 30)

    // Sammenfoldet: fanerekken står, valgene er borte, flaten er fortsatt åpen.
    await page.getByTestId('theme-workspace-collapse').click()
    await expect(themeWorkspace(page)).toHaveAttribute('data-collapsed')
    await expect(page.getByTestId('theme-tab-button-fonts')).toBeVisible()
    await expect.poll(() => workspaceHeight(page)).toBeLessThan(80)
    // Et trykk på en fane folder den ut igjen, med den fanen.
    await page.getByTestId('theme-tab-button-fonts').click()
    await expect(themeWorkspace(page)).not.toHaveAttribute('data-collapsed')
    await expect(page.getByTestId('theme-tab-fonts')).toBeVisible()
  })

  test('eksemplet kan skjules og vises, og valget og fanen huskes', async ({ page }) => {
    await newDeck(page, 'Eksempel')
    const example = page.getByTestId('theme-example')
    const toggle = page.getByTestId('theme-example-toggle')
    await expect(example).toBeVisible()
    await page.getByTestId('theme-example-hide').click()
    await expect(example).toHaveCount(0)
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await showThemeTab(page, 'effects')

    await page.reload()
    await openTheme(page)
    await expect(page.getByTestId('theme-tab-effects')).toBeVisible()
    await expect(example).toHaveCount(0)
    await toggle.click()
    await expect(example).toBeVisible()
    // Eksemplet dekker ikke sliden: det står i filmstripens spalte.
    const exampleBox = (await example.boundingBox())!
    const slideBox = (await stage(page).locator('.slide').first().boundingBox())!
    expect(exampleBox.x + exampleBox.width).toBeLessThanOrEqual(slideBox.x)
  })
})

test.describe('temaflaten på telefon', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('åpner seg etter «Opprett», uten eksempel, med sammenleggbare grupper', { tag: '@pr' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await newDeck(page, 'Telefon')
    await expect(themeWorkspace(page)).toHaveAttribute('data-shell', 'compact')
    await expect(page.getByTestId('theme-example')).toHaveCount(0)

    const panel = await showThemeTab(page, 'layout')
    const group = panel.getByTestId('theme-group-titled-card')
    const toggle = group.getByRole('button', { name: 'Kort med tittel', exact: true })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(group.getByTestId('theme-titled-card-joined')).toBeHidden()
    await toggle.click()
    await expect(group.getByTestId('theme-titled-card-joined')).toBeVisible()

    // Hver fane nås i fanerekken, som ruller sidelengs.
    for (const tab of TABS) await expect(await showThemeTab(page, tab)).toBeVisible()

    // Eksemplet kan slås på også her.
    await page.getByTestId('theme-example-toggle').click()
    await expect(page.getByTestId('theme-example')).toBeVisible()
    await closeTheme(page)
    expect(watcher.errors).toEqual([])
  })
})
