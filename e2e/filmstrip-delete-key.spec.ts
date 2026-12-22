import { expect, test, type Page } from './fixtures'
import { createPresentation, removeSlideTitle, stage, toast, watchForErrors } from './helpers'

/** Legger til `count` slides uten tittel etter den gjeldende. */
async function addSlides(page: Page, count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await page.getByTestId('add-slide').click()
    await removeSlideTitle(page)
  }
}

/** Slide-id-ene i stripen, i rekkefølge. */
async function stripOrder(page: Page): Promise<string[]> {
  return page.getByTestId('filmstrip-item').evaluateAll((items) =>
    items.map((item) => (item as HTMLElement).dataset.slideId as string),
  )
}

test('Delete og Backspace på en valgt slide i stripen sletter den med en gang, og kan angres', { tag: '@omr-redigering' }, async ({ page }) => {
  const guard = watchForErrors(page)
  await createPresentation(page, 'Slett med tasten')
  await addSlides(page, 2)
  const items = page.getByTestId('filmstrip-item')
  await expect(items).toHaveCount(4)
  const before = await stripOrder(page)

  // Et klikk på miniatyren og så Delete sletter, som «Slett» i menyen gjør.
  await items.nth(2).getByTestId('filmstrip-thumb').click()
  await page.keyboard.press('Delete')
  await expect(page.getByTestId('confirm-dialog')).toBeHidden()
  await expect(items).toHaveCount(3)
  expect(await stripOrder(page)).toEqual(before.filter((id) => id !== before[2]))
  // Den valgte sliden har tastaturet etterpå.
  await expect(items.nth(1).getByTestId('filmstrip-thumb')).toBeFocused()

  // Angre gir sliden tilbake på samme plass.
  await page.keyboard.press('Control+z')
  await expect(items).toHaveCount(4)
  expect(await stripOrder(page)).toEqual(before)

  // Et klikk på nummerraden velger også sliden, og Backspace – slettetasten på
  // en Mac – virker likt.
  await items.nth(1).locator('.filmstrip__number').click()
  await page.keyboard.press('Backspace')
  await expect(items).toHaveCount(3)
  expect(await stripOrder(page)).toEqual(before.filter((id) => id !== before[1]))

  expect(guard.errors).toEqual([])
})

test('tastene sletter ikke slides mens det skrives', { tag: '@omr-redigering' }, async ({ page }) => {
  await createPresentation(page, 'Skriv uten å slette')
  await page.getByTestId('add-slide').click()
  const items = page.getByTestId('filmstrip-item')
  await expect(items).toHaveCount(3)

  await items.nth(2).getByTestId('filmstrip-thumb').click()
  const title = stage(page).getByTestId('slide-title').locator('[contenteditable="true"]')
  await title.click()
  await page.keyboard.type('Hei')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Delete')
  await expect(title).toHaveText('He')
  await expect(page.getByTestId('confirm-dialog')).toBeHidden()
  await expect(items).toHaveCount(3)
})

test('sliden slettes med en gang, og tastaturet går videre til neste', { tag: '@omr-redigering' }, async ({ page }) => {
  await createPresentation(page, 'Slett flere')
  // «Ny slide» legger inn sliden uten å spørre.
  await page.getByTestId('add-slide').click()
  await page.getByTestId('add-slide').click()
  const items = page.getByTestId('filmstrip-item')
  await expect(items).toHaveCount(4)
  const before = await stripOrder(page)

  await items.nth(3).getByTestId('filmstrip-thumb').click()
  await page.keyboard.press('Delete')
  await expect(page.getByTestId('confirm-dialog')).toBeHidden()
  await expect(items).toHaveCount(3)
  // Sliden som nå er valgt, har tastaturet, så neste trykk sletter den.
  await expect(items.nth(2).getByTestId('filmstrip-thumb')).toBeFocused()
  await page.keyboard.press('Delete')
  await expect(items).toHaveCount(2)
  expect(await stripOrder(page)).toEqual(before.slice(0, 2))
})

test('etter blaing med piltastene slettes sliden som vises, ikke den man trykket på', { tag: '@omr-redigering' }, async ({ page }) => {
  await createPresentation(page, 'Bla og slett')
  await addSlides(page, 2)
  const items = page.getByTestId('filmstrip-item')
  await expect(items).toHaveCount(4)
  const before = await stripOrder(page)

  await items.nth(3).getByTestId('filmstrip-thumb').click()
  await page.keyboard.press('ArrowUp')
  await expect(items.nth(2).getByTestId('filmstrip-thumb')).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press('Delete')
  await expect(items).toHaveCount(3)
  expect(await stripOrder(page)).toEqual(before.filter((id) => id !== before[2]))
})

test('en side som ikke kan slettes, blir stående, og grunnen vises', { tag: '@omr-redigering' }, async ({ page }) => {
  await createPresentation(page, 'Forsiden blir')
  const items = page.getByTestId('filmstrip-item')
  await expect(items).toHaveCount(2)

  // Forsiden kan ikke gå så lenge det ville etterlatt en vanlig slide først.
  await items.nth(0).getByTestId('filmstrip-thumb').click()
  await page.keyboard.press('Delete')
  await expect(toast(page, 'inndeling')).toBeVisible()
  await expect(items).toHaveCount(2)
})
