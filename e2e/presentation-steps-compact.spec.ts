/**
 * En eldre presentasjon med trinn spilt på en liten skjerm
 * (`IMPLEMENTATION_PLAN.md` § 24.2 G): telefon på høykant og på tvers, og et
 * smalt vindu med mus.
 *
 * Reglene som testes: knappene neste og forrige går gjennom nøkkelbildene før
 * sidene; et trykk med finger på sliden viser kontrollene og blar ikke, mens et
 * klikk med mus er «neste»; et sveip går til neste og forrige nøkkelbilde.
 */

import { expect, test, type Page } from './fixtures'
import { openPanel, isCoarse } from './compactHelpers'
import { openImportedDeck } from './deckArchive'
import { STEPS_DECK_FILES, STEPS_DECK_PAGES, buildStepsDeck, expectedPositions, type StepsDeck } from './stepsDeck'
import { expectPosition, playerSettled, presentView } from './stepsPlayer'
import { serveVideoHost } from './videoHost'

const P = STEPS_DECK_PAGES

/** Et sveip med én finger tvers over presentasjonen: `1` er neste, `-1` forrige. */
async function swipePresentation(page: Page, direction: 1 | -1): Promise<void> {
  const box = (await presentView(page).boundingBox())!
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 3 }
  const travel = Math.min(240, box.width * 0.5) * -direction
  const session = await page.context().newCDPSession(page)
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x, y: start.y, id: 1 }] })
  for (const share of [0.25, 0.5, 0.75, 1]) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + travel * share, y: start.y, id: 1 }] })
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await session.detach()
}

async function presentFromNested(page: Page): Promise<StepsDeck> {
  const built = buildStepsDeck()
  await serveVideoHost(page.context())
  await openImportedDeck(page, built.stored, 'trinn.slaids', STEPS_DECK_FILES)
  await openPanel(page, 'slides')
  await page.getByTestId('filmstrip-item').nth(P.nested - 1).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('present').click()
  await expect(presentView(page)).toHaveAttribute('data-page', String(P.nested))
  await playerSettled(page)
  return built
}

test('nøkkelbildene styres med knappene, trykk og sveip uten tastatur', { tag: ['@omr-presentasjon', '@omr-mobil'] }, async ({ page }) => {
  const built = await presentFromNested(page)
  const positions = expectedPositions(built)
  const at = (step: number) => positions.find((position) => position.page === P.nested && position.step === step)!
  const controls = page.getByTestId('present-controls')
  await expect(controls).toHaveAttribute('data-visible', '')

  // Direkte navigasjon til en side gir det første nøkkelbildet.
  await expectPosition(page, built, at(0), 'start')
  await page.getByTestId('present-next').click()
  await expectPosition(page, built, at(1), 'neste-knappen')
  await page.getByTestId('present-next').click()
  await expectPosition(page, built, at(2), 'neste-knappen')
  await page.getByTestId('present-prev').click()
  await expectPosition(page, built, at(1), 'forrige-knappen')

  const emptyArea = { position: { x: 5, y: 5 } }
  if (await isCoarse(page)) {
    // Et trykk med finger viser eller skjuler kontrollene, og endrer verken nøkkelbilde eller side.
    await presentView(page).click(emptyArea)
    await expectPosition(page, built, at(1), 'etter et trykk')
    await expect(controls).not.toHaveAttribute('data-visible', '')
    await presentView(page).click(emptyArea)
    await expect(controls).toHaveAttribute('data-visible', '')

    // Et sveip er neste og forrige nøkkelbilde.
    await swipePresentation(page, 1)
    await expectPosition(page, built, at(2), 'sveip til neste')
    await swipePresentation(page, -1)
    await expectPosition(page, built, at(1), 'sveip til forrige')
  } else {
    // Med mus er et klikk på sliden «neste», også i et smalt vindu.
    await presentView(page).click(emptyArea)
    await expectPosition(page, built, at(2), 'klikk med mus')
    await page.getByTestId('present-prev').click()
    await expectPosition(page, built, at(1), 'forrige-knappen')
  }

  // Fra det første nøkkelbildet går forrige til forrige side.
  await page.getByTestId('present-prev').click()
  await expectPosition(page, built, at(0), 'forrige-knappen')
  await page.getByTestId('present-prev').click()
  await expectPosition(page, built, positions.find((position) => position.page === P.stepsSection)!, 'forrige side')

  // Ingen sidelengs rulling i presentasjonen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.getByTestId('present-exit').click()
  await expect(page.getByTestId('editor')).toBeVisible()
})
