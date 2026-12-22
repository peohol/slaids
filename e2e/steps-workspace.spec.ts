/**
 * Arbeidsflaten «Presentasjonstrinn» (IMPLEMENTATION_PLAN.md § 24.1 I): den
 * deler bunnflaten med temaet, og på en vanlig innholdsslide lages trinnene
 * ved å markere kort og bilder direkte på sliden.
 *
 * Det som prøves her, er flaten selv: valget mellom tema og trinn, at et trinn
 * lages, forhåndsvises, endres, flyttes og slettes, at utgangstilstanden kan
 * overstyres, at avspillingen blar med tastene og at angre virker – og at
 * vanlig redigering kommer tilbake med alt innhold når flaten foldes sammen.
 * Presentasjonsmodusen prøves i sine egne spesifikasjoner.
 */

import { expect, test, type Page } from './fixtures'
import { enterContentMode, nestedContentDeck, stage, themeWorkspace, watchForErrors } from './helpers'

function steps(page: Page) {
  return page.getByTestId('steps-workspace')
}

function viewport(page: Page) {
  return page.getByTestId('stage-viewport')
}

/** Vis presentasjonstrinnene i bunnflaten. */
async function openSteps(page: Page): Promise<void> {
  await page.getByTestId('bottom-surface-steps').click()
  await expect(themeWorkspace(page)).toHaveAttribute('data-surface', 'steps')
  await expect(themeWorkspace(page)).not.toHaveAttribute('data-collapsed')
  await expect(steps(page)).toBeVisible()
}

/** Ingen knapp har fokus: tastene går til editoren, ikke til en knapp i flaten. */
async function blur(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
}

/** Elementene som kan markeres på scenen, i lesefølge. */
function targets(page: Page) {
  return stage(page).getByTestId('steps-target')
}

