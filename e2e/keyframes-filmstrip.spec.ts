import { expect, test, type Page } from './fixtures'
import { openImportedDeck } from './deckArchive'
import { watchForErrors, motionSettled } from './helpers'
import { KEYFRAMES_DECK_PAGES, buildKeyframesDeck } from './keyframesDeck'

/**
 * Nøkkelbildene i filmstripen (§ 24.2 J): utfolding, miniatyrer, operasjoner,
 * drag og piltaster. Tallene er skrevet for hånd etter `docs/KEYFRAMES_QA.md`.
 */

const thumbs = (page: Page) => page.getByTestId('keyframe-thumb')
const slides = (page: Page) => page.getByTestId('filmstrip-item')
const transitions = (page: Page) => page.getByTestId('keyframe-transition')

/** Nøkkelbildenes id-er i rekkefølge. */
const order = (page: Page): Promise<string[]> =>
  page.locator('[data-keyframe-id]').evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.keyframeId!))

/** Nummeret på nøkkelbildet som vises, og at det bare er ett. */
async function expectShown(page: Page, number: number): Promise<void> {
  await expect(page.locator('[data-testid="keyframe-thumb"][aria-current="true"]')).toHaveCount(1)
  await expect(thumbs(page).nth(number - 1)).toHaveAttribute('aria-current', 'true')
}

const expectSlide = (page: Page, number: number): Promise<void> =>
  expect(slides(page).nth(number - 1).getByTestId('filmstrip-thumb')).toHaveAttribute('aria-current', 'true')

async function openSlide(page: Page, number: number): Promise<void> {
  await slides(page).nth(number - 1).getByTestId('filmstrip-thumb').click()
  await expectSlide(page, number)
}

async function openDeck(page: Page) {
  const { deck, elements } = buildKeyframesDeck()
  await openImportedDeck(page, deck, 'nokkelbilder.slaids', {}, '/?nokkelbilder')
  await openSlide(page, KEYFRAMES_DECK_PAGES.reference)
  await expect(slides(page).nth(KEYFRAMES_DECK_PAGES.reference - 1).getByRole('img', { name: '7 nøkkelbilder' })).toBeVisible()
  await expect(thumbs(page)).toHaveCount(0)
  await page.getByTestId('bottom-surface-keyframes').click()
  await expect(thumbs(page).first()).toBeVisible()
  return elements
}

async function chooseAction(page: Page, number: number, entry: string): Promise<void> {
  await thumbs(page).nth(number - 1).click({ button: 'right' })
  await page.getByTestId(entry).click()
}

test('den aktive sliden er foldet ut med ett bilde per nøkkelbilde, og overgangene mellom dem', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
  const guard = watchForErrors(page)
  await openDeck(page)
  await expect(thumbs(page)).toHaveCount(7)
  await expectShown(page, 1)
  // Bare den aktive er foldet ut.
  await expect(page.getByTestId('keyframe-list')).toHaveCount(1)

  // Overgangen står foran nøkkelbildet den går inn til, så det første har ingen.
  await expect(transitions(page)).toHaveText(['Klikk · 0,3 s', 'Automatisk · 2 s', 'Klikk · 0,3 s', 'Klikk · 0,3 s', 'Klikk · 0,3 s', 'Klikk · 0,3 s'])

  // Hvert bilde viser sin tilstand: kortet er skjult til det lander i nummer 5.
  const card = (number: number) => thumbs(page).nth(number - 1).locator('.slide-zone').nth(1)
  for (const [number, state] of [[1, 'hidden'], [4, 'hidden'], [5, 'visible'], [7, 'visible']] as const) {
    await thumbs(page).nth(number - 1).scrollIntoViewIfNeeded()
    await expect(card(number)).toHaveAttribute('data-element-state', state)
  }
  // Slidens egen miniatyr viser alt, også det nøkkelbildene skjuler.
  await expect(slides(page).nth(1).locator('.slide-zone')).toHaveCount(2)
  await expect(slides(page).nth(1).locator('[data-element-state]')).toHaveCount(0)

  await openSlide(page, KEYFRAMES_DECK_PAGES.opacity)
  await expect(thumbs(page)).toHaveCount(5)
  await expectShown(page, 1)
  // En slide uten nøkkelbilder har bare knappen som lager det første.
  await openSlide(page, KEYFRAMES_DECK_PAGES.plain)
  await expect(thumbs(page)).toHaveCount(0)
  await page.getByTestId('keyframe-add').click()
  await expect(thumbs(page)).toHaveCount(1)
  await expectShown(page, 1)
  // Sammenfoldet flate er vanlig redigering, uten nøkkelbilder i stripen.
  await page.getByTestId('theme-workspace-collapse').click()
  await expect(thumbs(page)).toHaveCount(0)
  expect(guard.errors).toEqual([])
})

