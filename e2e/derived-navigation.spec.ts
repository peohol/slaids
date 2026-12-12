import { expect, test } from './fixtures'
import {
  addContentToZone,
  backToLibrary,
  chooseFromToolbarMenu,
  closeReferenceModal,
  createPresentation,
  drawnSmaller,
  fillZoneToCapacity,
  stage,
  waitForSaved,
  worstOverflow,
  zoneRects,
} from './helpers'

test('scrolling reaches generated reference pages from the editor', { tag: '@omr-presentasjon' }, async ({ page }) => {
  await createPresentation(page, 'Referanser med scroll')
  const zones = await zoneRects(page)
  await addContentToZone(page, zones[0].id, 'untitled-card')
  await stage(page).locator('.subfield .tiptap').first().click()
  await page.keyboard.type('Påstand med kilde')

  await page.getByTestId('insert-reference').click()
  await expect(page.getByTestId('reference-modal')).toBeVisible()
  await page.getByTestId('reference-title').fill('En viktig kilde')
  await page.getByTestId('save-reference').click()
  await closeReferenceModal(page)
  await expect(page.getByTestId('filmstrip-derived')).toHaveCount(1)

  // The current authored slide is the last authored page in a new deck. A
  // downward wheel step must therefore continue into the generated references,
  // rather than stopping at the end of `presentation.slides`.
  await page.getByTestId('stage-viewport').hover()
  await page.mouse.wheel(0, 120)
  await expect(page.getByTestId('stage-slide')).toHaveAttribute('data-readonly', '')
  await expect(page.getByTestId('stage-slide')).toContainText('En viktig kilde')

  // The generated page participates in the same ordering in reverse as well.
  // The wheel recogniser deliberately cools down between two separate steps.
  await page.waitForTimeout(400)
  await page.getByTestId('stage-viewport').hover()
  await page.mouse.wheel(0, -120)
  await expect(page.getByTestId('stage-slide')).not.toHaveAttribute('data-readonly', '')
})

test('bruker forfatter og år i eksisterende titler, referanseslides og visning', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
  await createPresentation(page, 'Henvisningsformat')
  const title = stage(page).getByTestId('slide-title')
  const author = Array.from({ length: 12 }, () => 'Forfatter med langt navn').join(' ')
  const label = `${author}, 2024`
  await title.locator('.tiptap').click()
  await page.keyboard.type('Påstand')
  await chooseFromToolbarMenu(page, 'presentation', 'open-references')
  const references = page.getByTestId('reference-modal')
  await references.getByTestId('reference-title').fill('En viktig kilde')
  await references.getByLabel('Forfatter(e)').fill(author)
  await references.getByLabel('År').fill('2024')
  await references.getByTestId('save-reference').click()
  await references.getByRole('button', { name: 'Lukk' }).click()
  await expect(title.locator('.rd-citation')).toHaveText('1')

  // Valget gjøres i presentasjonens eget referansevindu og lagres med den.
  await chooseFromToolbarMenu(page, 'presentation', 'open-references')
  const format = references.getByTestId('citation-style')
  await expect(format).toHaveValue('numbered')
  await format.selectOption('author-year')
  await references.getByRole('button', { name: 'Lukk' }).click()
  await expect(title.locator('.rd-citation')).toHaveText(label)
  await waitForSaved(page)
  await page.reload()

  await expect(title.locator('.rd-citation')).toHaveText(label)
  await expect(title).toHaveAttribute('data-title-fit')
  await expect.poll(() => title.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThan(2)
  await page.getByTestId('present').click()
  const player = page.getByTestId('present-view')
  await expect(player.locator('.rd-citation')).toHaveText(label)
  await expect(player.locator('.slide-title[data-title-fit]')).toHaveCount(1)
  await page.keyboard.press('ArrowRight')
  await expect(player).toContainText(`${label} — En viktig kilde`)
})

