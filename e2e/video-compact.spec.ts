/**
 * Video på en liten skjerm (§ 26.1, 1A.3): telefon på høykant og på tvers, og
 * et smalt vindu med mus.
 *
 * Reglene som testes: tilbake, neste og avslutt er alltid på skjermen og aldri
 * over spilleren på en side med video; en spiller monteres aldri mindre enn
 * 200 × 200 CSS-piksler; og en videosone som ikke har plass, har knappen sin
 * under sliden i full størrelse og spilles på en egen flate med en tydelig
 * «Tilbake».
 */

import { expect, test, type Page } from './fixtures'
import { createPresentation, stage, waitForSaved } from './helpers'
import { openPanel } from './compactHelpers'
import { DRIVE_IDS, VIDEO_IDS, VIMEO_IDS, serveVideoHost } from './videoHost'
import { externalPlayerNoteText } from '../src/ui/video/VideoSurface'

const EXTERNAL_PLAYER_NOTE = externalPlayerNoteText(['youtube'], false)

async function fillVideoDialog(page: Page, label: string, link = `https://youtu.be/${VIDEO_IDS.playable}`): Promise<void> {
  const dialog = page.getByTestId('video-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByTestId('video-link-input').fill(link)
  await dialog.getByTestId('video-label-input').fill(label)
  await dialog.getByTestId('video-submit').click()
  await expect(dialog).toBeHidden()
}

/** En spillende ramme er aldri mindre enn YouTubes minstekrav. */
async function expectRoomyPlayer(page: Page): Promise<void> {
  const frame = page.getByTestId('video-player-frame')
  await expect(frame).toHaveAttribute('data-state', 'playing')
  const box = await frame.boundingBox()
  expect(box!.width).toBeGreaterThanOrEqual(200)
  expect(box!.height).toBeGreaterThanOrEqual(200)
}

test('videoslide og videosone spilles uten å miste veien videre', { tag: ['@omr-media', '@omr-mobil'] }, async ({ page, context }) => {
  await serveVideoHost(context)
  await createPresentation(page, 'Video på telefon')

  // En videosone i innholdsslidens tomme sone, fra sonepanelet.
  await openPanel(page, 'zone')
  await page.getByTestId('inspector-add-video').click()
  await fillVideoDialog(page, 'Sonen')
  await expect(stage(page).getByTestId('video-placeholder')).toContainText('Sonen')

  // En videoslide etter den, fra slidepanelet – en unotert Vimeo-video, så
  // begge leverandørene prøves på den lille skjermen.
  await openPanel(page, 'slides')
  await page.getByTestId('add-page-menu').click()
  await page.getByTestId('add-video').click()
  await fillVideoDialog(page, 'Hele siden', `https://vimeo.com/${VIMEO_IDS.playable}/${VIMEO_IDS.hash}`)
  await waitForSaved(page)

  await openPanel(page, 'slides')
  await page.getByTestId('filmstrip-item').nth(1).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('present').click()
  const view = page.getByTestId('present-view')
  await expect(view).toBeVisible()

  // Kontrollene står under sliden og forsvinner ikke av seg selv.
  const controls = page.getByTestId('present-controls')
  await expect(controls).toHaveAttribute('data-visible', '')
  const slide = await view.locator('.present__slide').boundingBox()
  const bar = await controls.boundingBox()
  expect(bar!.y).toBeGreaterThanOrEqual(slide!.y + slide!.height - 1)

  // Sonen: spilles der den står bare med plass. Ellers står knappen under
  // sliden, i full størrelse, og videoen spilles på en egen flate.
  const inline = view.getByTestId('video-play')
  const fromBar = controls.getByTestId('present-video-play')
  await expect(inline.or(fromBar)).toBeVisible()
  // Før første trykk står det synlig hva «Spill av» laster – i linja eller i sonen.
  const note = controls.getByTestId('present-video-note').or(view.locator('.video-placeholder__note'))
  await expect(note).toBeVisible()
  await expect(note).toContainText(EXTERNAL_PLAYER_NOTE)
  if (await fromBar.isVisible()) {
    await expect(view.getByTestId('video-surface').getByRole('button')).toHaveCount(0)
    await expect(view.locator('iframe')).toHaveCount(0)
    const barBox = await fromBar.boundingBox()
    expect(barBox!.height).toBeGreaterThanOrEqual(30)
    await fromBar.click()
    const large = page.getByTestId('video-large')
    await expect(large).toBeVisible()
    await expectRoomyPlayer(page)
    await large.getByTestId('video-large-close').click()
    await expect(large).toHaveCount(0)
    await expect(page.locator('iframe')).toHaveCount(0)
  } else {
    await inline.click()
    await expectRoomyPlayer(page)
  }

  // Videosliden (Vimeo): seerens valg for YouTube gjelder ikke her, så den
  // venter på sitt eget trykk. Neste-knappen virker også mens en spiller er på siden.
  await page.getByTestId('present-next').click()
  await expect(view.getByTestId('video-page')).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(view.getByTestId('video-page')).toContainText(externalPlayerNoteText(['vimeo'], false))
  await view.getByTestId('video-page').getByTestId('video-play').click()
  await expectRoomyPlayer(page)
  await expect(
    page.frameLocator('[data-testid="video-player-frame"]').frameLocator('[data-fake-vimeo-frame]').locator('body'),
  ).toContainText('Falsk Vimeo-spiller')
  await expect(controls).toHaveAttribute('data-visible', '')

  await page.getByTestId('present-exit').click()
  await expect(view).toBeHidden()
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('Google Drive-video spilles inne i Slaids bare utenfor telefon', { tag: ['@omr-media', '@omr-mobil'] }, async ({ page, context }, testInfo) => {
  const traffic = await serveVideoHost(context)
  await createPresentation(page, 'Drive på telefon')
  await openPanel(page, 'slides')
  await page.getByTestId('add-page-menu').click()
  await page.getByTestId('add-video').click()
  await fillVideoDialog(page, 'Fra Drive', `https://drive.google.com/file/d/${DRIVE_IDS.playable}/view`)
  await waitForSaved(page)

  await openPanel(page, 'slides')
  await page.getByTestId('filmstrip-item').nth(2).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('present').click()
  const view = page.getByTestId('present-view')
  await expect(view.getByTestId('video-page')).toBeVisible()
  // Knappene står i sliden, eller under den når sliden er for liten til Drives spiller.
  const play = view.getByTestId('video-play').or(view.getByTestId('present-video-play'))
  const open = view.getByTestId('video-open-source').or(view.getByTestId('present-video-open'))

  if (testInfo.project.name.startsWith('phone')) {
    // Telefon: Drive blokkerer rammen for innloggede seere, så bare «Åpne i Google Drive».
    await expect(open).toContainText('Google Drive')
    await expect(play).toHaveCount(0)
    await expect(view.getByTestId('video-play-large')).toHaveCount(0)
  } else {
    // Et smalt vindu med mus er ingen telefon: Drives spiller kan vises.
    await play.click()
    await expect(page.getByTestId('video-player-frame')).toHaveAttribute('src', /drive\.google\.com\/file\/d\/.+\/preview/)
    const box = await page.getByTestId('video-player-frame').boundingBox()
    expect(box!.width).toBeGreaterThanOrEqual(320)
    expect(box!.height).toBeGreaterThanOrEqual(300)
  }
  expect(traffic.youtube).toEqual([])

  await page.getByTestId('present-exit').click()
  await expect(page.locator('iframe')).toHaveCount(0)
})
