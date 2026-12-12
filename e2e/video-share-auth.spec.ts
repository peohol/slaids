/**
 * Video i et delt dekk (§ 26.1, 1A.4).
 *
 * Kjører i `supabase-auth`-prosjektet, fordi bare Supabase-bygget har et
 * delings-endepunkt; her svares det med et øyeblikksbilde bygget av de samme
 * domenefunksjonene som publiserer det. Reglene som testes: publikum får den
 * vanlige plassholderen og kan spille av; delingslenken når verken
 * avspillingsverten eller YouTube; og det er ingen vei ut av den offentlige
 * visningen, bare frem og tilbake. For en unotert Vimeo-video (1B) følger
 * delingsnøkkelen med til Vimeo, men ingenting om Slaids-delingen gjør det.
 * Det samme gjelder en Google Drive-fil med `resourcekey` (etappe 3), som
 * spilles i Drives egen ramme rett fra Drive.
 */

import { expect, test } from './fixtures'
import { watchForErrors } from './helpers'
import { SUPABASE_E2E_URL, SupabaseStub } from './supabaseStub'
import { DRIVE_IDS, VIDEO_IDS, VIDEO_PLAYER_E2E_ORIGIN, VIMEO_IDS, serveVideoHost } from './videoHost'
import { createPresentation, createVideoSlide } from '../src/domain/presentation'
import { buildSharedSnapshot } from '../src/domain/sharing'
import type { VideoPlayback, VideoReference } from '../src/domain/types'
import { videoMedia } from '../src/domain/video'

const TOKEN = '6c1f2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b'

function sharedDeck(
  source: VideoReference = { provider: 'youtube', videoId: VIDEO_IDS.playable },
  playback: Partial<VideoPlayback> = { muted: true },
) {
  const media = videoMedia(source, playback, 'Delt video')
  if (!media.ok) throw new Error('ugyldig video')
  const deck = createPresentation({ title: 'Delt med video' })
  return buildSharedSnapshot({ ...deck, slides: [deck.slides[0], createVideoSlide(media.value)] })
}

test('et delt dekk spiller av uten at delingslenken følger med', { tag: ['@pr', '@omr-deling', '@omr-media'] }, async ({ page, context }) => {
  const guard = watchForErrors(page)
  await new SupabaseStub().install(context)
  const traffic = await serveVideoHost(context, 'dist-e2e-supabase')
  const snapshot = sharedDeck()
  await context.route(`${SUPABASE_E2E_URL}/functions/v1/slaids-share**`, (route) =>
    new URL(route.request().url()).searchParams.get('token') === TOKEN
      ? route.fulfill({ status: 200, json: snapshot, headers: { 'access-control-allow-origin': '*' } })
      : route.fulfill({ status: 404, body: '' }),
  )

  await page.goto(`/s/${TOKEN}`)
  const view = page.getByTestId('present-view')
  await expect(view).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(view).toHaveAttribute('data-page', '2')

  const surface = view.getByTestId('video-page')
  await expect(surface.getByTestId('video-placeholder')).toContainText('Delt video')
  await expect(page.getByTestId('present-controls')).toBeVisible()
  await expect(page.getByTestId('present-exit')).toHaveCount(0)
  expect(traffic.youtube).toEqual([])
  expect(traffic.vimeo).toEqual([])

  await surface.getByTestId('video-play').click()
  await expect(view.getByTestId('video-player-frame')).toHaveAttribute('data-state', 'playing')

  // Verken vertssiden eller YouTube får vite hvor videoen vises fra, utover vertens egen origin.
  expect(traffic.hostPages.map((request) => request.headers()['referer'] ?? null)).toEqual([null])
  for (const request of [...traffic.hostPages, ...traffic.youtube]) {
    expect(request.url()).not.toContain(TOKEN)
    expect(JSON.stringify(request.headers())).not.toContain(TOKEN)
    expect(request.url().startsWith(VIDEO_PLAYER_E2E_ORIGIN) || request.url().startsWith('https://www.youtube.com/')).toBe(true)
  }

  // Tilbake til forsiden: spilleren er borte.
  await page.getByTestId('present-prev').click()
  await expect(view).toHaveAttribute('data-page', '1')
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(guard.errors).toEqual([])
})

