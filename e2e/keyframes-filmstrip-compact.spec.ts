/**
 * Nøkkelbildene i slideoversikten på en liten skjerm (§ 24.2 J). Oversikten og
 * redigeringsflaten har ikke plass samtidig, så det ene fører til det andre.
 */

import { expect, test } from './fixtures'
import { openPanel } from './compactHelpers'
import { openImportedDeck } from './deckArchive'
import { watchForErrors } from './helpers'
import { KEYFRAMES_DECK_PAGES, buildKeyframesDeck } from './keyframesDeck'

test('nøkkelbildene står i oversikten, og et trykk åpner flaten på det', { tag: ['@omr-presentasjon', '@omr-mobil'] }, async ({ page }) => {
  const watcher = watchForErrors(page)
  await openImportedDeck(page, buildKeyframesDeck().deck, 'nokkelbilder.slaids', {}, '/?nokkelbilder')
  const thumbs = page.getByTestId('keyframe-thumb')
  const place = page.getByTestId('keyframe-path-keyframe')

  await openPanel(page, 'slides')
  await expect(thumbs).toHaveCount(0)
  await page.getByTestId('filmstrip-item').nth(KEYFRAMES_DECK_PAGES.opacity - 1).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('bottom-surface-keyframes').click()
  await expect(place).toHaveText('Nøkkelbilde 1 av 5')

  await openPanel(page, 'slides')
  await expect(thumbs).toHaveCount(5)
  await thumbs.nth(2).click()
  await expect(page.getByTestId('compact-panel')).toBeHidden()
  await expect(place).toHaveText('Nøkkelbilde 3 av 5')

  // Et nytt settes inn uten at oversikten lukkes, og overgangen inn til det kan åpnes herfra.
  await openPanel(page, 'slides')
  await page.getByTestId('keyframe-insert').nth(3).click()
  await expect(thumbs).toHaveCount(6)
  await expect(thumbs.nth(3)).toHaveAttribute('aria-current', 'true')
  await page.getByTestId('keyframe-transition').nth(2).click()
  await expect(page.getByTestId('compact-panel')).toBeHidden()
  await expect(place).toHaveText('Nøkkelbilde 4 av 6')
  await expect(page.getByTestId('keyframe-start')).toBeVisible()

  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(watcher.errors).toEqual([])
})