test('nøkkelbilder settes inn, dupliseres, flyttes og slettes, og hver handling angres med ett trykk', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
  await openDeck(page)
  const before = await order(page)
  const undone = async (): Promise<void> => {
    await page.keyboard.press('Control+z')
    await expect.poll(() => order(page)).toEqual(before)
  }

  // Mellom 2 og 3: det nye blir nummer 3 og er valgt. Det automatiske er fortsatt automatisk.
  await page.getByTestId('keyframe-insert').nth(2).click()
  await expect(thumbs(page)).toHaveCount(8)
  await expectShown(page, 3)
  let now = await order(page)
  expect(now.filter((id) => before.includes(id))).toEqual(before)
  await expect(transitions(page).nth(2)).toHaveText('Automatisk · 2 s')
  await undone()

  // Først.
  await page.getByTestId('keyframe-insert').first().click()
  await expect(thumbs(page)).toHaveCount(8)
  await expectShown(page, 1)
  expect((await order(page)).slice(1)).toEqual(before)
  await undone()

  // Sist.
  await page.getByTestId('keyframe-add').click()
  await expect(thumbs(page)).toHaveCount(8)
  await expectShown(page, 8)
  await undone()

  // Kopien har med overgangen.
  await chooseAction(page, 3, 'keyframe-duplicate')
  await expect(thumbs(page)).toHaveCount(8)
  await expectShown(page, 4)
  await expect(transitions(page).nth(2)).toHaveText('Automatisk · 2 s')
  await undone()

  await chooseAction(page, 3, 'keyframe-move-up')
  now = [before[0], before[2], before[1], ...before.slice(3)]
  await expect.poll(() => order(page)).toEqual(now)
  await expectShown(page, 2)
  await undone()

  // Tastaturet følger med etter en sletting, så neste Delete gjelder det som vises.
  await thumbs(page).nth(4).click()
  await page.keyboard.press('Delete')
  await expect(thumbs(page)).toHaveCount(6)
  await expectShown(page, 4)
  await expect(thumbs(page).nth(3)).toBeFocused()
  await page.keyboard.press('Delete')
  await expect(thumbs(page)).toHaveCount(5)
  await expect(slides(page)).toHaveCount(11)
  await page.keyboard.press('Control+z')
  await undone()

  await chooseAction(page, 1, 'keyframe-delete-all')
  await expect(thumbs(page)).toHaveCount(0)
  await undone()
})

test('et nøkkelbilde dras til en ny plass uten at sliden flyttes', { tag: '@omr-presentasjon' }, async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await openDeck(page)
  const before = await order(page)
  const slideOrder = () => slides(page).evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.slideId))
  const deckBefore = await slideOrder()
  const from = (await thumbs(page).nth(1).boundingBox())!
  const to = (await thumbs(page).nth(0).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, from.y, { steps: 4 })
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => order(page)).toEqual([before[1], before[0], ...before.slice(2)])
  await expectShown(page, 1)
  expect(await slideOrder()).toEqual(deckBefore)
})

