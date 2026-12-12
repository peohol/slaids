/**
 * YouTube-, Vimeo- og Google Drive-video i editoren og presentasjonen
 * (§ 26.1, 1A.2–1A.5, 1B og 3). PDF-en
 * prøves i `pdf-export.spec.ts`, mobil i `video-compact.spec.ts` og delte dekk
 * i `video-share-auth.spec.ts`.
 *
 * Spilleren er falsk og vertene er stubbet (`videoHost.ts`), så disse testene
 * prøver Slaids' del av kjeden – dialog, plassholder, ramme, kanal, livssyklus,
 * feil og navigasjon – ikke ekte avspilling hos YouTube eller Vimeo.
 */

import { expect, test, type Page } from '@playwright/test'
import {
  expectCurrentPage,
  addPage,
  createPresentation,
  enterZoneMode,
  presentedPage,
  splitSelected,
  stage,
  waitForSaved,
  watchForErrors,
  removeSlideTitle,
} from './helpers'
import { DRIVE_IDS, VIDEO_IDS, VIDEO_PLAYER_E2E_ORIGIN, VIMEO_IDS, serveVideoHost, type VideoTraffic } from './videoHost'
import { playerErrorMessage } from '../src/ui/video/playerMessages'
import { externalPlayerNoteText } from '../src/ui/video/VideoSurface'

const EXTERNAL_PLAYER_NOTE = externalPlayerNoteText(['youtube'], false)

const link = (id: string, extra = '') => `https://youtu.be/${id}${extra}`

