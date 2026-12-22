/**
 * Videoer i nøkkelbilder (IMPLEMENTATION_PLAN.md § 24.2 H): en video publikum
 * ikke ser, har ingen spiller, og det er aldri to spillere samtidig.
 */

import { expect, test, type Page } from './fixtures'
import { openImportedDeck } from './deckArchive'
import { IMAGE_FILES } from './deckParts'
import { KEYFRAMES_DECK_PAGES, buildKeyframesDeck } from './keyframesDeck'
import { currentPage, expectKeyframe } from './keyframesPlayer'
import { playerSettled, presentView, recordMotion } from './stepsPlayer'
import { serveVideoHost } from './videoHost'

/** Spilleren i videoen `id`, når den har en. */
const playerIn = (page: Page, id: string) => currentPage(page).locator(`[data-element-id="${id}"]`).getByTestId('video-player-frame')

test('en skjult video spiller aldri, og det er aldri to spillere', { tag: ['@omr-presentasjon', '@omr-media'] }, async ({ page }) => {
  await serveVideoHost(page.context())
  const built = buildKeyframesDeck()
  const { late, early } = built.elements.video
  await openImportedDeck(page, built.deck, 'nokkelbilder.slaids', IMAGE_FILES)
  await page.getByTestId('filmstrip-item').nth(KEYFRAMES_DECK_PAGES.video - 1).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('present').click()
  const players = currentPage(page).getByTestId('video-player-frame')
  const stop = await recordMotion(page)

  // Den skjulte videoen er merket for automatisk start. Den starter ikke, heller ikke når YouTube er tillatt.
  await expectKeyframe(page, built, 'video', 0)
  await expect(players).toHaveCount(0)
  await currentPage(page).locator(`[data-element-id="${early}"]`).getByTestId('video-play').click()
  await expect(playerIn(page, early)).toHaveAttribute('data-state', 'playing')
  await expect(players).toHaveCount(1)

  // Videoen som spiller, skjules: spilleren er borte. Den andre kan startes.
  await page.keyboard.press('ArrowRight')
  await playerSettled(page)
  await expectKeyframe(page, built, 'video', 1)
  await expect(playerIn(page, early)).toHaveCount(0)
  await currentPage(page).locator(`[data-element-id="${late}"]`).getByTestId('video-play').click()
  await expect(playerIn(page, late)).toHaveAttribute('data-state', 'playing')

  // Flyttet helt ut av sliden er den også skjult.
  await page.keyboard.press('ArrowRight')
  await playerSettled(page)
  await expectKeyframe(page, built, 'video', 2)
  await expect(players).toHaveCount(0)

  // Et nytt besøk: den automatiske starten kommer først når videoen vises.
  await page.keyboard.press('ArrowRight')
  await expect(presentView(page)).toHaveAttribute('data-page', String(KEYFRAMES_DECK_PAGES.section))
  for (const step of [2, 1, 0]) {
    await page.keyboard.press('ArrowLeft')
    await playerSettled(page)
    await expectKeyframe(page, built, 'video', step)
    await expect(playerIn(page, late)).toHaveCount(step === 1 ? 1 : 0)
  }
  expect((await stop()).maxVideoFrames).toBe(1)
})
