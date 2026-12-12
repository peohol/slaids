/**
 * Ubrukte filer, i en ekte nettleser: filoversikten under «Presentasjon → Filer …»
 * og valget «Slett ubrukte bilder» i bildeoptimaliseringen.
 *
 * Enhetstestene dekker regelen og serverens nye kontroll. Her kontrolleres at
 * en fjernet logo vises som ubrukt mens et bilde i sandkassen ikke gjør det,
 * at bekreftelsen viser det som faktisk slettes, at lageret og oversikten
 * stemmer etterpå – og at slidene ser ut som før.
 */

import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import {
  chooseFromToolbarMenu,
  closeTheme,
  createPresentation,
  enterContentMode,
  enterZoneMode,
  openTheme,
  splitSelected,
  stage,
  waitForSaved,
  watchForErrors,
  zoneRects,
} from './helpers'

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><rect width="300" height="100" rx="16" fill="#1f6feb"/></svg>`

/**
 * Et bilde: forskjellige farger gir forskjellige filer. Ensfarget er det lite;
 * med støy er det stort nok til at optimaliseringen har noe å gjøre.
 */
async function picture(page: Page, color: string, width = 400, height = 300, noise = false): Promise<Buffer> {
  const dataUrl = await page.evaluate(
    ([fill, w, h, noisy]) => {
      const canvas = document.createElement('canvas')
      canvas.width = Number(w)
      canvas.height = Number(h)
      const context = canvas.getContext('2d')!
      context.fillStyle = String(fill)
      context.fillRect(0, 0, canvas.width, canvas.height)
      if (noisy) {
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
        for (let i = 0; i < pixels.data.length; i += 4) pixels.data[i] = Math.floor(Math.random() * 256)
        context.putImageData(pixels, 0, 0)
      }
      return canvas.toDataURL('image/png')
    },
    [color, width, height, noise] as const,
  )
  return Buffer.from(dataUrl.split(',')[1], 'base64')
}

async function fillZone(page: Page, zoneId: string, name: string, bytes: Buffer): Promise<void> {
  await stage(page).locator(`.slide-zone[data-node-id="${zoneId}"] [data-testid="empty-zone-image"]`).click()
  await expect(page.getByTestId('image-modal')).toBeVisible()
  await page.getByTestId('image-input').setInputFiles({ name, mimeType: 'image/png', buffer: bytes })
  await expect(page.getByTestId('image-modal')).toBeHidden()
}

/** Filene nettleserens eget lager har, rett fra IndexedDB. */
async function storedFiles(page: Page): Promise<{ id: string; name: string; size: number }[]> {
  return page.evaluate(async () => {
    const open = indexedDB.open('slaids')
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const rows = await new Promise<{ id: string; name: string; blob: Blob }[]>((resolve, reject) => {
      const request = database.transaction('assets').objectStore('assets').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    database.close()
    return rows.map((row) => ({ id: row.id, name: row.name, size: row.blob.size }))
  })
}

const DECK_TITLE = 'Ubrukte filer'

/**
 * Alt i det lagrede dokumentet som vises – slidene, temaet og sandkassen – for
 * presentasjonen testen laget. Dokumentet ligger i radens `data`
 * (`PresentationRecord`); en tom eller manglende verdi er en feil, ikke en likhet.
 */
async function storedLook(page: Page): Promise<string> {
  return page.evaluate(async (title) => {
    const open = indexedDB.open('slaids')
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const rows = await new Promise<{ title: string; data: { slides?: unknown[]; theme?: unknown; sandbox?: unknown } }[]>(
      (resolve, reject) => {
        const request = database.transaction('presentations').objectStore('presentations').getAll()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      },
    )
    database.close()
    const decks = rows.filter((row) => row.title === title)
    if (decks.length !== 1) throw new Error(`Fant ${decks.length} presentasjoner med tittelen «${title}».`)
    const { slides, theme, sandbox } = decks[0].data
    if (!Array.isArray(slides) || slides.length === 0 || !theme || !Array.isArray(sandbox) || sandbox.length === 0) {
      throw new Error('Det lagrede dokumentet mangler slider, tema eller sandkasse.')
    }
    return JSON.stringify([slides, theme, sandbox])
  }, DECK_TITLE)
}

/** Bildet på stagen er tegnet, fra en fil som finnes. */
async function stageImageWidth(page: Page): Promise<number> {
  const image = stage(page).locator('.image-panel__img')
  await expect(image).toHaveJSProperty('complete', true)
  return image.evaluate((element: HTMLImageElement) => element.naturalWidth)
}

/**
 * Ett bilde i bruk, ett parkert i sandkassen og en logo som er fjernet igjen.
 * `large` gir bildet i bruk noe optimaliseringen kan gjøre mindre.
 */
async function deckWithUnusedLogo(page: Page, options: { large?: boolean } = {}): Promise<void> {
  await createPresentation(page, DECK_TITLE)
  await enterZoneMode(page)
  await splitSelected(page, [1, 1], 'x')
  await enterContentMode(page)
  const zones = await zoneRects(page)
  const used = options.large ? await picture(page, '#c0392b', 2400, 1800, true) : await picture(page, '#c0392b')
  await fillZone(page, zones[0].id, 'brukt.png', used)
  await fillZone(page, zones[1].id, 'sandkasse.png', await picture(page, '#27ae60'))

  // Det andre bildet parkeres i sandkassen, og den tomme sonen slettes.
  await enterZoneMode(page)
  await stage(page).locator(`.slide-zone[data-node-id="${zones[1].id}"]`).click()
  await page.keyboard.press('Control+Alt+m')
  await expect(page.getByTestId('sandbox-item')).toHaveCount(1)
  // Sandkassevinduet åpner seg når noe parkeres; det lukkes igjen så det ikke
  // ligger over temaflaten.
  await page.keyboard.press('Control+Alt+k')
  await expect(page.getByTestId('sandbox-window')).toBeHidden()
  await page.getByTestId('inspector-action-delete').click()
  await enterContentMode(page)

  await openTheme(page, 'logo')
  await page.getByTestId('theme-logo-file').setInputFiles({
    name: 'logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(LOGO_SVG),
  })
  await expect(page.getByTestId('theme-logo-thumb').locator('img')).toBeVisible()
  await page.getByTestId('theme-logo-remove').click()
  await expect(page.getByTestId('theme-logo-thumb')).toHaveCount(0)
  await closeTheme(page)
  await waitForSaved(page)
}

test.describe('ubrukte filer', () => {
  test('filoversikten viser og sletter bare den fjernede logoen, og sliden er uendret', { tag: ['@omr-media', '@omr-bibliotek'] }, async ({ page }) => {
    const guard = watchForErrors(page)
    await deckWithUnusedLogo(page)
    expect(await storedFiles(page)).toHaveLength(3)
    const lookBefore = await storedLook(page)
    expect(await stageImageWidth(page)).toBe(400)

    await chooseFromToolbarMenu(page, 'presentation', 'open-files')
    const modal = page.getByTestId('files-modal')
    await expect(modal).toBeVisible()
    await expect(page.getByTestId('files-item')).toHaveCount(3)
    const unused = page.locator('[data-testid="files-item"][data-unused]')
    await expect(unused).toHaveCount(1)
    await expect(unused).toContainText('logo.svg')
    await expect(unused).toContainText('Ikke i bruk')

    // Filteret viser bare den ubrukte.
    await page.getByTestId('files-only-unused').check()
    await expect(page.getByTestId('files-item')).toHaveCount(1)

    // Bekreftelsen viser nøyaktig det som slettes, og sier at det ikke kan angres.
    await page.getByTestId('files-delete-unused').click()
    await expect(page.getByTestId('unused-files-list').locator('li')).toHaveCount(1)
    await expect(page.getByTestId('unused-files-list')).toContainText('logo.svg')
    await expect(page.getByTestId('unused-files-warning')).toContainText('kan ikke angres')
    const freed = await page.getByTestId('files-confirm-freed').textContent()

    await page.getByTestId('files-confirm-delete').click()
    await expect(page.getByTestId('files-outcome')).toContainText('1 ubrukt fil ble slettet')
    await expect(page.getByTestId('files-outcome')).toContainText(`${freed} ble frigjort`)
    await expect(page.getByTestId('files-unused')).toHaveText('0 B')
    await expect(page.getByTestId('files-delete-unused')).toHaveCount(0)
    await page.getByTestId('files-only-unused').uncheck()
    await expect(page.getByTestId('files-item')).toHaveCount(2)
    await page.getByTestId('files-close').click()

    await waitForSaved(page)
    expect(await storedFiles(page)).toHaveLength(2)
    // Slidene, temaet og sandkassen er nøyaktig som før, og bildet tegnes fortsatt.
    expect(await storedLook(page)).toBe(lookBefore)
    expect(await stageImageWidth(page)).toBe(400)
    // Sandkassen har fortsatt bildet sitt.
    await chooseFromToolbarMenu(page, 'tools', 'open-sandbox')
    await expect(page.getByTestId('sandbox-item').locator('img')).toHaveCount(1)
    await expect(page.getByTestId('sandbox-item').locator('img')).toHaveJSProperty('complete', true)
    expect(await page.getByTestId('sandbox-item').locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)

    await page.reload()
    await expect(page.getByTestId('editor')).toBeVisible()
    await chooseFromToolbarMenu(page, 'presentation', 'open-files')
    await expect(page.getByTestId('files-item')).toHaveCount(2)
    await expect(page.getByTestId('files-delete-unused')).toHaveCount(0)
    expect(guard.errors).toEqual([])
  })

  test('bildeoptimaliseringen sletter ubrukte bilder bare når det er krysset av', { tag: '@omr-bibliotek' }, async ({ page }) => {
    const guard = watchForErrors(page)
    await deckWithUnusedLogo(page)

    await chooseFromToolbarMenu(page, 'presentation', 'optimize-images')
    await expect(page.getByTestId('optimize-choices')).toBeVisible()
    // Optimaliseringen er valgt fra start, slettingen er ikke det.
    const remove = page.getByTestId('optimize-choice-delete')
    await expect(remove).not.toBeChecked()
    await expect(page.getByTestId('optimize-total-delete')).toHaveAttribute('data-chosen', 'false')

    await remove.check()
    await expect(page.getByTestId('optimize-total-delete')).toHaveAttribute('data-chosen', 'true')
    await expect(page.getByTestId('unused-files-warning')).toBeVisible()
    await expect(page.getByTestId('optimize-confirm')).toContainText(/slett/i)
    await page.getByTestId('optimize-confirm').click()
    await expect(page.getByTestId('optimize-done')).toBeVisible()
    await expect(page.getByTestId('unused-files-result')).toContainText('1 ubrukt fil ble slettet')
    await expect(page.getByTestId('optimize-total-size')).toContainText('Presentasjonen er nå')
    await page.getByTestId('optimize-close').click()

    await waitForSaved(page)
    expect(await storedFiles(page)).toHaveLength(2)
    await chooseFromToolbarMenu(page, 'presentation', 'open-files')
    await expect(page.locator('[data-testid="files-item"][data-unused]')).toHaveCount(0)
    expect(guard.errors).toEqual([])
  })

  test('en gjennomført optimalisering uten avkrysset sletting beholder den ubrukte filen', { tag: '@omr-bibliotek' }, async ({ page }) => {
    const guard = watchForErrors(page)
    await deckWithUnusedLogo(page, { large: true })
    const before = await storedFiles(page)
    expect(before).toHaveLength(3)
    const lookBefore = await storedLook(page)

    await chooseFromToolbarMenu(page, 'presentation', 'optimize-images')
    await expect(page.getByTestId('optimize-choices')).toBeVisible()
    await expect(page.getByTestId('optimize-choice-optimize')).toBeChecked()
    await expect(page.getByTestId('optimize-choice-delete')).not.toBeChecked()
    await expect(page.getByTestId('optimize-confirm')).toBeEnabled()
    await expect(page.getByTestId('optimize-confirm')).not.toContainText(/slett/i)
    await page.getByTestId('optimize-confirm').click()
    await expect(page.getByTestId('optimize-done')).toBeVisible()
    await expect(page.getByTestId('unused-files-result')).toHaveCount(0)
    await expect(page.getByTestId('optimize-result')).toContainText(/Lagringen bruker .* mindre plass/)
    await page.getByTestId('optimize-close').click()
    await waitForSaved(page)

    // Bildene i bruk er byttet ut med mindre filer; den ubrukte logoen står urørt.
    const after = await storedFiles(page)
    expect(after).toHaveLength(3)
    const logo = before.find((file) => file.name === 'logo.svg')
    expect(logo).toBeDefined()
    expect(after).toContainEqual(logo)
    const used = before.find((file) => file.name === 'brukt.png')!
    expect(after.some((file) => file.id === used.id)).toBe(false)
    expect(await storedLook(page)).not.toBe(lookBefore)
    await chooseFromToolbarMenu(page, 'presentation', 'open-files')
    const unused = page.locator('[data-testid="files-item"][data-unused]')
    await expect(unused).toHaveCount(1)
    await expect(unused).toContainText('logo.svg')
    expect(guard.errors).toEqual([])
  })
})