test('en unotert Vimeo-video i et delt dekk: nøkkelen følger med, delingslenken gjør det ikke', { tag: ['@pr', '@omr-deling', '@omr-media'] }, async ({ page, context }) => {
  const guard = watchForErrors(page)
  await new SupabaseStub().install(context)
  const traffic = await serveVideoHost(context, 'dist-e2e-supabase')
  const snapshot = sharedDeck({ provider: 'vimeo', videoId: VIMEO_IDS.playable, hash: VIMEO_IDS.hash })
  await context.route(`${SUPABASE_E2E_URL}/functions/v1/slaids-share**`, (route) =>
    new URL(route.request().url()).searchParams.get('token') === TOKEN
      ? route.fulfill({ status: 200, json: snapshot, headers: { 'access-control-allow-origin': '*' } })
      : route.fulfill({ status: 404, body: '' }),
  )

  await page.goto(`/s/${TOKEN}`)
  const view = page.getByTestId('present-view')
  await expect(view).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(view).toHaveAttribute('data-page', '2')
  const surface = view.getByTestId('video-page')
  await expect(surface.getByTestId('video-placeholder')).toContainText('Delt video')
  await expect(surface.getByTestId('video-open-source')).toHaveAttribute(
    'href',
    `https://vimeo.com/${VIMEO_IDS.playable}/${VIMEO_IDS.hash}`,
  )
  // Ingen kontakt med Vimeo eller verten før seeren selv velger å spille av.
  expect(traffic.vimeo).toEqual([])
  expect(traffic.hostPages).toEqual([])

  await surface.getByTestId('video-play').click()
  await expect(view.getByTestId('video-player-frame')).toHaveAttribute('data-state', 'playing')
  const inner = page.frameLocator('[data-testid="video-player-frame"]').frameLocator('[data-fake-vimeo-frame]')
  await expect(inner.locator('body')).toContainText('Falsk Vimeo-spiller')

  const urls = traffic.vimeo.map((request) => request.url())
  expect(urls.some((url) => url.startsWith(`https://player.vimeo.com/video/${VIMEO_IDS.playable}?h=${VIMEO_IDS.hash}`))).toBe(true)
  expect(traffic.youtube).toEqual([])
  for (const request of [...traffic.hostPages, ...traffic.vimeo]) {
    expect(request.url()).not.toContain(TOKEN)
    expect(JSON.stringify(request.headers())).not.toContain(TOKEN)
    expect(request.headers()['referer'] ?? null).toBe(request.url().startsWith(VIDEO_PLAYER_E2E_ORIGIN) ? null : `${VIDEO_PLAYER_E2E_ORIGIN}/`)
  }
  expect(guard.errors).toEqual([])
})

test('en Google Drive-video i et delt dekk: Drives egen ramme med nøkkelen, uten delingslenken', { tag: ['@pr', '@omr-deling', '@omr-media'] }, async ({ page, context }) => {
  const guard = watchForErrors(page)
  await new SupabaseStub().install(context)
  const traffic = await serveVideoHost(context, 'dist-e2e-supabase')
  const snapshot = sharedDeck({ provider: 'google-drive', fileId: DRIVE_IDS.playable, resourceKey: DRIVE_IDS.resourceKey }, {})
  await context.route(`${SUPABASE_E2E_URL}/functions/v1/slaids-share**`, (route) =>
    new URL(route.request().url()).searchParams.get('token') === TOKEN
      ? route.fulfill({ status: 200, json: snapshot, headers: { 'access-control-allow-origin': '*' } })
      : route.fulfill({ status: 404, body: '' }),
  )

  await page.goto(`/s/${TOKEN}`)
  const view = page.getByTestId('present-view')
  await expect(view).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(view).toHaveAttribute('data-page', '2')
  const surface = view.getByTestId('video-page')
  await expect(surface.getByTestId('video-placeholder')).toContainText('Delt video')
  const viewUrl = `https://drive.google.com/file/d/${DRIVE_IDS.playable}/view?resourcekey=${DRIVE_IDS.resourceKey}`
  await expect(surface.getByTestId('video-open-source')).toHaveAttribute('href', viewUrl)
  // Samtykket gjelder Google Drive, og ingenting når Drive før seeren velger det.
  await expect(surface.getByTestId('video-placeholder')).toContainText('Avspilling laster Google Drive-spilleren fra Google Drive.')
  expect(traffic.drive).toEqual([])

  await surface.getByTestId('video-play').click()
  await expect(page.frameLocator('[data-testid="video-player-frame"]').locator('body')).toContainText('Falsk Drive-spiller')
  const preview = `https://drive.google.com/file/d/${DRIVE_IDS.playable}/preview?resourcekey=${DRIVE_IDS.resourceKey}`
  expect(traffic.drive.map((request) => request.url())).toEqual([preview])
  for (const request of traffic.drive) {
    expect(request.url()).not.toContain(TOKEN)
    expect(JSON.stringify(request.headers())).not.toContain(TOKEN)
    expect(request.headers()['referer'] ?? null).toBeNull()
  }
  expect(traffic.youtube).toEqual([])
  expect(traffic.vimeo).toEqual([])
  expect(traffic.hostPages).toEqual([])

  await page.getByTestId('present-prev').click()
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(guard.errors).toEqual([])
})
