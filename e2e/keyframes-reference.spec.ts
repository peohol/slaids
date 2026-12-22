/**
 * Referansesekvensen (IMPLEMENTATION_PLAN.md § 24.2 O), bygget gjennom flaten
 * slik en person gjør det, og holdt mot fasiten i `docs/KEYFRAMES_QA.md`:
 * dokumentet som lagres, scenen, forhåndsvisningen og presentasjonen.
 */

import { expect, test, type Locator, type Page } from './fixtures'
import { waitForSaved, watchForErrors } from './helpers'
import { EXPECTED_KEYFRAMES, KEYFRAMES_DECK_PAGES } from './keyframesDeck'
import { badge, openKeyframes, playTo, row, viewport } from './keyframesHelpers'
import { drawnStates, expectKeyframe, expectedStates, layoutOf } from './keyframesPlayer'
import { presentView } from './stepsPlayer'
import type { ContentSlide, Presentation } from '../src/domain/types'

/** Dokumentet slik det ligger lagret på maskinen. */
async function storedDeck(page: Page): Promise<Presentation> {
  await waitForSaved(page)
  return page.evaluate(async () => {
    const wait = <T,>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    const database = await wait(indexedDB.open('slaids'))
    const [{ data }] = await wait(database.transaction('presentations').objectStore('presentations').getAll())
    database.close()
    return data as Presentation
  })
}

const referenceSlide = (deck: Presentation) => deck.slides[KEYFRAMES_DECK_PAGES.reference - 1] as ContentSlide
const states = (deck: Presentation) => referenceSlide(deck).keyframes!.map(({ entry, elements }) => ({ entry, elements }))

const thumb = (page: Page, number: number) => page.getByTestId('keyframe-thumb').nth(number - 1)