test.describe('presentasjonstrinn på stor skjerm', () => {
  test('tema og trinn deler bunnflaten, og sammenfoldet er det vanlig redigering igjen', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await nestedContentDeck(page, 'Deling')
    await openSteps(page)
    // Temafanene hører til temaet; trinnflaten har sine egne verktøy.
    await expect(page.getByTestId('theme-tab-button-templates')).toHaveCount(0)
    await expect(page.getByTestId('steps-play')).toBeVisible()
    await expect(targets(page)).toHaveCount(2)

    // En fane i temaet er å be om temaet.
    await page.getByTestId('bottom-surface-theme').click()
    await expect(themeWorkspace(page)).toHaveAttribute('data-surface', 'theme')
    await expect(page.getByTestId('theme-tab-button-templates')).toBeVisible()
    await expect(targets(page)).toHaveCount(0)

    await openSteps(page)
    await page.getByTestId('theme-workspace-collapse').click()
    await expect(themeWorkspace(page)).toHaveAttribute('data-collapsed', '')
    await expect(targets(page)).toHaveCount(0)
    await expect(viewport(page)).not.toHaveAttribute('data-step-preview')
    // Vanlig redigering viser alt, uten trinntilstand.
    await expect(stage(page).locator('.slide-zone[data-element-state]')).toHaveCount(0)
    // Valget huskes: en ny økt åpner på det som sist ble valgt.
    await page.reload()
    await expect(themeWorkspace(page)).toHaveAttribute('data-surface', 'steps')
    expect(watcher.errors).toEqual([])
  })

  test('et trinn lages fra markeringen, forhåndsvises, endres og kan angres', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await nestedContentDeck(page, 'Trinn')
    await openSteps(page)
    const rows = steps(page).getByTestId('steps-row')
    await expect(rows).toHaveCount(1)

    // Uten markering sier «Nytt trinn» hva som mangler, og lager ingenting.
    await page.getByTestId('steps-add').click()
    await expect(rows).toHaveCount(1)

    const [first, second] = [targets(page).nth(0), targets(page).nth(1)]
    await first.click()
    await expect(first).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('steps-add').click()
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(1)).toHaveAttribute('aria-current', 'step')
    await expect(rows.nth(1)).toContainText('Avdekk')
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '1')
    await expect(page.getByTestId('steps-stage-badge')).toContainText('Trinn 1 av 1')
    await expect(page.getByTestId('filmstrip-steps')).toHaveText('1')

    // Utgangstilstanden: elementet som avdekkes, venter skjult og står som omriss.
    await rows.nth(0).click()
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '0')
    await expect(first).toHaveAttribute('data-hidden', '')
    await expect(second).not.toHaveAttribute('data-hidden')
    await expect(page.getByTestId('steps-stage-badge')).toContainText('Utgangstilstand')
    // Den ekte rendereren skjuler sonen, og bare den.
    await expect(stage(page).locator('.slide-zone[data-element-state="hidden"]')).toHaveCount(1)

    // Fremhev det andre i samme trinn: to samtidige handlinger.
    await rows.nth(1).click()
    await second.click()
    await page.getByTestId('steps-action-highlight').click()
    await expect(page.getByTestId('steps-action-highlight')).toHaveAttribute('aria-pressed', 'true')
    await expect(rows.nth(1)).toContainText('Fremhev')
    await expect(steps(page).getByTestId('steps-dim')).toBeVisible()
    await expect(stage(page).locator('.slide-zone[data-element-state="visible"]')).toHaveCount(1)
    await expect(stage(page).locator('.slide-zone[data-element-state="partial"]')).toHaveCount(1)

    // Opphev utelukker fremhev.
    await page.getByTestId('steps-action-clear-highlight').click()
    await expect(page.getByTestId('steps-action-highlight')).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('Control+z')
    await expect(page.getByTestId('steps-action-highlight')).toHaveAttribute('aria-pressed', 'true')

    // Overstyr utgangstilstanden: det første elementet er synlig fra start.
    await rows.nth(0).click()
    const visible = steps(page).locator('[data-testid="steps-initial"][data-value="visible"]').first()
    await visible.click()
    await expect(visible).toHaveAttribute('aria-pressed', 'true')
    await expect(first).not.toHaveAttribute('data-hidden')
    await page.keyboard.press('Control+z')
    await expect(first).toHaveAttribute('data-hidden', '')
    expect(watcher.errors).toEqual([])
  })

  test('trinn dupliseres, flyttes og slettes, og avspillingen blar med tastene', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await nestedContentDeck(page, 'Rekkefølge')
    await openSteps(page)
    const rows = steps(page).getByTestId('steps-row')

    await targets(page).nth(0).click()
    await page.getByTestId('steps-add').click()
    await targets(page).nth(1).click()
    await page.getByTestId('steps-add').click()
    await expect(rows).toHaveCount(3)
    await expect(page.getByTestId('steps-move-down')).toBeDisabled()

    await page.getByTestId('steps-duplicate').click()
    await expect(rows).toHaveCount(4)
    await expect(rows.nth(3)).toHaveAttribute('aria-current', 'step')
    await page.getByTestId('steps-delete').click()
    await expect(rows).toHaveCount(3)

    const before = await rows.nth(2).locator('.steps-row__description').textContent()
    await rows.nth(2).click()
    await page.getByTestId('steps-move-up').click()
    await expect(rows.nth(1).locator('.steps-row__description')).toHaveText(before ?? '')
    await expect(rows.nth(1)).toHaveAttribute('aria-current', 'step')

    // Avspilling: fra utgangstilstanden. Rett etter et klikk på «Spill av» går
    // mellomrom til neste trinn (det trykker ikke knappen igjen), piltastene
    // blar, Escape stopper.
    await page.getByTestId('steps-play').click()
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '0')
    await expect(page.getByTestId('steps-stage-badge')).toContainText('avspilling')
    await page.keyboard.press(' ')
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '1')
    await expect(page.getByTestId('steps-play')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('ArrowLeft')
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '0')
    await page.keyboard.press('ArrowRight')
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '1')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '2')
    await page.keyboard.press('ArrowLeft')
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '1')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('steps-play')).toHaveAttribute('aria-pressed', 'false')
    // Avspillingen tok ikke piltastene fra dekket: vi står fortsatt på samme slide.
    await expect(targets(page)).toHaveCount(2)
    expect(watcher.errors).toEqual([])
  })

  test('avspillingen gir tastaturet tilbake når scenen forsvinner, og Enter på en knapp trykker på knappen', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await nestedContentDeck(page, 'Tastatur')
    await openSteps(page)
    const rows = steps(page).getByTestId('steps-row')
    await targets(page).nth(0).click()
    await page.getByTestId('steps-add').click()
    await targets(page).nth(1).click()
    await page.getByTestId('steps-add').click()
    await expect(rows).toHaveCount(3)

    // Enter på «Forrige trinn» går tilbake, ikke frem; Enter på «Stopp» stopper.
    await page.getByTestId('steps-play').click()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '2')
    await page.getByTestId('steps-play-prev').focus()
    await page.keyboard.press('Enter')
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '1')
    // Fokus går ikke tapt når «Forrige trinn» blir deaktivert på utgangstilstanden.
    await page.keyboard.press('Enter')
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '0')
    await expect(page.getByTestId('steps-stage-badge')).toBeFocused()
    await page.getByTestId('steps-play-stop').focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('steps-play')).toHaveAttribute('aria-pressed', 'false')
    // «Stopp» forsvinner med avspillingen; fokus går tilbake til «Spill av».
    await expect(page.getByTestId('steps-play')).toBeFocused()
    // Det samme med Escape mens fokus står på en knapp i merket.
    await page.getByTestId('steps-play').click()
    await page.keyboard.press('ArrowRight')
    await page.getByTestId('steps-play-prev').focus()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('steps-play')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByTestId('steps-play')).toBeFocused()
    // Men stoppes avspillingen mens fokus står på siden, blir fokus der:
    // «Spill av» tar ikke tastene som skal bla i dekket.
    await page.getByTestId('steps-play').click()
    await blur(page)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('steps-play')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByTestId('steps-play')).not.toBeFocused()
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)

    // «Tema» midt i avspillingen stopper den, og editoren får tastene igjen.
    const thumbs = page.getByTestId('filmstrip-thumb')
    await page.getByTestId('steps-play').click()
    await expect(page.getByTestId('steps-stage-badge')).toContainText('avspilling')
    await page.getByTestId('bottom-surface-theme').click()
    await expect(viewport(page)).not.toHaveAttribute('data-step-preview')
    // Dekket ble bygd i sonemodus; i innholdsmodus blar pil opp og ned i dekket.
    await enterContentMode(page)
    await blur(page)
    await page.keyboard.press('ArrowUp')
    await expect(thumbs.nth(0)).toHaveAttribute('aria-current', 'true')
    await page.keyboard.press('ArrowDown')
    await expect(thumbs.nth(1)).toHaveAttribute('aria-current', 'true')

    // Det samme når flaten foldes sammen.
    await page.getByTestId('bottom-surface-steps').click()
    await expect(page.getByTestId('steps-play')).toHaveAttribute('aria-pressed', 'false')
    await page.getByTestId('steps-play').click()
    await expect(page.getByTestId('steps-stage-badge')).toContainText('avspilling')
    await page.getByTestId('theme-workspace-collapse').click()
    await expect(viewport(page)).not.toHaveAttribute('data-step-preview')
    await blur(page)
    await page.keyboard.press('ArrowUp')
    await expect(thumbs.nth(0)).toHaveAttribute('aria-current', 'true')
    expect(watcher.errors).toEqual([])
  })

  test('en inndeling har bare overgangen, og sier hvorfor den ikke har trinn', { tag: '@omr-presentasjon' }, async ({ page }) => {
    await nestedContentDeck(page, 'Inndeling')
    await openSteps(page)
    // Forsiden er en inndeling.
    await page.getByTestId('filmstrip-thumb').nth(0).click()
    await expect(steps(page)).toHaveAttribute('data-kind', 'section')
    await expect(steps(page).getByTestId('theme-group-transition')).toBeVisible()
    await expect(steps(page)).toContainText('Inndelinger og forsiden')
    await expect(page.getByTestId('steps-play')).toHaveCount(0)
  })
})

test.describe('presentasjonstrinn på telefon', () => {
  test.use({ hasTouch: true })

  test('et trinn kan lages og forhåndsvises med fingeren', { tag: ['@omr-presentasjon', '@omr-mobil'] }, async ({ page }) => {
    const watcher = watchForErrors(page)
    // Dekket bygges i sonemodus på stor skjerm; telefonen tar over etterpå.
    await nestedContentDeck(page, 'Telefon')
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByTestId('editor')).toHaveAttribute('data-shell', 'compact')
    await openSteps(page)
    await targets(page).nth(0).tap()
    await page.getByTestId('steps-multi').tap()
    await targets(page).nth(1).tap()
    await expect(steps(page).getByTestId('steps-marking').getByTestId('steps-target-chip')).toHaveCount(2)
    await page.getByTestId('steps-add').tap()
    await expect(steps(page).getByTestId('steps-row')).toHaveCount(2)
    await expect(viewport(page)).toHaveAttribute('data-step-preview', '1')
    expect(watcher.errors).toEqual([])
  })
})
