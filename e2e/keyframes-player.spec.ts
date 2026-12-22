/**
 * Avspillingen av nøkkelbilder i presentasjonsmodus (§ 24.2 G og O), med
 * testpresentasjonen fra `docs/KEYFRAMES_QA.md`.
 *
 * Klokken styres av testen. Den går bare når testen lar den gå, så hver
 * overgang og ventetid kan prøves på millisekundet, og en foreldet hendelse
 * ville vist seg når klokken spoles langt frem.
 */

import { expect, test, type Page } from './fixtures'
import { openImportedDeck } from './deckArchive'
import { IMAGE_FILES } from './deckParts'
import { stage, watchForErrors } from './helpers'
import { STRIPES } from './keyframesMotion'
import {
  EXPECTED_ENTRIES,
  EXPECTED_KEYFRAMES,
  KEYFRAMES_DECK_PAGES,
  buildKeyframesDeck,
  type KeyframedPage,
  type KeyframesDeck,
} from './keyframesDeck'
import { MARGIN_MS, after, currentPage, playDeckBack, playDeckForward, position, press } from './keyframesPlayer'
import { decodePng, worstDifference } from './png'
import { presentView, slideZoneRects } from './stepsPlayer'
import { TITLED_CARD_STYLES } from '../src/domain/constants'
import { setSectionBackgroundColor } from '../src/domain/commands'

/** Åpne presentasjonen og vis den fra `name`, med klokken stanset. */
async function presentFrom(page: Page, name: KeyframedPage | 'plain', built: KeyframesDeck = buildKeyframesDeck()): Promise<KeyframesDeck> {
  await page.clock.install()
  await openImportedDeck(page, built.deck, 'nokkelbilder.slaids', IMAGE_FILES)
  await page.getByTestId('filmstrip-item').nth(KEYFRAMES_DECK_PAGES[name] - 1).getByTestId('filmstrip-thumb').click()
  await expect(stage(page)).toBeVisible()
  await page.clock.pauseAt(new Date(Date.now() + 60_000))
  await page.getByTestId('present').click()
  await expect(presentView(page)).toHaveAttribute('data-page', String(KEYFRAMES_DECK_PAGES[name]))
  return built
}

test('testpresentasjonen spilles i takt med fasiten, og hvert nøkkelbilde tegnes likt begge veier', { tag: '@omr-presentasjon' }, async ({ page }) => {
  const watcher = watchForErrors(page)
  const built = await presentFrom(page, 'cover')
  await playDeckForward(page, built)
  // Den siste siden med nøkkelbilder ligger rett foran den uten.
  await expect(presentView(page)).toHaveAttribute('data-page', String(KEYFRAMES_DECK_PAGES.plain))
  await expect(currentPage(page).locator('[data-element-id]')).toHaveCount(0)
  await playDeckBack(page, built)
  expect(watcher.errors).toEqual([])
})

test('et trykk under en overgang fullfører bare den, og fem trykk går gjennom referansesekvensen', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
  await presentFrom(page, 'reference')
  // Uten hast: skrivingen begynner av seg selv når tittelen er på plass.
  await press(page, 'ArrowRight')
  expect(await after(page, 150)).toBe('2:2 moving')
  await press(page, 'ArrowRight')
  expect(await after(page, 1)).toBe('2:3 moving')
  await page.clock.fastForward(1000)
  await press(page, 'ArrowRight')
  expect(await after(page, 60_000)).toBe('2:3 rest')
  for (const number of [4, 5, 6, 7]) {
    await press(page, 'ArrowRight')
    expect(await after(page, 300 + MARGIN_MS)).toBe(`2:${number} rest`)
  }
  await press(page, 'ArrowRight')
  expect(await position(page)).toBe('3:1 rest')

  // Forrige står når den kommer frem, også der neste ellers går av seg selv.
  await press(page, 'Home', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight')
  expect(await position(page)).toBe('1:3 rest')
  await press(page, 'ArrowRight', 'ArrowRight')
  await page.clock.fastForward(300 + MARGIN_MS)
  expect(await after(page, 500)).toBe('2:3 moving')
  await press(page, 'ArrowLeft')
  expect(await after(page, 300 + MARGIN_MS)).toBe('2:2 rest stanset')
  expect(await after(page, 60_000)).toBe('2:2 rest stanset')
  // Neste tar den opp igjen.
  await press(page, 'ArrowRight')
  expect(await after(page, 2000 - MARGIN_MS)).toBe('2:3 moving')
})