test('referansesekvensen bygges i flaten, lagres som fasiten og vises likt overalt', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
  test.slow()
  const watcher = watchForErrors(page)
  const { built, reference } = await openKeyframes(page, 'reference', { bare: true })
  const choose = (id: string) => row(page, id).click()
  /** Trykk på ett av valgene i en gruppe. */
  const pick = (group: string, name: string) => page.getByTestId(`keyframe-${group}`).getByText(name, { exact: true }).click()
  /** Et nytt nøkkelbilde etter det siste. Det er likt det foregående til noe endres. */
  const next = async (number: number): Promise<void> => {
    await page.getByTestId('keyframe-add').click()
    await expect(badge(page)).toHaveText(`Nøkkelbilde ${number} av ${number}`)
  }

  const zones = await layoutOf(viewport(page))
  // Bildet og kortet.
  expect(Object.keys(zones)).toHaveLength(2)
  /** Sonene ligger der de lå før sliden fikk nøkkelbilder, på en halv piksel nær. */
  const expectZones = async (root: Locator, where: string): Promise<void> => {
    const drawn = await layoutOf(root)
    expect(Object.keys(drawn), where).toEqual(Object.keys(zones))
    for (const [id, box] of Object.entries(zones)) {
      for (const [side, value] of box.entries()) expect(Math.abs(drawn[id][side] - value), `${where}, sone ${id}`).toBeLessThanOrEqual(0.5)
    }
  }

  // 1: Tom slide. Alt er skjult, og står der det skal komme fra.
  await page.getByTestId('keyframes-begin').click()
  await expect(badge(page)).toHaveText('Nøkkelbilde 1 av 1')
  await choose(reference.title)
  await pick('visibility', 'Skjul')
  await page.getByTestId('keyframe-edge-left').click()
  await choose(reference.titleText)
  await pick('written', 'Uskrevet')
  for (const id of [reference.image, reference.card]) {
    await choose(id)
    await pick('preset', 'Før landing')
  }
  await choose(reference.panel)
  await pick('panel', 'Trukket ned')
  // De to tekstene velges sammen.
  await choose(reference.panelText)
  await row(page, reference.text).click({ modifiers: ['Shift'] })
  await pick('visibility', 'Skjul')

  // 2: Tittelpillen glir inn fra venstre mens den toner inn.
  await next(2)
  await choose(reference.title)
  await pick('visibility', 'Vis')
  await page.getByTestId('theme-group-keyframe-offset-reset').click()

  // 3: Tittelen skrives av seg selv, på to sekunder, raskt først.
  await next(3)
  await choose(reference.titleText)
  await pick('written', 'Skrevet')
  await page.getByTestId('keyframe-path-keyframe').click()
  await pick('start', 'Automatisk')
  await page.getByTestId('keyframe-duration').fill('2')
  await page.getByTestId('keyframe-duration').press('Enter')
  await page.getByTestId('keyframe-easing').getByLabel('Myk avslutning').click()

  // 4 og 5: Bildet og kortet lander.
  await next(4)
  await choose(reference.image)
  await pick('preset', 'Normal')
  await next(5)
  await choose(reference.card)
  await pick('preset', 'Normal')

  // 6: Tittelpanelet spretter opp.
  await next(6)
  await choose(reference.panel)
  await pick('panel', 'Oppe')
  await page.getByTestId('keyframe-path-keyframe').click()
  await page.getByTestId('keyframe-easing').getByLabel('Sprett').click()

  // 7: De to tekstene toner inn samtidig.
  await next(7)
  await choose(reference.panelText)
  await row(page, reference.text).click({ modifiers: ['Shift'] })
  await pick('visibility', 'Vis')

  // Fasiten er sekvensen i testpresentasjonen, skrevet for hånd i lagringsformatet.
  const answer = states(built.deck)
  const saved = await storedDeck(page)
  expect(states(saved)).toEqual(answer)

  // Bare y på bildet i nøkkelbilde 4: alt annet i dokumentet står.
  await thumb(page, 4).click()
  await choose(reference.image)
  await page.getByTestId('keyframe-y').fill('25')
  await page.getByTestId('keyframe-y').press('Enter')
  const changed = await storedDeck(page)
  const want = structuredClone(saved)
  const fourth = referenceSlide(want).keyframes![3]
  fourth.elements = { ...fourth.elements, [reference.image]: { y: 25 } }
  expect({ ...changed, updatedAt: null }).toEqual({ ...want, updatedAt: null })
  await page.getByTestId('undo').click()
  expect(states(await storedDeck(page))).toEqual(answer)

  // Scenen i hvert nøkkelbilde, valgt direkte i filmstripen.
  const count = EXPECTED_KEYFRAMES.reference.length
  for (let index = count - 1; index >= 0; index -= 1) {
    await thumb(page, index + 1).click()
    await expect(viewport(page)).toHaveAttribute('data-keyframe-preview', String(index + 1))
    await expect.poll(() => drawnStates(viewport(page)), `scenen, nøkkelbilde ${index + 1}`).toEqual(expectedStates(built, 'reference', index))
    await expectZones(viewport(page), `scenen, nøkkelbilde ${index + 1}`)
  }
  // Det andre nøkkelbildet går videre av seg selv, så avspillingen stopper aldri i det.
  const stops = [2, 3, 4, 5, 6]
  // Forhåndsvisningen.
  await page.getByTestId('keyframe-play-from-start').click()
  for (const index of stops) {
    await playTo(page, index + 1)
    await expect.poll(() => drawnStates(viewport(page)), `forhåndsvisningen, nøkkelbilde ${index + 1}`).toEqual(expectedStates(built, 'reference', index))
  }
  await page.keyboard.press('Escape')
  // Presentasjonen: ett trykk til hvert sted den stopper.
  await page.getByTestId('present').click()
  await expectKeyframe(page, built, 'reference', 0)
  for (const index of stops) {
    await page.keyboard.press('ArrowRight')
    await expect(presentView(page)).toHaveAttribute('data-playback', 'rest')
    await expectKeyframe(page, built, 'reference', index)
    await expectZones(presentView(page), `presentasjonen, nøkkelbilde ${index + 1}`)
  }
  await page.keyboard.press('ArrowRight')
  await expectKeyframe(page, built, 'opacity', 0)
  expect(watcher.errors).toEqual([])
})
