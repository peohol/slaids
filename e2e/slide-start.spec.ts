/**
 * Slides som begynner av seg selv (IMPLEMENTATION_PLAN.md § 24.3): valgt i
 * editoren, og spilt i presentasjonsmodus med en klokke testen styrer.
 */

import { expect, test, type Page } from './fixtures'
import { openImportedDeck } from './deckArchive'
import { stage, watchForErrors } from './helpers'
import { MARGIN_MS, after, currentPage, press } from './keyframesPlayer'
import { presentView } from './stepsPlayer'
import { VIDEO_IDS, serveVideoHost } from './videoHost'
import { createPresentation, createSection, createSlide, createVideoSlide } from '../src/domain/presentation'
import type { Presentation } from '../src/domain/types'
import { videoMedia } from '../src/domain/video'

function deckWithVideo(): Presentation {
  const base = createPresentation({ title: 'Av seg selv' })
  const video = videoMedia({ provider: 'youtube', videoId: VIDEO_IDS.playable }, {}, 'Demo')
  if (!video.ok) throw new Error('ugyldig video')
  return { ...base, slides: [base.slides[0], createSlide({ hasTitle: true }), createVideoSlide(video.value), createSection({ title: 'Slutt' })] }
}

const thumb = (page: Page, index: number) => page.getByTestId('filmstrip-item').nth(index).getByTestId('filmstrip-thumb')

test('hele presentasjonen går av seg selv, og en video får bli ferdig først', { tag: ['@pr', '@omr-presentasjon', '@omr-media'] }, async ({ page }) => {
  const guard = watchForErrors(page)
  await serveVideoHost(page.context())
  await page.clock.install()
  await openImportedDeck(page, deckWithVideo(), 'av-seg-selv.slaids', {})
  await expect(stage(page)).toBeVisible()

  // Velg automatisk for alt, 3 s mellom hver, men 10 s før den siste.
  await thumb(page, 3).click()
  await page.getByTestId('bottom-surface-keyframes').click()
  await page.getByTestId('deck-slide-start').getByRole('button', { name: 'Automatisk' }).click()
  await page.getByTestId('slide-start').getByRole('button', { name: 'Automatisk' }).click()
  await page.getByTestId('slide-start-wait').fill('10')
  await page.getByTestId('slide-start-wait').press('Enter')
  await expect(page.getByTestId('slide-start-summary')).toHaveText('Starter automatisk etter 10 s.')
  await expect(page.getByTestId('filmstrip-start')).toHaveCount(3)

  await thumb(page, 0).click()
  await page.clock.pauseAt(new Date(Date.now() + 60_000))
  await page.getByTestId('present').click()
  await expect(presentView(page)).toHaveAttribute('data-page', '1')
  expect(await after(page, 3000 - MARGIN_MS)).toBe('1:1 waiting')
  expect(await after(page, 2 * MARGIN_MS)).toBe('2:1 waiting')
  expect(await after(page, 3000)).toBe('3:1 waiting')

  // Videoen startes: siden står til den er ferdig, og så hele ventetiden.
  await currentPage(page).getByTestId('video-play').click()
  const player = currentPage(page).getByTestId('video-player-frame')
  // Klokken står stille også i rammen, så spilleren der får tid i små steg mens den lastes.
  await expect(async () => {
    await page.clock.runFor(50)
    await expect(player).toHaveAttribute('data-state', 'playing', { timeout: 50 })
  }).toPass()
  expect(await after(page, 60_000)).toBe('3:1 rest')
  await player.contentFrame().locator('[data-fake-youtube]').click()
  await expect(player).toHaveAttribute('data-state', 'ended')
  expect(await after(page, 10_000 - 1000)).toBe('3:1 waiting')
  expect(await after(page, 1000 + MARGIN_MS)).toBe('4:1 rest')

  // Bakover stanser, og et trykk fremover setter den i gang igjen.
  await press(page, 'ArrowLeft')
  expect(await after(page, 60_000)).toBe('3:1 rest stanset')
  expect(guard.errors).toEqual([])
})