test('forrige, hopp og avslutning midt i en automatisk serie etterlater ingenting', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
  const watcher = watchForErrors(page)
  await presentFrom(page, 'automatic')
  await page.clock.fastForward(1)
  expect(await after(page, 300 + MARGIN_MS)).toBe('8:2 waiting')
  await press(page, 'ArrowLeft')
  expect(await after(page, 60_000)).toBe('8:1 rest stanset')

  // Raske trykk mens klokken står: 1 → 2, ferdig, → 3, ← 2, ← 1, ferdig, → 2, ferdig, → 3, ← 2.
  await press(page, 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft')
  expect(await position(page)).toBe('8:2 moving stanset')
  expect(await after(page, 60_000)).toBe('8:2 rest stanset')

  // `End` går til siste side og `Home` til den første, uten overgang.
  await press(page, 'End')
  expect(await position(page)).toBe(`${KEYFRAMES_DECK_PAGES.references}:1 rest stanset`)
  await press(page, 'Home')
  expect(await after(page, 60_000)).toBe('1:1 rest')

  await page.keyboard.press('Escape')
  await expect(presentView(page)).toHaveCount(0)
  await page.getByTestId('filmstrip-item').nth(KEYFRAMES_DECK_PAGES.automatic - 1).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('present').click()
  await page.clock.fastForward(1)
  expect(await position(page)).toBe('8:2 moving')
  await page.keyboard.press('Escape')
  await expect(presentView(page)).toHaveCount(0)
  await page.clock.fastForward(60_000)
  await expect(presentView(page)).toHaveCount(0)
  expect(watcher.errors).toEqual([])
})

/** Soneboksene slik de er lagt ut, uten forskyvningen nøkkelbildet gir. */
async function layoutOf(page: Page): Promise<Record<string, number[]>> {
  const style = await page.addStyleTag({ content: '.slide-zone { translate: none !important }' })
  const rects = await slideZoneRects(presentView(page))
  await style.evaluate((node) => (node as Element).remove())
  return rects
}

test.describe('bildet', () => {
  // Sliden i sin egen størrelse, så kantene på sonene faller på hele piksler.
  test.use({ viewport: { width: 1600, height: 900 } })

  for (const style of TITLED_CARD_STYLES) {
    test(`hvert nøkkelbilde er det samme bildet spilt, spolt tilbake og uten bevegelse (${style})`, { tag: '@omr-presentasjon' }, async ({ page }) => {
      const built = buildKeyframesDeck(style)
      // En stille bakgrunn, så bildene kan sammenlignes piksel for piksel.
      const still = setSectionBackgroundColor(built.deck, built.slideIds.cover, STRIPES)
      if (!still.ok) throw new Error(still.error.message)
      await presentFrom(page, 'reference', { ...built, deck: still.value })
      const count = EXPECTED_KEYFRAMES.reference.length
      const picture = () => currentPage(page).screenshot()
      // Hvert element merkes, så et element som monteres på nytt, er uten merket.
      await currentPage(page).evaluate((root) => root.querySelectorAll('*').forEach((element) => Object.assign(element, { sameAsFirst: true })))

      const [first, zones] = [await picture(), await layoutOf(page)]
      const played = [first]
      for (let number = 2; number <= count; number += 1) {
        const { waitMs, totalMs } = EXPECTED_ENTRIES.reference[number - 2]
        if (waitMs === null) await press(page, 'ArrowRight')
        else await page.clock.fastForward(waitMs + 1)
        await page.clock.fastForward(totalMs + MARGIN_MS)
        await expect(presentView(page)).toHaveAttribute('data-step', String(number - 1))
        expect(await layoutOf(page), `sonene i nøkkelbilde ${number}`).toEqual(zones)
        played.push(await picture())
      }
      expect(await currentPage(page).evaluate((root) => [...root.querySelectorAll('*')].filter((element) => !('sameAsFirst' in element)).length)).toBe(0)

      // Det samme bildet kan ha noen få piksler i en bokstav tegnet et hakk annerledes.
      const same = (index: number, other: Buffer, how: string) =>
        expect(worstDifference(decodePng(other), decodePng(played[index])), `nøkkelbilde ${index + 1}, ${how}`).toBeLessThanOrEqual(12)
      for (let index = count - 2; index >= 0; index -= 1) {
        await press(page, 'ArrowLeft')
        expect(await after(page, 300 + MARGIN_MS)).toBe(`2:${index + 1} rest stanset`)
        same(index, await picture(), 'spolt tilbake')
      }

      await page.emulateMedia({ reducedMotion: 'reduce' })
      await press(page, 'ArrowRight')
      // Rytmen består: tiden bevegelsen ville tatt, går før det neste kommer av seg selv.
      expect(await position(page)).toBe('2:2 waiting')
      same(1, await picture(), 'uten bevegelse')
      expect(await after(page, 300 - MARGIN_MS)).toBe('2:2 waiting')
      expect(await after(page, 2 * MARGIN_MS)).toBe('2:3 rest')
      same(2, await picture(), 'uten bevegelse')
      for (let index = 3; index < count; index += 1) {
        await press(page, 'ArrowRight')
        expect(await position(page)).toBe(`2:${index + 1} rest`)
        same(index, await picture(), 'uten bevegelse')
      }
    })
  }
})
