import { expect, test, type Page } from '@playwright/test'
import {
  PROGRESS_HEIGHT,
  addContentToZone,
  closeReferenceModal,
  closeTheme,
  createPresentation,
  openTheme,
  showThemeTab,
  stage,
  waitForSaved,
  watchForErrors,
  zoneRects,
} from './helpers'

/** Bredden fyllet har på siden som vises i presentasjonsmodus, i slidepiksler, eller null uten indikator. */
async function presentedFill(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const host = document.querySelector('[data-testid="present-view"] .deck-page') as HTMLElement | null
    const fill = host?.querySelector('[data-testid="slide-progress-fill"]') as HTMLElement | null
    if (!host || !fill) return null
    return (fill.getBoundingClientRect().width / host.getBoundingClientRect().width) * 1600
  })
}

const SHOTS = process.env.PROGRESS_SHOTS

test('fremdriftsindikatoren slås av og på i Utforming, og forsiden har den aldri', { tag: ['@omr-tema', '@omr-presentasjon'] }, async ({ page }) => {
  const guard = watchForErrors(page)
  await createPresentation(page, 'Fremdrift')
  await page.getByTestId('add-slide').click()

  await expect(stage(page).getByTestId('slide-progress')).toHaveCount(1)
  const [before] = await zoneRects(page)

  const workspace = await openTheme(page, 'layout')
  const toggle = workspace.getByTestId('theme-progress')
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-utforming-pa.png` })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  // Den faktiske sliden oppdateres med en gang: ingen stripe, og hovedsonen får plassen.
  await expect(stage(page).getByTestId('slide-progress')).toHaveCount(0)
  await expect.poll(async () => (await zoneRects(page))[0].h).toBeCloseTo(before.h + PROGRESS_HEIGHT, 0)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-utforming-av.png` })

  // «Opprinnelig» viser temaet fra før – stripe og sonehøyde følger samme tema – og tilbake igjen.
  const origin = page.getByTestId('theme-show-origin')
  for (const [showing, bars, height] of [[true, 1, before.h], [false, 0, before.h + PROGRESS_HEIGHT]] as const) {
    await origin.click()
    await expect(origin).toHaveAttribute('aria-pressed', String(showing))
    await expect(stage(page).getByTestId('slide-progress')).toHaveCount(bars)
    await expect.poll(async () => (await zoneRects(page))[0].h).toBeCloseTo(height, 0)
  }

  // Ett angrebart steg.
  await page.keyboard.press('ControlOrMeta+z')
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(stage(page).getByTestId('slide-progress')).toHaveCount(1)
  await expect.poll(async () => (await zoneRects(page))[0].h).toBeCloseTo(before.h, 0)
  await closeTheme(page)

  // Forsiden har ingen indikator; fremdriften begynner på sliden etter den (1 av 2).
  await page.getByTestId('present').click()
  await page.keyboard.press('Home')
  await expect(page.getByTestId('present-view').locator('[data-testid="section-page"]')).toBeVisible()
  await expect.poll(() => presentedFill(page)).toBeNull()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-presentasjon-forside.png` })
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => presentedFill(page)).toBeCloseTo(1600 / 2, 0)
  await page.keyboard.press('End')
  await expect.poll(() => presentedFill(page)).toBeCloseTo(1600, 0)
  await page.keyboard.press('Escape')
  expect(guard.errors).toEqual([])
})

/** En høy, smal logo: høyden begrenses av sliden, og dermed av stripen nederst. */
const TALL_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 300"><rect width="30" height="300" fill="#1f6feb"/></svg>`

/** Logoens høyde på scenen, i sidens egne enheter. */
async function stageLogoHeight(page: Page): Promise<number> {
  return stage(page).evaluate((element) => {
    const scale = Number((element as HTMLElement).dataset.scale)
    return element.querySelector('[data-testid="slide-logo"]')!.getBoundingClientRect().height / scale
  })
}

test('«Opprinnelig» tegner logo og referanseside med samme tema som stripen', { tag: ['@omr-tema', '@omr-presentasjon'] }, async ({ page }) => {
  const guard = watchForErrors(page)
  await createPresentation(page, 'Logo og kilder')
  const [zone] = await zoneRects(page)
  await addContentToZone(page, zone.id, 'untitled-card')
  await stage(page).locator('.subfield .tiptap').first().click()
  await page.keyboard.type('Påstand med kilde')
  await page.getByTestId('insert-reference').click()
  await page.getByTestId('reference-title').fill('En viktig kilde')
  await page.getByTestId('save-reference').click()
  await closeReferenceModal(page)

  // Uten stripe, med en logo så høy sliden tillater.
  const layout = await openTheme(page, 'layout')
  await layout.getByTestId('theme-progress').click()
  const logoTab = await showThemeTab(page, 'logo')
  await logoTab.getByTestId('theme-logo-file').setInputFiles({
    name: 'logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(TALL_LOGO_SVG),
  })
  await logoTab.getByTestId('theme-logo-position-top-left').click()
  await logoTab.locator('#theme-logo-size-slides').focus()
  await page.keyboard.press('End')
  await closeTheme(page)
  await expect(stage(page).getByTestId('slide-logo')).toBeVisible()
  const tall = await stageLogoHeight(page)
  // «Opprinnelig» er temaet slik det var da presentasjonen ble åpnet: åpne den på nytt her.
  const shownSlide = await page.getByTestId('filmstrip-item').evaluateAll((items) =>
    items.findIndex((item) => item.classList.contains('filmstrip__item--active')),
  )
  await waitForSaved(page)
  await page.reload()
  if (shownSlide > 0) await page.getByTestId('filmstrip-item').nth(shownSlide).click()
  await expect(stage(page).getByTestId('slide-logo')).toBeVisible()
  await expect.poll(() => stageLogoHeight(page)).toBeCloseTo(tall, 0)

  // Stripen på igjen: logoen får ikke lenger gå helt ned.
  const toggle = (await openTheme(page, 'layout')).getByTestId('theme-progress')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  const short = tall - PROGRESS_HEIGHT
  await expect.poll(() => stageLogoHeight(page)).toBeCloseTo(short, 0)

  // «Opprinnelig» begge veier, på en vanlig slide og på referansesiden.
  const origin = page.getByTestId('theme-show-origin')
  const checkOrigin = async () => {
    for (const [showing, bars, height] of [[true, 0, tall], [false, 1, short]] as const) {
      await origin.click()
      await expect(origin).toHaveAttribute('aria-pressed', String(showing))
      await expect.poll(() => stageLogoHeight(page)).toBeCloseTo(height, 0)
      await expect(stage(page).getByTestId('slide-progress')).toHaveCount(bars)
    }
  }
  await checkOrigin()

  await page.getByTestId('filmstrip-derived').getByRole('button').first().click()
  await expect(page.getByTestId('stage-slide')).toContainText('En viktig kilde')
  await expect.poll(() => stageLogoHeight(page)).toBeCloseTo(short, 0)
  for (const [showing, height] of [[true, tall], [false, short]] as const) {
    await origin.click()
    await expect(origin).toHaveAttribute('aria-pressed', String(showing))
    await expect.poll(() => stageLogoHeight(page)).toBeCloseTo(height, 0)
    await expect(page.getByTestId('stage-slide')).toContainText('En viktig kilde')
    // En avledet side har aldri stripe.
    await expect(stage(page).getByTestId('slide-progress')).toHaveCount(0)
  }
  await closeTheme(page)
  expect(guard.errors).toEqual([])
})
