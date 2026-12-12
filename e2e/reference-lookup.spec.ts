import type { Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { addContentToZone, createPresentation, stage, waitForSaved, zoneRects } from './helpers'

async function openReferences(page: Page): Promise<Locator> {
  await createPresentation(page, 'Referanseoppslag')
  const [zone] = await zoneRects(page)
  await addContentToZone(page, zone.id, 'untitled-card')
  await stage(page).locator('.subfield .tiptap').first().click()
  await page.getByTestId('insert-reference').click()
  const dialog = page.getByTestId('reference-modal')
  await expect(dialog).toBeVisible()
  return dialog
}

async function pasteIdentifier(dialog: Locator, value: string): Promise<void> {
  await dialog.getByLabel('DOI eller PubMed-ID').evaluate((input, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, value)
}

const cors = { 'access-control-allow-origin': '*' }

test('innlimt DOI fyller redigerbare felter og lagres først ved bekreftelse', { tag: '@omr-redigering' }, async ({ page }) => {
  await page.route('https://api.crossref.org/works/**', (route) =>
    route.fulfill({
      headers: cors,
      json: {
        message: {
          title: ['<i>Studie</i> av søvn &amp; aktivitet'],
          author: [{ given: 'Anna', family: 'Hansen' }, { name: 'Studiegruppen' }],
          published: { 'date-parts': [[2023, 5, 1]] },
        },
      },
    }),
  )
  const dialog = await openReferences(page)
  await pasteIdentifier(dialog, 'https://doi.org/10.1234/studie')
  await expect(dialog.getByLabel('Tittel', { exact: true })).toHaveValue('Studie av søvn & aktivitet')
  await expect(dialog.getByLabel('Forfatter(e)')).toHaveValue('Hansen, Anna; Studiegruppen')
  await expect(dialog.getByLabel('År')).toHaveValue('2023')
  await expect(dialog.getByLabel('Hyperkobling')).toHaveValue('https://doi.org/10.1234/studie')
  await expect(dialog.getByTestId('reference-row')).toHaveCount(0)
  await dialog.getByLabel('Tittel', { exact: true }).fill('Justerte opplysninger')
  await dialog.getByTestId('save-reference').click()
  await expect(dialog.getByTestId('reference-row')).toContainText('Justerte opplysninger')
})

test('innlimt PubMed-ID bruker PubMed-posten med nøyaktig samme ID', { tag: '@omr-redigering' }, async ({ page }) => {
  await page.route('https://www.ebi.ac.uk/europepmc/webservices/rest/search?*', (route) => {
    const search = new URL(route.request().url())
    expect(search.searchParams.get('query')).toBe('EXT_ID:12345678 AND SRC:MED')
    return route.fulfill({
      headers: cors,
      json: {
        resultList: {
          result: [
            { id: '87654321', source: 'MED', title: 'Feil artikkel' },
            { id: '12345678', source: 'OTHER', title: 'Feil kilde' },
            {
              id: '12345678',
              source: 'MED',
              title: 'En artikkel',
              pubYear: '2022',
              authorList: { author: [{ firstName: 'Ola', lastName: 'Mo' }] },
            },
          ],
        },
      },
    })
  })
  const dialog = await openReferences(page)
  await pasteIdentifier(dialog, 'PMID: 12345678')
  await expect(dialog.getByLabel('Tittel', { exact: true })).toHaveValue('En artikkel')
  await expect(dialog.getByLabel('Forfatter(e)')).toHaveValue('Mo, Ola')
  await expect(dialog.getByLabel('År')).toHaveValue('2022')
  await expect(dialog.getByLabel('Hyperkobling')).toHaveValue('https://pubmed.ncbi.nlm.nih.gov/12345678/')
})

test('DOI som Crossref ikke kjenner slås opp i DataCite', { tag: '@omr-redigering' }, async ({ page }) => {
  await page.route('https://api.crossref.org/works/**', (route) =>
    route.fulfill({ headers: cors, status: 404 }),
  )
  await page.route('https://api.datacite.org/dois/**', (route) =>
    route.fulfill({
      headers: cors,
      json: {
        data: {
          attributes: {
            titles: [{ title: 'Et datasett' }],
            creators: [{ name: 'Lien, Eva' }],
            publicationYear: 2020,
          },
        },
      },
    }),
  )
  const dialog = await openReferences(page)
  await dialog.getByLabel('DOI eller PubMed-ID').fill('doi:10.1234/datasett')
  await dialog.getByRole('button', { name: 'Hent', exact: true }).click()
  await expect(dialog.getByLabel('Tittel', { exact: true })).toHaveValue('Et datasett')
  await expect(dialog.getByLabel('Forfatter(e)')).toHaveValue('Lien, Eva')
  await expect(dialog.getByLabel('År')).toHaveValue('2020')
  await expect(dialog.getByLabel('Hyperkobling')).toHaveValue('https://doi.org/10.1234/datasett')
})

test('innlimt DOI-lenke i teksten blir et nummer med en gang og fylles ut i bakgrunnen', { tag: '@omr-redigering' }, async ({ page }) => {
  let answer: (() => Promise<void>) | null = null
  await page.route('https://api.crossref.org/works/**', (route) => {
    answer = () =>
      route.fulfill({
        headers: cors,
        json: { message: { title: ['Søvn og læring'], author: [{ given: 'Anna', family: 'Hansen' }], published: { 'date-parts': [[2021]] } } },
      })
  })
  await createPresentation(page, 'Referanselenker')
  const [zone] = await zoneRects(page)
  await addContentToZone(page, zone.id, 'untitled-card')
  const field = stage(page).locator('.subfield .tiptap').first()
  await field.click()
  await page.keyboard.type('Søvn bedrer læring ')
  await field.evaluate((element, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, 'https://doi.org/10.1234/sovn')

  const citation = field.locator('[data-citation]')
  await expect(citation).toHaveText('1')
  await expect(citation).toHaveAttribute('data-importing', '')
  await expect(field).not.toContainText('doi.org')

  // Skrivingen fortsetter mens oppslaget pågår.
  await page.keyboard.type(' og hukommelse')
  await expect(field).toHaveText('Søvn bedrer læring1 og hukommelse')
  await expect.poll(() => answer !== null).toBe(true)
  await answer!()
  await expect(citation).not.toHaveAttribute('data-importing')

  await page.getByTestId('insert-reference').click()
  const dialog = page.getByTestId('reference-modal')
  await expect(dialog.getByTestId('reference-row')).toContainText('Søvn og læring')
})

test('skrevet PubMed-lenke blir et nummer når den avsluttes med mellomrom', { tag: '@omr-redigering' }, async ({ page }) => {
  await page.route('https://www.ebi.ac.uk/europepmc/webservices/rest/search?*', (route) =>
    route.fulfill({
      headers: cors,
      json: { resultList: { result: [{ id: '12345678', source: 'MED', title: 'En artikkel', doi: '10.5555/artikkel' }] } },
    }),
  )
  await createPresentation(page, 'Skrevne lenker')
  const [zone] = await zoneRects(page)
  await addContentToZone(page, zone.id, 'untitled-card')
  const field = stage(page).locator('.subfield .tiptap').first()
  await field.click()
  await page.keyboard.type('Som vist pubmed.ncbi.nlm.nih.gov/12345678 i studien')
  await expect(field).toHaveText('Som vist1 i studien')
  await expect(field.locator('[data-citation]')).not.toHaveAttribute('data-importing')

  await page.getByTestId('insert-reference').click()
  const row = page.getByTestId('reference-modal').getByTestId('reference-row')
  await expect(row).toContainText('En artikkel')
  await expect(row).toContainText('doi.org/10.5555/artikkel')
})

test('samme artikkel limt inn som PubMed-lenke etter omlasting får samme nummer, og markøren blir der den var', { tag: '@omr-redigering' }, async ({ page }) => {
  await page.route('https://api.crossref.org/works/**', (route) =>
    route.fulfill({ headers: cors, json: { message: { title: ['En artikkel'] } } }),
  )
  let answer: (() => Promise<void>) | null = null
  await page.route('https://www.ebi.ac.uk/europepmc/webservices/rest/search?*', (route) => {
    answer = () =>
      route.fulfill({
        headers: cors,
        json: { resultList: { result: [{ id: '12345678', source: 'MED', title: 'En artikkel', doi: '10.5555/artikkel' }] } },
      })
  })
  await createPresentation(page, 'Omlasting')
  const [zone] = await zoneRects(page)
  await addContentToZone(page, zone.id, 'untitled-card')
  const field = () => stage(page).locator('.subfield .tiptap').first()
  await field().click()
  await page.keyboard.type('Først https://doi.org/10.5555/artikkel ')
  await expect(field().locator('[data-citation]')).not.toHaveAttribute('data-importing')
  await waitForSaved(page)
  await page.reload()

  await field().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Så pubmed.ncbi.nlm.nih.gov/12345678 ')
  await expect(field().locator('[data-citation]')).toHaveCount(2)
  await page.keyboard.type('mens slutt')
  // Markøren står midt i teksten mens oppslaget blir ferdig.
  for (let step = 0; step < ' slutt'.length; step += 1) await page.keyboard.press('ArrowLeft')
  await expect.poll(() => answer !== null).toBe(true)
  await answer!()
  await expect(field().locator('[data-citation][data-importing]')).toHaveCount(0)
  // Skrivingen fortsetter der markøren stod, også etter at nummeret ble byttet.
  await page.keyboard.type(' videre')
  await expect(field()).toHaveText('Først1 Så1 mens videre slutt')

  await page.getByTestId('insert-reference').click()
  await expect(page.getByTestId('reference-modal').getByTestId('reference-row')).toHaveCount(1)
})