test('tillater lengre referansefelter i en full sone og viser hele innholdet forminsket', { tag: '@omr-presentasjon' }, async ({ page }) => {
  await createPresentation(page, 'Rette henvisningen')
  const [zone] = await zoneRects(page)
  await addContentToZone(page, zone.id, 'untitled-card')
  const field = stage(page).locator(`.slide-zone[data-node-id="${zone.id}"] .subfield .tiptap`).first()
  await field.click()
  await page.keyboard.insertText('Påstand med kilde ')
  await chooseFromToolbarMenu(page, 'presentation', 'open-references')
  const references = page.getByTestId('reference-modal')
  await references.getByTestId('reference-title').fill('Kilden bak påstanden')
  await references.getByLabel('Forfatter(e)').fill('Hansen')
  await references.getByLabel('År').fill('2024')
  await references.getByTestId('save-reference').click()
  await references.getByTestId('citation-style').selectOption('author-year')
  await references.getByRole('button', { name: 'Lukk' }).click()
  await expect(field.locator('.rd-citation')).toHaveText('Hansen, 2024')
  await fillZoneToCapacity(page, zone.id)
  expect(await drawnSmaller(field)).toBe(false)
  const docBefore = await field.evaluate((element) =>
    (element as HTMLElement & { editor: { getJSON(): unknown } }).editor.getJSON(),
  )

  await field.locator('.rd-citation').click()
  await references.getByRole('button', { name: 'Rediger referanse' }).click()
  const author = Array.from({ length: 12 }, () => 'Forfatter med et mye lengre navn').join(' ')
  const label = `${author}, 2025`
  await references.getByLabel('Forfatter(e)').fill(author)
  await references.getByLabel('År').fill('2025')
  await references.getByTestId('save-reference').click()
  await expect(references.getByLabel('Forfatter(e)')).toHaveValue('')
  await references.getByRole('button', { name: 'Lukk' }).click()

  await expect(field.locator('.rd-citation')).toHaveText(label)
  await expect.poll(() => drawnSmaller(field)).toBe(true)
  expect(await field.evaluate((element) =>
    (element as HTMLElement & { editor: { getJSON(): unknown } }).editor.getJSON(),
  )).toEqual(docBefore)
  expect(await worstOverflow(page)).toBeLessThanOrEqual(1)
  await waitForSaved(page)
  await page.reload()
  await expect(field.locator('.rd-citation')).toHaveText(label)
  await expect.poll(() => drawnSmaller(field)).toBe(true)
  await page.getByTestId('present').click()
  const player = page.getByTestId('present-view')
  await expect(player.locator('.rd-citation')).toHaveText(label)
  await expect(player.locator('.slide-zone .zone-fit[data-fit-scale]')).toHaveCount(1)
})

test('brukerinnstillingen «Referanser» er bare standardvalget for nye presentasjoner', { tag: '@omr-presentasjon' }, async ({ page }) => {
  await createPresentation(page, 'Laget før endringen')
  await backToLibrary(page)
  await page.getByRole('button', { name: 'Brukerinnstillinger' }).click()
  const settings = page.getByTestId('user-settings-modal')
  const defaultStyle = settings.getByRole('combobox', { name: 'Referanser' })
  await expect(defaultStyle).toHaveValue('numbered')
  await defaultStyle.selectOption('author-year')
  // Lagret når valget er tilgjengelig igjen; først da gjelder det.
  await expect(defaultStyle).toBeEnabled()
  await expect(defaultStyle).toHaveValue('author-year')
  await settings.getByRole('button', { name: 'Lukk' }).click()

  // En ny presentasjon starter med standardvalget …
  await createPresentation(page, 'Laget etter endringen')
  await chooseFromToolbarMenu(page, 'presentation', 'open-references')
  const references = page.getByTestId('reference-modal')
  await expect(references.getByTestId('citation-style')).toHaveValue('author-year')
  await references.getByRole('button', { name: 'Lukk' }).click()

  // … mens den som fantes fra før, beholder sitt.
  await backToLibrary(page)
  await page.getByTestId('open-presentation').filter({ hasText: 'Laget før endringen' }).click()
  await chooseFromToolbarMenu(page, 'presentation', 'open-references')
  await expect(references.getByTestId('citation-style')).toHaveValue('numbered')
})
