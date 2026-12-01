/**
 * YouTube-video i editoren og presentasjonen (§ 26.1, 1A.2–1A.5). PDF-en
 * prøves i `pdf-export.spec.ts`, mobil i `video-compact.spec.ts` og delte dekk
 * i `video-share-auth.spec.ts`.
 *
 * Spilleren er falsk og vertene er stubbet (`videoHost.ts`), så disse testene
 * prøver Slaids' del av kjeden – dialog, plassholder, ramme, kanal, livssyklus,
 * feil og navigasjon – ikke ekte YouTube-avspilling.
 */

import { expect, test, type Page } from '@playwright/test'
import { addPage, createPresentation, presentedPage, stage, waitForSaved, watchForErrors } from './helpers'
import { VIDEO_IDS, VIDEO_PLAYER_E2E_ORIGIN, serveVideoHost, type VideoTraffic } from './videoHost'

const link = (id: string, extra = '') => `https://youtu.be/${id}${extra}`

async function fillVideoDialog(page: Page, url: string, options: { label?: string; autoplay?: boolean } = {}) {
  const dialog = page.getByTestId('video-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByTestId('video-link-input').fill(url)
  if (options.label) await dialog.getByTestId('video-label-input').fill(options.label)
  if (options.autoplay) await dialog.getByTestId('video-autoplay-input').check()
  await dialog.getByTestId('video-submit').click()
  await expect(dialog).toBeHidden()
}

async function addVideoSlide(page: Page, url: string, options: { label?: string; autoplay?: boolean } = {}) {
  await addPage(page, 'video')
  await fillVideoDialog(page, url, options)
}

function noYouTubeContact(traffic: VideoTraffic): void {
  expect(traffic.youtube.map((request) => request.url())).toEqual([])
  expect(traffic.hostPages).toEqual([])
}

test.describe('video i editoren', () => {
  test('ny videoslide fra filmstripen, med feil ved feltet og uten kontakt med YouTube', { tag: '@pr' }, async ({ page, context }) => {
    const guard = watchForErrors(page)
    const traffic = await serveVideoHost(context)
    await createPresentation(page, 'Videoslide')

    await addPage(page, 'video')
    const dialog = page.getByTestId('video-dialog')
    await expect(dialog).toContainText('Kommer etter slide 2')

    // Ugyldig lenke: feilen står ved feltet, og ingenting lagres.
    await dialog.getByTestId('video-link-input').fill('https://www.youtube.com/playlist?list=PL123')
    await expect(dialog.getByTestId('video-link-error')).toBeVisible()
    await dialog.getByTestId('video-submit').click()
    await expect(dialog).toBeVisible()

    // Gyldig lenke med starttid: tiden fylles inn, forhåndsvisningen er lokal.
    await dialog.getByTestId('video-link-input').fill(link(VIDEO_IDS.playable, '?t=90'))
    await expect(dialog.getByTestId('video-link-error')).toHaveCount(0)
    await expect(dialog.getByTestId('video-start-input')).toHaveValue('1:30')
    await expect(dialog.getByTestId('video-preview').getByTestId('video-placeholder')).toBeVisible()
    await expect(dialog.locator('iframe')).toHaveCount(0)
    await dialog.getByTestId('video-label-input').fill('Demo')
    await dialog.getByTestId('video-submit').click()
    await expect(dialog).toBeHidden()

    await expect(page.getByTestId('statusbar')).toContainText('Video 3 av 3')
    await expect(stage(page).getByTestId('video-placeholder')).toContainText('Demo')
    await expect(stage(page).getByTestId('video-placeholder')).toContainText('1:30–slutt')
    await expect(stage(page).locator('iframe')).toHaveCount(0)
    await expect(page.getByTestId('video-details')).toContainText('Spilles fra 1:30 til slutten')
    await expect(page.getByTestId('filmstrip').getByTestId('video-placeholder')).toHaveCount(1)

    // Endres fra panelet: dialogen åpner med den rene lenken.
    await page.getByTestId('video-inspector-edit').click()
    await expect(dialog.getByTestId('video-link-input')).toHaveValue(`https://www.youtube.com/watch?v=${VIDEO_IDS.playable}`)
    await dialog.getByRole('button', { name: 'Avbryt' }).click()
    await expect(dialog).toBeHidden()

    // Én endring: angre tar hele videosliden bort.
    await waitForSaved(page)
    await page.keyboard.press('Control+z')
    await expect(page.getByTestId('statusbar')).toContainText('av 2')

    noYouTubeContact(traffic)
    expect(guard.errors).toEqual([])
  })

  test('video i en sone: tom sone spør etter lenken, og plassholderen kan endres', async ({ page, context }) => {
    const traffic = await serveVideoHost(context)
    await createPresentation(page, 'Videosone')

    await stage(page).getByTestId('empty-zone-video').first().click()
    await fillVideoDialog(page, link(VIDEO_IDS.playable), { label: 'Sonevideo' })
    const zone = stage(page).getByTestId('video-placeholder')
    await expect(zone).toContainText('Sonevideo')
    await expect(stage(page).locator('iframe')).toHaveCount(0)

    await stage(page).getByTestId('video-edit').click()
    const dialog = page.getByTestId('video-dialog')
    await expect(dialog.getByTestId('video-label-input')).toHaveValue('Sonevideo')
    await dialog.getByTestId('video-label-input').fill('Ny etikett')
    await dialog.getByTestId('video-submit').click()
    await expect(zone).toContainText('Ny etikett')

    noYouTubeContact(traffic)
  })
})

test.describe('video i presentasjonen', () => {
  test('spilles bare etter et trykk, i en ramme uten avsender, og stanses ved sidebytte', { tag: '@pr' }, async ({ page, context }) => {
    const guard = watchForErrors(page)
    const traffic = await serveVideoHost(context)
    await createPresentation(page, 'Avspilling')
    await addVideoSlide(page, link(VIDEO_IDS.playable), { label: 'Første' })
    await addVideoSlide(page, link(VIDEO_IDS.playable, '?t=5'), { label: 'Andre', autoplay: true })
    await addVideoSlide(page, link(VIDEO_IDS.embedDenied), { label: 'Nektet' })
    await waitForSaved(page)

    await page.getByTestId('filmstrip-thumb').nth(2).click()
    await page.getByTestId('present').click()
    const view = page.getByTestId('present-view')
    await expect(view).toBeVisible()
    expect((await presentedPage(page)).index).toBe(3)

    // Kontrollene står under sliden, også på en stor skjerm, og aldri over spilleren.
    const controls = page.getByTestId('present-controls')
    await expect(controls).toBeVisible()
    const controlsBox = await controls.boundingBox()
    const slideBox = await view.getByTestId('video-page').boundingBox()
    expect(controlsBox!.y).toBeGreaterThanOrEqual(slideBox!.y + slideBox!.height - 1)

    // Ingen kontakt før seeren trykker.
    await expect(view.locator('iframe')).toHaveCount(0)
    expect(traffic.youtube).toEqual([])
    await view.getByTestId('video-play').click()
    const frame = view.getByTestId('video-player-frame')
    await expect(frame).toHaveAttribute('src', `${VIDEO_PLAYER_E2E_ORIGIN}/video-player.html`)
    await expect(frame).toHaveAttribute('data-state', 'playing')
    // Rammen får ingen avsender fra Slaids, og YouTube ser bare vertens origin.
    expect(traffic.hostPages.map((request) => request.headers()['referer'] ?? null)).toEqual([null])
    const apiRequest = traffic.youtube.find((request) => request.url() === 'https://www.youtube.com/iframe_api')
    expect(apiRequest?.headers()['referer']).toBe(`${VIDEO_PLAYER_E2E_ORIGIN}/`)
    // Et klikk på videoen er ikke et sidebytte.
    expect((await presentedPage(page)).index).toBe(3)

    // Neste side: den gamle spilleren er borte, og den merkede starter av seg selv.
    await page.getByTestId('present-next').click()
    expect((await presentedPage(page)).index).toBe(4)
    await expect(view.getByTestId('video-player-frame')).toHaveCount(1)
    await expect(view.getByTestId('video-player-frame')).toHaveAttribute('data-state', 'playing')

    // En video som ikke kan bygges inn, viser en forklaring og en vei videre.
    await page.getByTestId('present-next').click()
    await view.getByTestId('video-play').click()
    await expect(view.getByTestId('video-message')).toHaveText('Eieren av videoen tillater ikke at den vises utenfor YouTube.')
    await expect(view.locator('iframe')).toHaveCount(0)
    await expect(view.getByTestId('video-open-youtube')).toHaveAttribute('rel', 'noopener noreferrer')

    // Tilbake til første video: et nytt besøk starter ikke av seg selv.
    await page.getByTestId('present-prev').click()
    await page.getByTestId('present-prev').click()
    await expect(view.getByTestId('video-placeholder')).toBeVisible()
    await expect(view.locator('iframe')).toHaveCount(0)

    // Avslutt er alltid tilgjengelig utenfor spilleren.
    await page.getByTestId('present-exit').click()
    await expect(view).toBeHidden()
    expect(guard.errors).toEqual([])
  })
})
