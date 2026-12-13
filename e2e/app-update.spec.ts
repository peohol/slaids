/**
 * En fane som står åpen over en ny utrulling (sak #261).
 *
 * Testappen er et ekte bygg med versjonsmerke. «Ny utrulling» etterlignes ved
 * at `version.json` svarer en annen versjon, og ved at filene fanen henter ved
 * behov svarer 404, slik Vercel gjør for gamle filnavn.
 */

import { expect, test, type Page } from './fixtures'
import { addPage, backToLibrary, choosePresentationAction, createPresentation, toast, waitForSaved } from './helpers'

async function deployNewVersion(page: Page): Promise<void> {
  await page.route('**/version.json', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 'ny-utrulling' }) }),
  )
}

async function focusTab(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

test.describe('ny versjon av Slaids mens fanen er åpen', () => {
  test('bygget sier hvilken versjon fanen kjører, og fanen sier ingenting når den er den nyeste', { tag: ['@pr', '@omr-bibliotek'] }, async ({ page }) => {
    await page.goto('/')
    const meta = await page.locator('meta[name="slaids-version"]').getAttribute('content')
    expect(meta).toMatch(/^[0-9a-f]{16}$/)
    const deployed = await page.evaluate(async () => (await fetch('/version.json', { cache: 'no-store' })).json())
    expect(deployed).toEqual({ version: meta })

    const checked = page.waitForResponse('**/version.json')
    await focusTab(page)
    await (await checked).finished()
    // Svaret er lest; vent til appen har behandlet det og tegnet en gang til.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0))))
    await expect(page.getByTestId('update-notice')).toHaveCount(0)
  })

  test('tilbyr å laste inn på nytt når alt er lagret, og det åpne dekket kommer tilbake', { tag: ['@pr', '@omr-redigering'] }, async ({ page }) => {
    await createPresentation(page, 'Over utrullingen')
    await addPage(page, 'slide')
    await waitForSaved(page)
    const pages = await page.getByTestId('filmstrip-item').count()
    await deployNewVersion(page)
    await focusTab(page)

    const notice = page.getByTestId('update-notice')
    await expect(notice).toContainText('Slaids er oppdatert.')
    await expect(notice).toContainText('Alt er lagret.')
    const reloaded = page.waitForEvent('load')
    await notice.getByRole('button', { name: 'Last inn på nytt' }).click()
    await reloaded

    // Dekket åpnes igjen med den nye siden, så ingenting gikk tapt.
    await expect(page.getByTestId('editor')).toBeVisible()
    await expect(page.getByTestId('filmstrip-item')).toHaveCount(pages)
  })

  test('en funksjon som ikke kan hentes etter utrullingen, gir en forståelig melding', { tag: ['@pr', '@omr-eksport'] }, async ({ page }) => {
    await createPresentation(page, 'Gammel fane')
    await backToLibrary(page)
    await deployNewVersion(page)
    await page.route(/\/assets\/(serverPdf|presentationPdf)-[^/]+\.js$/, (route) =>
      route.fulfill({ status: 404, contentType: 'text/plain', body: 'The page could not be found' }),
    )

    await choosePresentationAction(page, 'export-presentation-pdf')
    await expect(toast(page, 'Slaids er oppdatert siden siden ble åpnet.')).toBeVisible()
    await expect(page.getByTestId('toast').filter({ hasText: 'dynamically imported module' })).toHaveCount(0)
    await expect(page.getByTestId('update-notice').getByRole('button', { name: 'Last inn på nytt' })).toBeVisible()
  })
})