test('pil opp og ned går gjennom nøkkelbildene og videre til neste slide', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
  await openDeck(page)
  // Rett etter at flaten er åpnet, står tastaturet på knappen som åpnet den.
  await page.keyboard.press('ArrowDown')
  await expectShown(page, 2)
  await page.keyboard.press('ArrowUp')
  await expectShown(page, 1)

  // Står det i stripen, følger det nøkkelbildet som vises.
  await thumbs(page).first().click()
  for (let number = 2; number <= 7; number += 1) {
    await page.keyboard.press('ArrowDown')
    await expectShown(page, number)
    await expect(thumbs(page).nth(number - 1)).toBeFocused()
  }
  // Det valgte holdes i synsfeltet, midt i stripen der den kan rulles så langt.
  await motionSettled(page.getByTestId('filmstrip-list'))
  await expect(thumbs(page).nth(6)).toBeInViewport({ ratio: 1 })

  await page.keyboard.press('ArrowDown')
  await expectSlide(page, KEYFRAMES_DECK_PAGES.opacity)
  await expectShown(page, 1)
  // Bakover åpnes forrige slide der den slutter.
  await page.keyboard.press('ArrowUp')
  await expectSlide(page, KEYFRAMES_DECK_PAGES.reference)
  await expectShown(page, 7)

  // Overgangen åpnes fra stripen, og i tallfeltet for den er pilene feltets egne.
  await transitions(page).nth(2).click()
  await expectShown(page, 4)
  const field = page.getByTestId('keyframes-workspace').getByRole('spinbutton').or(page.getByTestId('keyframes-workspace').getByRole('textbox')).first()
  await field.click()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  await expectShown(page, 4)

  // I en meny går pilene mellom valgene.
  await thumbs(page).nth(3).focus()
  await page.keyboard.press('Shift+F10')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expectShown(page, 4)
  await page.keyboard.press('Escape')
  await expectShown(page, 4)
})

test('en miniatyr langt unna synsfeltet tegnes først når den nærmer seg', { tag: '@omr-presentasjon' }, async ({ page }) => {
  await openDeck(page)
  const last = slides(page).last().getByTestId('filmstrip-thumb')
  await expect(last.locator('[data-surface-blur]')).toBeEmpty()
  await last.scrollIntoViewIfNeeded()
  await expect(last.locator('[data-surface-blur]')).not.toBeEmpty()
})

test('stripen følger forhåndsvisningen, og valget står når den stoppes', { tag: '@omr-presentasjon' }, async ({ page }) => {
  await openDeck(page)
  await thumbs(page).nth(2).click()
  await page.getByTestId('keyframe-play-from-start').click()
  await expectShown(page, 1)
  await page.keyboard.press('ArrowRight')
  await expectShown(page, 2)
  // Nummer 3 følger av seg selv.
  await expectShown(page, 3)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="keyframe-thumb"][aria-current="true"]')).toHaveCount(1)
})

test('miniatyren viser verdien mens glidebryteren dras, ikke først når den slippes', { tag: '@omr-presentasjon' }, async ({ page }) => {
  const { beside } = (await openDeck(page)).opacity
  await openSlide(page, KEYFRAMES_DECK_PAGES.opacity)
  const pictured = thumbs(page).first().locator(`[data-element-id="${beside}"]`)
  await expect(pictured).toHaveAttribute('data-element-state', 'visible')
  await page.locator(`[data-testid="keyframe-element"][data-target="${beside}"]`).click()

  const slider = (await page.getByTestId('keyframe-opacity').boundingBox())!
  await page.mouse.move(slider.x + slider.width - 4, slider.y + slider.height / 2)
  await page.mouse.down()
  await page.mouse.move(slider.x + 1, slider.y + slider.height / 2, { steps: 5 })
  await expect(pictured).toHaveAttribute('data-element-state', 'hidden')
  await page.mouse.up()
  await expect(pictured).toHaveAttribute('data-element-state', 'hidden')
})
