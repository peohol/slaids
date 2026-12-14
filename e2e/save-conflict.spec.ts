/**
 * Lagringskonflikt: samme presentasjon åpen i to faner (sak #259).
 *
 * Den andre fanen som lagrer, skal ikke skrive over den første, ikke prøve
 * igjen og igjen, og ikke bli stående i en editor som ikke kan lagre. Den får
 * et valg, og ingen av versjonene går tapt. To faner i samme nettleserkontekst
 * deler IndexedDB, så de leser og skriver den samme presentasjonen, slik en
 * annen enhet eller en agent gjør mot Supabase.
 */

import { expect, test, type Page } from './fixtures'
import { backToLibrary, createPresentation, expectCurrentPage, watchForErrors } from './helpers'

async function rename(page: Page, title: string): Promise<void> {
  await page.getByTestId('presentation-title').click()
  await page.getByTestId('rename-presentation-input').fill(title)
  await page.getByTestId('rename-presentation-confirm').click()
}

/** To faner med samme presentasjon åpen; den første har lagret en endring etter at den andre leste. */
async function twoTabsWithConflict(page: Page, beforeConflict?: (other: Page) => Promise<void>): Promise<Page> {
  await createPresentation(page, 'Felles')
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved')
  // Biblioteket husker presentasjonen som sist var åpen, så den andre fanen
  // åpner den samme.
  const other = await page.context().newPage()
  await other.goto('/')
  await expect(other.getByTestId('presentation-title')).toHaveText('Felles')

  await rename(page, 'Fra fane A')
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-state', 'saved')

  await beforeConflict?.(other)
  await rename(other, 'Fra fane B')
  return other
}

test.describe('lagringskonflikt', () => {
  test('beholder egne endringer som en kopi uten å skrive over den andre', { tag: ['@pr', '@omr-bibliotek'] }, async ({ page }) => {
    const guard = watchForErrors(page)
    const other = await twoTabsWithConflict(page)

    const dialog = other.getByTestId('save-conflict-dialog')
    await expect(dialog).toBeVisible()
    await expect(other.getByTestId('save-status')).toHaveAttribute('data-state', 'conflict')
    await expect(other.getByTestId('save-status')).toHaveText('Endret et annet sted')
    // «Ikke nå» utsetter valget: ingenting lagres i mellomtiden, statusen står,
    // og «Tilbake» gir valget igjen i stedet for å gå ut.
    await other.getByTestId('save-conflict-dismiss').click()
    await expect(dialog).toHaveCount(0)
    await rename(other, 'B, rettet')
    await expect(other.getByTestId('save-status')).toHaveAttribute('data-state', 'conflict')
    await other.getByTestId('back-to-library').click()
    await expect(dialog).toBeVisible()
    await expect(other.getByTestId('editor')).toBeVisible()

    await other.getByTestId('save-conflict-keep-copy').click()
    await expect(dialog).toHaveCount(0)
    // Kopien er åpen, med alle fane B sine endringer (også de etter «Ikke nå»),
    // og den lagres som vanlig.
    await expect(other.getByTestId('presentation-title')).toHaveText('B, rettet (kopi)')
    await expect(other.getByTestId('save-status')).toHaveAttribute('data-state', 'saved')
    await rename(other, 'Kopi videre')
    await expect(other.getByTestId('save-status')).toHaveAttribute('data-state', 'saved')

    // Begge versjonene står i biblioteket.
    await backToLibrary(other)
    await expect(other.getByTestId('presentation-card')).toHaveCount(2)
    await expect(other.getByTestId('presentation-grid')).toContainText('Fra fane A')
    await expect(other.getByTestId('presentation-grid')).toContainText('Kopi videre')
    expect(guard.errors).toEqual([])
  })

  test('åpner den nyeste versjonen og lagrer videre på den', { tag: '@omr-bibliotek' }, async ({ page }) => {
    // Fane B står på forsiden, ikke på siden en presentasjon åpner på.
    const other = await twoTabsWithConflict(page, async (tab) => {
      await tab.getByTestId('filmstrip-thumb').first().click()
      await expectCurrentPage(tab, 'Forside 1 av 2')
    })

    await expect(other.getByTestId('save-conflict-dialog')).toBeVisible()
    await other.getByTestId('save-conflict-open-latest').click()
    await expect(other.getByTestId('save-conflict-dialog')).toHaveCount(0)
    await expect(other.getByTestId('presentation-title')).toHaveText('Fra fane A')
    await expect(other.getByTestId('save-status')).toHaveAttribute('data-state', 'saved')
    // Den nyeste versjonen åpnes på samme side som fane B sto på.
    await expectCurrentPage(other, 'Forside 1 av 2')

    // Videre arbeid lagres på den nyeste versjonen, og «Tilbake» slipper ut.
    await rename(other, 'Videre fra B')
    await expect(other.getByTestId('save-status')).toHaveAttribute('data-state', 'saved')
    await backToLibrary(other)
    await expect(other.getByTestId('presentation-card')).toHaveCount(1)
    await expect(other.getByTestId('presentation-grid')).toContainText('Videre fra B')
  })
})