async function fillVideoDialog(page: Page, url: string, options: { label?: string; autoplay?: boolean } = {}) {
  const dialog = page.getByTestId('video-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId('video-link-input')).toBeEditable()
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
  expect(traffic.vimeo.map((request) => request.url())).toEqual([])
  expect(traffic.drive.map((request) => request.url())).toEqual([])
  expect(traffic.hostPages).toEqual([])
}

test.describe('video i editoren', () => {
  test('ny videoslide fra filmstripen, med feil ved feltet og uten kontakt med YouTube', { tag: '@omr-media' }, async ({ page, context }) => {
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

    await expectCurrentPage(page, 'Video 3 av 3')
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
    await expectCurrentPage(page, 'av 2')

    noYouTubeContact(traffic)
    expect(guard.errors).toEqual([])
  })

  test('video i en sone: tom sone spør etter lenken, og plassholderen kan endres', { tag: '@omr-media' }, async ({ page, context }) => {
    const traffic = await serveVideoHost(context)
    await createPresentation(page, 'Videosone')

    // Avbrutt er ingen endring: sonen er like tom, og det er ingenting å angre.
    const dialog = page.getByTestId('video-dialog')
    const undoBefore = await page.getByTestId('undo').isDisabled()
    await stage(page).getByTestId('empty-zone-video').first().click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Avbryt' }).click()
    await expect(dialog).toBeHidden()
    await expect(stage(page).getByTestId('empty-zone-video')).toHaveCount(1)
    await expect(stage(page).locator('[data-content-kind="video"]')).toHaveCount(0)
    expect(await page.getByTestId('undo').isDisabled()).toBe(undoBefore)

    // Forhåndsvisningen er en avspillingsflate: en blokkert start forklares der.
    await stage(page).getByTestId('empty-zone-video').first().click()
    await dialog.getByTestId('video-link-input').fill(link(VIDEO_IDS.autoplayBlocked))
    await dialog.getByTestId('video-preview').getByTestId('video-play').click()
    await expect(dialog.getByTestId('video-preview-notice')).toContainText('Nettleseren stoppet automatisk avspilling')
    await dialog.getByRole('button', { name: 'Avbryt' }).click()
    await expect(stage(page).getByTestId('empty-zone-video')).toHaveCount(1)

    // Lagret er én endring, og angre gir den tomme sonen tilbake.
    await stage(page).getByTestId('empty-zone-video').first().click()
    await fillVideoDialog(page, link(VIDEO_IDS.playable), { label: 'Sonevideo' })
    await expect(stage(page).getByTestId('video-placeholder')).toContainText('Sonevideo')
    await page.keyboard.press('Control+z')
    await expect(stage(page).getByTestId('empty-zone-video')).toHaveCount(1)
    await expect(stage(page).locator('[data-content-kind="video"]')).toHaveCount(0)
    await page.keyboard.press('Control+Shift+z')
    const zone = stage(page).getByTestId('video-placeholder')
    await expect(zone).toContainText('Sonevideo')
    await expect(stage(page).locator('iframe')).toHaveCount(0)

    await stage(page).getByTestId('video-edit').click()
    await expect(dialog.getByTestId('video-label-input')).toHaveValue('Sonevideo')
    await dialog.getByTestId('video-label-input').fill('Ny etikett')
    await dialog.getByTestId('video-submit').click()
    await expect(zone).toContainText('Ny etikett')

    // Bare forhåndsvisningen seeren selv startet, kontaktet verten og YouTube.
    expect(traffic.hostPages).toHaveLength(1)
    expect(traffic.youtube.map((request) => request.url())).toEqual(['https://www.youtube.com/iframe_api'])
  })
})

test.describe('video i presentasjonen', () => {
  test('spilles bare etter et trykk, i en ramme uten avsender, og stanses ved sidebytte', { tag: ['@pr', '@omr-media'] }, async ({ page, context }) => {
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
    await expect(view.getByTestId('video-message')).toHaveText(playerErrorMessage('embed-blocked', 'youtube'))
    await expect(view.locator('iframe')).toHaveCount(0)
    await expect(view.getByTestId('video-open-source')).toHaveAttribute('rel', 'noopener noreferrer')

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

test.describe('flere videoer på en side', () => {
  /*
   * Side 2: en smal sone (A, merket, nekter programstyrt start) og en bred (B,
   * merket). Side 3: to like soner (X merket, Y ikke). Side 4: en videoslide.
   */
  async function deckWithZones(page: Page): Promise<void> {
    await createPresentation(page, 'Flere videoer')
    await enterZoneMode(page)
    await splitSelected(page, [1, 4], 'x')
    await page.getByTestId('mode-content').click()
    await stage(page).getByTestId('empty-zone-video').first().click()
    await fillVideoDialog(page, link(VIDEO_IDS.autoplayBlocked), { label: 'Smal A', autoplay: true })
    await stage(page).getByTestId('empty-zone-video').first().click()
    await fillVideoDialog(page, link(VIDEO_IDS.playable), { label: 'Bred B', autoplay: true })

    await page.getByTestId('add-slide').click()
    await removeSlideTitle(page)
    await enterZoneMode(page)
    await splitSelected(page, [1, 1], 'x')
    await page.getByTestId('mode-content').click()
    await stage(page).getByTestId('empty-zone-video').first().click()
    await fillVideoDialog(page, link(VIDEO_IDS.playable), { label: 'Merket X', autoplay: true })
    await stage(page).getByTestId('empty-zone-video').first().click()
    await fillVideoDialog(page, link(VIDEO_IDS.playable), { label: 'Vanlig Y' })

    await addVideoSlide(page, link(VIDEO_IDS.playable), { label: 'Hel side' })
    await waitForSaved(page)
  }

  // I sonetreets rekkefølge: A og B på side 2, X og Y på side 3. (En spillende
  // video har ingen etikett å finne den på, bare rammen.)
  const ORDER: Record<string, number> = { 'Smal A': 0, 'Bred B': 1, 'Merket X': 0, 'Vanlig Y': 1 }
  const surfaceOf = (page: Page, label: string) =>
    page.getByTestId('present-view').getByTestId('video-surface').nth(ORDER[label])

  test('små soner betjenes utenfor sonen, og høyst én video starter av seg selv', { tag: '@omr-media' }, async ({ page, context }) => {
    const guard = watchForErrors(page)
    await serveVideoHost(context)
    await deckWithZones(page)

    // Med god plass står knappene i den smale sonen, hele og innenfor den.
    await page.getByTestId('filmstrip-thumb').nth(1).click()
    await page.getByTestId('present').click()
    const view = page.getByTestId('present-view')
    await expect(view).toBeVisible()
    const narrow = surfaceOf(page, 'Smal A')
    const zoneBox = (await narrow.boundingBox())!
    // Liten på skjermen, men med plass: hva «Spill av» laster, står synlig i sonen før første trykk.
    await expect(narrow).toHaveAttribute('data-compact', '')
    const note = narrow.locator('.video-placeholder__note')
    await expect(note).toBeVisible()
    await expect(note).toContainText(EXTERNAL_PLAYER_NOTE)
    for (const action of [narrow.getByTestId('video-play'), narrow.getByTestId('video-open-source'), note]) {
      await expect(action).toBeVisible()
      const box = (await action.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(30)
      expect(box.x).toBeGreaterThanOrEqual(zoneBox.x - 1)
      expect(box.x + box.width).toBeLessThanOrEqual(zoneBox.x + zoneBox.width + 1)
      expect(box.y + box.height).toBeLessThanOrEqual(zoneBox.y + zoneBox.height + 1)
    }
    await expect(view.locator('iframe')).toHaveCount(0)

    // Side 3 før tillatelse: et trykk på Y starter bare Y, ikke den merkede X.
    await page.getByTestId('present-next').click()
    expect((await presentedPage(page)).index).toBe(3)
    await surfaceOf(page, 'Vanlig Y').getByTestId('video-play').click()
    await expect(surfaceOf(page, 'Vanlig Y').getByTestId('video-player-frame')).toHaveAttribute('data-state', 'playing')
    await page.waitForTimeout(300)
    await expect(view.locator('iframe')).toHaveCount(1)

    // I et lite vindu er den smale sonen på side 2 for liten (se under).
    await page.setViewportSize({ width: 900, height: 700 })

    // Et nytt besøk på side 3 med tillatelse: den merkede X starter, og bare den.
    await page.getByTestId('present-next').click()
    await expect(view.locator('iframe')).toHaveCount(0)
    await page.getByTestId('present-prev').click()
    await expect(surfaceOf(page, 'Merket X').getByTestId('video-player-frame')).toHaveAttribute('data-state', 'playing')
    await page.waitForTimeout(300)
    await expect(view.locator('iframe')).toHaveCount(1)

    // Side 2: A er merket først, men har ikke plass – den første som har det, B, starter.
    await page.getByTestId('present-prev').click()
    expect((await presentedPage(page)).index).toBe(2)
    await expect(surfaceOf(page, 'Bred B').getByTestId('video-player-frame')).toHaveAttribute('data-state', 'playing')
    await expect(narrow).toHaveAttribute('data-cramped', '')
    await expect(narrow.getByRole('button')).toHaveCount(0)
    await page.waitForTimeout(300)
    await expect(view.locator('iframe')).toHaveCount(1)

    // A spilles fra knappen under sliden, på den store flaten; B stanses imens.
    const controls = page.getByTestId('present-controls')
    const playA = controls.getByTestId('present-video-play')
    await expect(playA).toHaveCount(1)
    await expect(playA).toContainText('Smal A')
    const playBox = (await playA.boundingBox())!
    expect(playBox.height).toBeGreaterThanOrEqual(30)
    await playA.click()
    const large = page.getByTestId('video-large')
    await expect(large).toBeVisible()
    await expect(surfaceOf(page, 'Bred B').getByTestId('video-player-frame')).toHaveCount(0)
    await expect(page.getByTestId('video-player-frame')).toHaveCount(1)
    // Nettleseren stoppet starten: beskjeden står på den store flaten, ikke bak den.
    await expect(large.getByTestId('video-large-notice')).toContainText('Nettleseren stoppet automatisk avspilling')
    await large.getByTestId('video-large-close').click()
    await expect(large).toHaveCount(0)

    await page.getByTestId('present-exit').click()
    await expect(view).toBeHidden()
    expect(guard.errors).toEqual([])
  })

  test('mange små videoer med lange navn: linja holder seg liten, og navigasjonen er alltid der', { tag: '@omr-media' }, async ({
    page,
    context,
  }) => {
    const guard = watchForErrors(page)
    await serveVideoHost(context)
    const COUNT = 6
    const labels = Array.from(
      { length: COUNT },
      (_, index) => `Video ${index + 1}: en svært lang tittel som aldri får plass på én linje i kontrollinja`,
    )
    await createPresentation(page, 'Mange videoer')
    await enterZoneMode(page)
    await splitSelected(page, Array.from({ length: COUNT }, () => 1), 'x')
    await page.getByTestId('mode-content').click()
    for (const label of labels) {
      await stage(page).getByTestId('empty-zone-video').first().click()
      await fillVideoDialog(page, link(VIDEO_IDS.playable), { label })
    }
    await waitForSaved(page)

    await page.getByTestId('present').click()
    const view = page.getByTestId('present-view')
    await expect(view).toBeVisible()
    // Et lavt vindu: alle sonene er for små, så alle knappene står i linja.
    const viewport = { width: 900, height: 420 }
    await page.setViewportSize(viewport)
    const controls = page.getByTestId('present-controls')
    const list = controls.getByTestId('present-videos')
    const buttons = controls.getByTestId('present-video-play')
    await expect(buttons).toHaveCount(COUNT)

    // Før første trykk: hva «Spill av» laster, står synlig i linja.
    const note = controls.getByTestId('present-video-note')
    await expect(note).toBeVisible()
    await expect(note).toContainText(EXTERNAL_PLAYER_NOTE)

    const inViewport = async (testId: string): Promise<void> => {
      const box = (await controls.getByTestId(testId).boundingBox())!
      expect(box.y, testId).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height, testId).toBeLessThanOrEqual(viewport.height + 1)
      expect(box.x + box.width, testId).toBeLessThanOrEqual(viewport.width + 1)
    }
    const listBox = (await list.boundingBox())!
    expect(listBox.height).toBeLessThanOrEqual(90)
    const barBox = (await controls.boundingBox())!
    expect(barBox.height).toBeLessThanOrEqual(viewport.height / 2)
    const slideBox = (await view.locator('.present__slide').boundingBox())!
    expect(slideBox.height).toBeGreaterThan(100)

    for (let index = 0; index < COUNT; index += 1) {
      for (const testId of ['present-prev', 'present-next', 'present-exit']) await inViewport(testId)
      const button = buttons.nth(index)
      await button.scrollIntoViewIfNeeded()
      await expect(button).toContainText(`Video ${index + 1}`)
      const box = (await button.boundingBox())!
      expect(box.width).toBeLessThanOrEqual(viewport.width)
      await button.click()
      const large = page.getByTestId('video-large')
      await expect(large).toBeVisible()
      await expect(large.getByTestId('video-player-frame')).toHaveAttribute('data-state', 'playing')
      await large.getByTestId('video-large-close').click()
      await expect(large).toHaveCount(0)
      await expect(page.locator('iframe')).toHaveCount(0)
    }
    // Tillatelsen er gitt: teksten har gjort jobben sin.
    await expect(note).toHaveCount(0)

    await page.getByTestId('present-exit').click()
    await expect(view).toBeHidden()
    expect(guard.errors).toEqual([])
  })
})

test.describe('Vimeo', () => {
  const vimeo = (id: string, extra = '') => `https://vimeo.com/${id}${extra}`

  test('samme dialog og avspilling: leverandøren finnes fra lenken, og delingsnøkkelen følger med', { tag: '@omr-media' }, async ({ page, context }) => {
    const guard = watchForErrors(page)
    const traffic = await serveVideoHost(context)
    await createPresentation(page, 'Vimeo')

    // Dialogen er den samme: tiden fra lenken fylles inn, og Vimeo nevnes.
    await addPage(page, 'video')
    const dialog = page.getByTestId('video-dialog')
    await dialog.getByTestId('video-link-input').fill(vimeo(`${VIMEO_IDS.playable}/${VIMEO_IDS.hash}`, '#t=30'))
    await expect(dialog.getByTestId('video-link-error')).toHaveCount(0)
    await expect(dialog.getByTestId('video-start-input')).toHaveValue('0:30')
    await expect(dialog.getByTestId('video-label-input')).toHaveAttribute('placeholder', 'Vimeo-video')
    // En unotert video: forfatteren får vite at nøkkelen følger med presentasjonen.
    await expect(dialog.getByTestId('video-access-key-note')).toContainText('Delingsnøkkelen i lenken lagres i presentasjonen')
    await expect(dialog).toContainText('«Spill av» på en video fra Vimeo')
    await dialog.getByTestId('video-end-input').fill('1:30')
    await expect(dialog).toContainText('også om seeren spoler forbi den')
    await dialog.getByTestId('video-muted-input').check()
    await dialog.getByTestId('video-submit').click()
    await expect(dialog).toBeHidden()
    await expect(stage(page).getByTestId('video-placeholder')).toContainText('Vimeo-video')
    await expect(stage(page).getByTestId('video-placeholder')).toContainText('Vimeo')
    await expect(page.getByTestId('video-details')).toContainText('Unotert video')
    await expect(page.getByTestId('video-inspector-open')).toHaveAttribute(
      'href',
      `https://vimeo.com/${VIMEO_IDS.playable}/${VIMEO_IDS.hash}#t=30s`,
    )

    // Ved endring vises den rene lenken, med nøkkelen.
    await page.getByTestId('video-inspector-edit').click()
    await expect(dialog.getByTestId('video-link-input')).toHaveValue(`https://vimeo.com/${VIMEO_IDS.playable}/${VIMEO_IDS.hash}`)
    await dialog.getByRole('button', { name: 'Avbryt' }).click()

    await addVideoSlide(page, link(VIDEO_IDS.playable), { label: 'YouTube etterpå', autoplay: true })
    await addVideoSlide(page, vimeo(VIMEO_IDS.embedDenied), { label: 'Sperret' })
    await waitForSaved(page)
    noYouTubeContact(traffic)

    await page.getByTestId('filmstrip-thumb').nth(2).click()
    await page.getByTestId('present').click()
    const view = page.getByTestId('present-view')
    await expect(view).toBeVisible()
    await expect(view.getByTestId('video-placeholder')).toContainText('Avspilling laster Vimeo-spilleren fra Vimeo.')
    await expect(view.locator('iframe')).toHaveCount(0)
    noYouTubeContact(traffic)

    await view.getByTestId('video-play').click()
    const frame = view.getByTestId('video-player-frame')
    await expect(frame).toHaveAttribute('data-state', 'playing')
    const player = page.frameLocator('[data-testid="video-player-frame"]').locator('[data-fake-vimeo]')
    const options = JSON.parse((await player.getAttribute('data-options')) ?? '{}')
    expect(options).toEqual({
      url: `https://player.vimeo.com/video/${VIMEO_IDS.playable}?h=${VIMEO_IDS.hash}`,
      dnt: true,
      playsinline: true,
      autoplay: false,
      muted: true,
      start_time: 30,
    })
    // SDK-ens vei: skriptet, oppslaget i oEmbed og spillerens egen ramme – med
    // nøkkelen, under vertens CSP og med bare vertens origin som avsender.
    await expect(player.frameLocator('[data-fake-vimeo-frame]').locator('body')).toContainText('Falsk Vimeo-spiller')
    expect(traffic.youtube).toEqual([])
    const unlisted = encodeURIComponent(`https://player.vimeo.com/video/${VIMEO_IDS.playable}?h=${VIMEO_IDS.hash}`)
    expect(traffic.vimeo.map((request) => request.url())).toEqual([
      'https://player.vimeo.com/api/player.js',
      `https://vimeo.com/api/oembed.json?url=${unlisted}&dnt=1`,
      `https://player.vimeo.com/video/${VIMEO_IDS.playable}?h=${VIMEO_IDS.hash}&dnt=1`,
    ])
    for (const request of traffic.vimeo) expect(request.headers()['referer']).toBe(`${VIDEO_PLAYER_E2E_ORIGIN}/`)
    expect(traffic.hostPages.map((request) => request.headers()['referer'] ?? null)).toEqual([null])

    // Neste side er YouTube, satt til å starte selv: tillatelsen for Vimeo gjelder ikke der.
    await page.getByTestId('present-next').click()
    await expect(view.getByTestId('video-placeholder')).toBeVisible()
    await expect(view.locator('iframe')).toHaveCount(0)
    await expect(view.getByTestId('video-placeholder')).toContainText(externalPlayerNoteText(['youtube'], true))
    await expect(view.getByTestId('video-open-source')).toContainText('Åpne i YouTube')
    expect(traffic.youtube).toEqual([])

    // En Vimeo-video som ikke kan bygges inn her, forklares med Vimeos navn.
    await page.getByTestId('present-next').click()
    await view.getByTestId('video-play').click()
    await expect(view.getByTestId('video-message')).toHaveText(playerErrorMessage('embed-blocked', 'vimeo'))
    await expect(view.locator('iframe')).toHaveCount(0)
    const open = view.getByTestId('video-open-source')
    await expect(open).toContainText('Åpne i Vimeo')
    await expect(open).toHaveAttribute('href', `https://vimeo.com/${VIMEO_IDS.embedDenied}`)
    await expect(open).toHaveAttribute('rel', 'noopener noreferrer')

    await page.getByTestId('present-exit').click()
    await expect(view).toBeHidden()
    // Nettleseren logger selv oEmbed-svaret 403 for videoen som ikke kan bygges
    // inn, slik den ville gjort mot ekte Vimeo. Ingenting annet.
    expect(guard.errors).toEqual(['console: Failed to load resource: the server responded with a status of 403 (Forbidden)'])
  })
})

test.describe('Google Drive', () => {
  const fileUrl = (action: 'view' | 'preview') =>
    `https://drive.google.com/file/d/${DRIVE_IDS.playable}/${action}?resourcekey=${DRIVE_IDS.resourceKey}`

  test('Drives egen spiller: ingen valg Slaids ikke kan håndheve, ingen avsender, og borte når fanen skjules', { tag: '@omr-media' }, async ({ page, context }) => {
    const guard = watchForErrors(page)
    const traffic = await serveVideoHost(context)
    await createPresentation(page, 'Drive')

    // Valgene for en YouTube-video forsvinner når lenken byttes til Drive, og gjelder ikke.
    await addPage(page, 'video')
    const dialog = page.getByTestId('video-dialog')
    await dialog.getByTestId('video-link-input').fill(link(VIDEO_IDS.playable, '?t=30'))
    await dialog.getByTestId('video-autoplay-input').check()
    await dialog.getByTestId('video-link-input').fill(`${fileUrl('view')}&usp=sharing`)
    await expect(dialog.getByTestId('video-link-error')).toHaveCount(0)
    await expect(dialog.getByTestId('video-start-input')).toHaveCount(0)
    await expect(dialog.getByTestId('video-autoplay-input')).toHaveCount(0)
    await expect(dialog.getByTestId('video-fixed-playback-note')).toContainText('kan ikke velges for Google Drive')
    await expect(dialog).toContainText('«Alle med linken»')
    await expect(dialog.getByTestId('video-access-key-note')).toContainText('Lenken, med delingsnøkkelen, lagres i presentasjonen')
    await expect(dialog.getByTestId('video-label-input')).toHaveAttribute('placeholder', 'Google Drive-video')
    // Forhåndsvisningen i dialogen er stor nok til Drives spiller.
    const preview = await dialog.getByTestId('video-preview').boundingBox()
    expect(preview!.height).toBeGreaterThanOrEqual(300)
    await dialog.getByTestId('video-submit').click()
    await expect(dialog).toBeHidden()
    await expect(stage(page).getByTestId('video-placeholder')).toContainText('Google Drive-video')
    await expect(page.getByTestId('video-inspector-open')).toHaveAttribute('href', fileUrl('view'))
    await expect(page.getByTestId('video-details')).not.toContainText('Starter automatisk')
    await waitForSaved(page)
    noYouTubeContact(traffic)

    await page.getByTestId('filmstrip-thumb').nth(2).click()
    await page.getByTestId('present').click()
    const view = page.getByTestId('present-view')
    await expect(view).toBeVisible()
    await expect(view.getByTestId('video-placeholder')).toContainText(externalPlayerNoteText(['google-drive'], false))
    await expect(view.locator('iframe')).toHaveCount(0)
    noYouTubeContact(traffic)

    // «Spill av» rammer inn Drives egen spiller, rett fra Drive, uten avsender.
    await view.getByTestId('video-play').click()
    const frame = view.getByTestId('video-player-frame')
    await expect(frame).toHaveAttribute('src', fileUrl('preview'))
    await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin')
    await expect(frame).toHaveAttribute('allow', 'fullscreen')
    await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
    await expect(page.frameLocator('[data-testid="video-player-frame"]').locator('body')).toContainText('Falsk Drive-spiller')
    expect(traffic.drive.map((request) => request.url())).toEqual([fileUrl('preview')])
    expect(traffic.drive.map((request) => request.headers()['referer'] ?? null)).toEqual([null])
    expect(traffic.youtube).toEqual([])
    expect(traffic.hostPages).toEqual([])

    // Slaids kan ikke pause Drive: en skjult fane fjerner rammen.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect(view.locator('iframe')).toHaveCount(0)
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect(view.getByTestId('video-placeholder')).toBeVisible()
    await expect(view.getByTestId('video-open-source')).toHaveAttribute('href', fileUrl('view'))

    // Og når sliden forlates.
    await view.getByTestId('video-play').click()
    await expect(view.getByTestId('video-player-frame')).toHaveCount(1)
    await page.getByTestId('present-prev').click()
    await expect(page.locator('iframe')).toHaveCount(0)

    // Kontrollene skjules av seg selv på en side uten video; Escape avslutter.
    await page.keyboard.press('Escape')
    await expect(view).toBeHidden()
    expect(guard.errors).toEqual([])
  })

  test('en feilside fra Drive i rammen: reserveveien under spilleren virker uten sidebytte', { tag: '@omr-media' }, async ({ page, context }) => {
    const guard = watchForErrors(page)
    const traffic = await serveVideoHost(context)
    await createPresentation(page, 'Drive med feil')
    await addVideoSlide(page, `https://drive.google.com/file/d/${DRIVE_IDS.blocked}/view`, { label: 'Sperret' })
    await waitForSaved(page)
    await page.getByTestId('filmstrip-thumb').nth(2).click()
    await page.getByTestId('present').click()
    const view = page.getByTestId('present-view')
    await view.getByTestId('video-play').click()

    // Drive viser sin feilside i rammen og sier ingenting til Slaids.
    await expect(page.frameLocator('[data-testid="video-player-frame"]').locator('body')).toContainText('Du trenger tilgang')
    const frameBox = await view.getByTestId('video-player-frame').boundingBox()
    expect(frameBox!.width).toBeGreaterThanOrEqual(320)
    expect(frameBox!.height).toBeGreaterThanOrEqual(300)
    // Linjen står under rammen, ikke oppå den.
    const bar = view.locator('.video-drive__bar')
    const barBox = await bar.boundingBox()
    expect(barBox!.y).toBeGreaterThanOrEqual(frameBox!.y + frameBox!.height - 1)
    await expect(bar.getByTestId('video-drive-open')).toHaveAttribute(
      'href',
      `https://drive.google.com/file/d/${DRIVE_IDS.blocked}/view`,
    )
    await expect(bar.getByTestId('video-drive-open')).toHaveAttribute('rel', 'noopener noreferrer')

    // «Lukk spilleren»: rammen er borte, plassholderen er tilbake, og det er fortsatt samme side.
    const pageBefore = (await presentedPage(page)).index
    await bar.getByTestId('video-drive-close').click()
    await expect(view.locator('iframe')).toHaveCount(0)
    await expect(view.getByTestId('video-placeholder')).toBeVisible()
    await expect(view.getByTestId('video-open-source')).toContainText('Åpne i Google Drive')
    expect((await presentedPage(page)).index).toBe(pageBefore)
    expect(traffic.drive).toHaveLength(1)

    await page.keyboard.press('Escape')
    await expect(view).toBeHidden()
    expect(guard.errors).toEqual([])
  })
})
