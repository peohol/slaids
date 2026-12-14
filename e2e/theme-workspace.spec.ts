/**
 * Temaarbeidsflaten (IMPLEMENTATION_PLAN.md § 15.6 A): en flate som alltid står
 * under gjeldende slide, sammenfoldet til fanerekken som utgangspunkt, med seks
 * faner, et eksempel som er skjult til det vises, «Opprinnelig» som viser
 * temaet fra da presentasjonen ble åpnet, og «Gjenopprett» som setter det
 * tilbake.
 *
 * Det som prøves her, er selve flaten: fanene, høyden, sammenfolding, at
 * pekeren folder den ut og sammen (og at det kan slås av), at sliden og
 * navigasjonen virker mens den er åpen, at endringer vises straks og kan
 * angres, og at telefonen får den samme flaten med sammenleggbare grupper. Det
 * hver fane inneholder, prøves i sine egne spesifikasjoner.
 */

import { expect, test, type Page } from './fixtures'
import {
  closeTheme,
  expectCurrentPage,
  openTheme,
  showThemeTab,
  stage,
  themeWorkspace,
  themeWorkspaceSettled,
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
  test('fanene nås med mus og tastatur, og statuslinjen og Presentasjon → Tema er borte', { tag: '@omr-tema' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await newDeck(page, 'Faner')
    await expect(page.getByTestId('statusbar')).toHaveCount(0)
    await page.getByTestId('toolbar-menu-presentation').click()
    await expect(page.getByTestId('open-theme')).toHaveCount(0)
    await page.keyboard.press('Escape')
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

  test('en endring vises straks, «Opprinnelig» endrer ingenting, «Gjenopprett» setter tilbake, og angre virker', { tag: ['@pr', '@omr-tema'] }, async ({ page }) => {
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
    await page.getByTestId('theme-example-toggle').click()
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

    // «Gjenopprett» setter temaet tilbake som ett steg, også mens «Opprinnelig» er inne.
    const restore = page.getByTestId('theme-restore-origin')
    await origin.click()
    await expect(stagePill(page)).toHaveCount(0)
    await restore.click()
    await expect(origin).toHaveAttribute('aria-pressed', 'false')
    await expect(stagePill(page)).toHaveCount(0)
    await expect(origin).toBeDisabled()
    await expect(restore).toBeDisabled()

    // Angre tar endringen tilbake, også med flaten sammenfoldet.
    await closeTheme(page)
    await page.keyboard.press('Control+z')
    await expect(stagePill(page)).toHaveCount(1)
    await expect(restore).toBeEnabled()
    expect(watcher.errors).toEqual([])
  })

  test('navigasjon virker med åpen flate, og sliden får plass over den', { tag: '@omr-tema' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await newDeck(page, 'Navigasjon')
    await page.getByTestId('add-slide').click()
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

  test('høyden stilles med tastaturet, og sammenfolding er ikke lukking', { tag: '@omr-tema' }, async ({ page }) => {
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

  test('eksemplet er skjult til det vises, og står stort til høyre over Eksempel-knappen', { tag: '@omr-tema' }, async ({ page }) => {
    await newDeck(page, 'Eksempel')
    const example = page.getByTestId('theme-example')
    const toggle = page.getByTestId('theme-example-toggle')
    await expect(example).toHaveCount(0)
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await toggle.click()
    await expect(example).toBeVisible()

    // Til høyre, over knappen, og om lag fire ganger så bred som filmstripens miniatyrer.
    const exampleBox = (await example.boundingBox())!
    const toggleBox = (await toggle.boundingBox())!
    const thumbBox = (await page.getByTestId('filmstrip-thumb').first().boundingBox())!
    expect(exampleBox.y + exampleBox.height).toBeLessThanOrEqual(toggleBox.y)
    expect(exampleBox.x + exampleBox.width).toBeGreaterThanOrEqual(toggleBox.x + toggleBox.width)
    expect(exampleBox.width).toBeGreaterThan(thumbBox.width * 3)

    await page.getByTestId('theme-example-hide').click()
    await expect(example).toHaveCount(0)
    await showThemeTab(page, 'effects')

    // Fanen huskes; eksemplet er skjult igjen neste gang presentasjonen åpnes.
    await toggle.click()
    await page.reload()
    await openTheme(page)
    await expect(page.getByTestId('theme-tab-effects')).toBeVisible()
    await expect(example).toHaveCount(0)
  })

  test('topplinjen står stille under pekeren når flaten folder seg ut og sammen', { tag: '@omr-tema' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await newDeck(page, 'Stille')
    await closeTheme(page)
    await page.mouse.move(10, 10)
    const workspace = themeWorkspace(page)
    const still = (await workspace.locator('.theme-workspace__head').boundingBox())!

    /**
     * Gjør noe som folder flaten, og mål topplinjen i hvert bilde til flaten
     * står igjen. Topplinjen skal stå der den stod hele veien, mens flaten
     * faktisk glir (høyden går gjennom mellomverdier).
     */
    const expectHeadStill = async (fold: () => Promise<void>): Promise<void> => {
      await workspace.evaluate((element) => {
        const head = element.querySelector('.theme-workspace__head')!
        const frames: { head: number[]; height: number }[] = []
        let running = true
        const tick = (): void => {
          const box = head.getBoundingClientRect()
          frames.push({ head: [box.x, box.y, box.width, box.height], height: element.getBoundingClientRect().height })
          if (running) requestAnimationFrame(tick)
        }
        tick()
        Object.assign(window, { stopHeadWatch: () => ((running = false), frames) })
      })
      await fold()
      await themeWorkspaceSettled(page)
      const frames = await page.evaluate(() =>
        (window as unknown as { stopHeadWatch: () => { head: number[]; height: number }[] }).stopHeadWatch(),
      )
      const heights = new Set(frames.map((frame) => Math.round(frame.height)))
      expect(heights.size).toBeGreaterThan(2)
      for (const frame of frames) expect(frame.head).toEqual([still.x, still.y, still.width, still.height])
    }

    // Pekeren over fanerekken folder flaten ut over sliden.
    await expectHeadStill(async () => {
      await page.getByTestId('theme-tab-button-colors').hover()
      await expect(workspace).toHaveAttribute('data-peeking', '')
    })
    expect(await workspaceHeight(page)).toBeGreaterThan(150)

    // Pilknappen der pekeren står, lar flaten stå åpen; sliden gir plass, topplinjen står.
    await page.getByTestId('theme-workspace-collapse').click()
    await expect(workspace).not.toHaveAttribute('data-peeking')
    await expect(workspace).not.toHaveAttribute('data-collapsed')
    await themeWorkspaceSettled(page)
    expect(await workspace.locator('.theme-workspace__head').boundingBox()).toEqual(still)

    // Neste trykk på samme sted folder den sammen.
    await expectHeadStill(async () => {
      await page.getByTestId('theme-workspace-collapse').click()
      await expect(workspace).toHaveAttribute('data-collapsed', '')
    })
    expect(watcher.errors).toEqual([])
  })

  test('pekeren folder flaten ut over sliden og sammen igjen, og det kan slås av', { tag: '@omr-tema' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await newDeck(page, 'Peker')
    await closeTheme(page)
    const workspace = themeWorkspace(page)
    const slide = stage(page).locator('.slide').first()
    await page.mouse.move(10, 10)
    const before = (await slide.boundingBox())!

    // Over fanerekken: flaten folder seg ut over sliden, og sliden står stille.
    await page.getByTestId('theme-tab-button-colors').hover()
    await expect(workspace).toHaveAttribute('data-peeking', '')
    await expect(workspace).not.toHaveAttribute('data-collapsed')
    await expect.poll(() => workspaceHeight(page)).toBeGreaterThan(150)
    expect(await slide.boundingBox()).toEqual(before)

    // Pekeren ut: sammenfoldet igjen.
    await page.mouse.move(10, 10)
    await expect(workspace).toHaveAttribute('data-collapsed', '')
    await expect.poll(() => workspaceHeight(page)).toBeLessThan(80)

    // Slått av: pekeren gjør ingenting, og valget huskes.
    const hoverToggle = page.getByTestId('theme-hover-toggle')
    // Pekeren på knappen folder flaten ut, og knappen står stille under den:
    // trykket treffer mens flaten fortsatt glir.
    await hoverToggle.hover()
    await expect(workspace).toHaveAttribute('data-peeking', '')
    await hoverToggle.click()
    await expect(hoverToggle).toHaveAttribute('aria-pressed', 'false')
    // Flaten pekeren hadde ute, blir stående til personen folder den sammen.
    await expect(workspace).not.toHaveAttribute('data-peeking')
    await expect(workspace).not.toHaveAttribute('data-collapsed')
    await closeTheme(page)
    await page.mouse.move(10, 10)
    await page.getByTestId('theme-tab-button-colors').hover()
    await expect(workspace).toHaveAttribute('data-collapsed', '')
    await page.reload()
    await expect(themeWorkspace(page)).toHaveAttribute('data-collapsed', '')
    await page.getByTestId('theme-tab-button-colors').hover()
    await expect(themeWorkspace(page)).toHaveAttribute('data-collapsed', '')
    await expect(page.getByTestId('theme-hover-toggle')).toHaveAttribute('aria-pressed', 'false')
    expect(watcher.errors).toEqual([])
  })
})

test.describe('temaflaten over grensen til kompakt visning', () => {
  test('et kikk folder seg sammen når vinduet blir kompakt, en fast utfoldet flate står', { tag: '@omr-tema' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await page.setViewportSize({ width: 1180, height: 820 })
    await newDeck(page, 'Snus')
    await closeTheme(page)
    const workspace = themeWorkspace(page)

    // Kikk: pekeren kommer inn over fanerekken, så blir vinduet smalt mens
    // pekeren fortsatt står over flaten nederst. Den starter utenfor: etter
    // «Fold sammen» står den fortsatt over rekken, som ikke flyttet seg.
    await page.mouse.move(10, 10)
    const tab = (await page.getByTestId('theme-tab-button-templates').boundingBox())!
    await page.mouse.move(tab.x + tab.width / 2, 815)
    await expect(workspace).toHaveAttribute('data-peeking', '')
    await page.setViewportSize({ width: 820, height: 820 })
    await expect(workspace).toHaveAttribute('data-shell', 'compact')
    await expect(workspace).not.toHaveAttribute('data-peeking')
    await expect(workspace).toHaveAttribute('data-collapsed', '')

    // Fast utfoldet: den står over grensen og tilbake.
    await page.setViewportSize({ width: 1180, height: 820 })
    await expect(workspace).toHaveAttribute('data-shell', 'desktop')
    await openTheme(page)
    await page.setViewportSize({ width: 820, height: 1180 })
    await expect(workspace).toHaveAttribute('data-shell', 'compact')
    await expect(workspace).not.toHaveAttribute('data-collapsed')
    await expect(workspace).not.toHaveAttribute('data-peeking')
    expect(watcher.errors).toEqual([])
  })
})

test.describe('temaflaten på telefon', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('åpner seg etter «Opprett», uten eksempel, med sammenleggbare grupper', { tag: '@omr-mobil' }, async ({ page }) => {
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

    // Eksemplet kan slås på også her, og flaten foldes sammen, men forsvinner ikke.
    await page.getByTestId('theme-example-toggle').click()
    await expect(page.getByTestId('theme-example')).toBeVisible()
    await closeTheme(page)
    await expect(themeWorkspace(page)).toBeVisible()

    // Én stor flate om gangen, men fanerekken blir stående: et panel folder
    // temaflaten sammen, og en temafane lukker panelet.
    await openTheme(page)
    await page.getByTestId('compact-tab-slides').click()
    await expect(page.getByTestId('compact-panel')).toBeVisible()
    await expect(themeWorkspace(page)).toHaveAttribute('data-collapsed', '')
    await expect(page.getByTestId('theme-tab-button-colors')).toBeVisible()
    await showThemeTab(page, 'colors')
    await expect(page.getByTestId('compact-panel')).toHaveCount(0)
    expect(watcher.errors).toEqual([])
  })

  test('et eksisterende dekk åpner med fanerekken synlig, også med tekstpanelet oppe', { tag: '@omr-mobil' }, async ({ page }) => {
    await newDeck(page, 'Åpnes igjen')
    await page.reload()
    await expect(themeWorkspace(page)).toHaveAttribute('data-collapsed', '')
    await expect(page.getByTestId('theme-tab-button-templates')).toBeInViewport()
  })
})
