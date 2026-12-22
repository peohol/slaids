/**
 * Nøkkelbilder på en liten skjerm (IMPLEMENTATION_PLAN.md § 24.2 J): telefon på
 * høykant og på tvers, og et smalt vindu med mus. Stor skjerm går foran, men
 * flaten skal kunne brukes her også.
 */

import { expect, test } from './fixtures'
import { closePanel, isCoarse, openPanel } from './compactHelpers'
import { openImportedDeck } from './deckArchive'
import { motionSettled, slidePoint, stageSettled, themeWorkspace, watchForErrors } from './helpers'
import { KEYFRAMES_DECK_PAGES, buildKeyframesDeck } from './keyframesDeck'

test('et element velges, endres og spilles av uten tastatur', { tag: ['@omr-presentasjon', '@omr-mobil'] }, async ({ page }) => {
  const watcher = watchForErrors(page)
  const { deck, elements } = buildKeyframesDeck()
  await openImportedDeck(page, deck, 'nokkelbilder.slaids', {}, '/?nokkelbilder')
  await openPanel(page, 'slides')
  await page.getByTestId('filmstrip-item').nth(KEYFRAMES_DECK_PAGES.opacity - 1).getByTestId('filmstrip-thumb').click()
  await closePanel(page)
  await page.getByTestId('bottom-surface-keyframes').click()
  await motionSettled(themeWorkspace(page))
  await stageSettled(page)

  // Hele sliden er synlig over flaten, og stor nok til å treffe på.
  const slide = (await page.getByTestId('stage-slide').boundingBox())!
  const surface = (await themeWorkspace(page).boundingBox())!
  expect(slide.y + slide.height).toBeLessThanOrEqual(surface.y)
  expect(slide.width).toBeGreaterThan(120)

  const point = await slidePoint(page, 1200, 600)
  if (await isCoarse(page)) await page.touchscreen.tap(point.x, point.y)
  else await page.mouse.click(point.x, point.y)
  await expect(page.getByTestId('keyframe-selected')).toHaveAttribute('data-target', elements.opacity.beside)

  const hide = page.getByTestId('keyframe-visibility').getByText('Skjul')
  await hide.scrollIntoViewIfNeeded()
  await hide.click()
  await expect(page.getByTestId('keyframe-ghost')).toHaveAttribute('data-target', elements.opacity.beside)
  await page.getByTestId('undo').click()
  await expect(page.getByTestId('keyframe-ghost')).toHaveCount(0)

  // Hurtigvalgene får plass i bredden, og er store nok til å treffe på.
  const landing = page.getByTestId('keyframe-preset').getByText('Før landing')
  await landing.scrollIntoViewIfNeeded()
  await landing.click()
  await expect(landing).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('undo').click()
  const reveal = page.getByTestId('keyframe-command-reveal')
  await reveal.scrollIntoViewIfNeeded()
  await reveal.click()
  await expect(page.getByTestId('keyframe-stage-badge')).toHaveText('Nøkkelbilde 2 av 6')
  await page.getByTestId('undo').click()
  await expect(page.getByTestId('keyframe-stage-badge')).toHaveText('Nøkkelbilde 1 av 5')

  await page.getByTestId('menu-button-keyframe-play').click()
  await page.getByRole('menuitem', { name: 'Spill fra start' }).click()
  await page.getByTestId('keyframe-play-next').click()
  await expect(page.getByTestId('stage-viewport')).toHaveAttribute('data-keyframe-preview', '2')
  await page.getByTestId('keyframe-play-stop').click()
  await expect(page.getByTestId('keyframe-play-stop')).toHaveCount(0)

  // Flaten gir ikke siden sideveis rulling.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(watcher.errors).toEqual([])
})
