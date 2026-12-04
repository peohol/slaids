import { expect, test, type Page } from '@playwright/test'
import { PROGRESS_HEIGHT, createPresentation, openTheme, closeTheme, stage, watchForErrors, zoneRects } from './helpers'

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

test('fremdriftsindikatoren slås av og på i Utforming, og forsiden teller med', { tag: '@pr' }, async ({ page }) => {
  const guard = watchForErrors(page)
  await createPresentation(page, 'Fremdrift')
  await page.getByTestId('add-slide').click()
  await page.getByTestId('new-slide-with-title').click()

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

  // Forsiden er side 1 av 3.
  await page.getByTestId('present').click()
  await page.keyboard.press('Home')
  await expect.poll(() => presentedFill(page)).toBeCloseTo(1600 / 3, 0)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-presentasjon-forside.png` })
  await page.keyboard.press('End')
  await expect.poll(() => presentedFill(page)).toBeCloseTo(1600, 0)
  await page.keyboard.press('Escape')
  expect(guard.errors).toEqual([])
})
