/**
 * Bildene i en sideovergang (`IMPLEMENTATION_PLAN.md` § 24.1 B): siden som
 * forlates, blinker ikke før toningen, og den nye siden har bildet sitt før den
 * begynner å synes. Prøvd med ekte filer i en ekte nettleser, fordi et blink er
 * noe nettleseren gjør mens et bilde hentes og dekodes.
 */

import { expect, test, type Page } from './fixtures'
import { openImportedDeck } from './deckArchive'
import { IMAGE_ASSET, IMAGE_FILES } from './deckParts'
import { stage } from './helpers'
import { playerSettled, presentView } from './stepsPlayer'
import { createImage } from '../src/domain/content'
import { createLeaf } from '../src/domain/layout'
import { createPresentation, createSlide } from '../src/domain/presentation'
import type { Presentation, SlideTransitionKind } from '../src/domain/types'

interface Seen {
  /** Bilder i overgangen der siden som forlates, ikke viste det samme, ferdige bildet som før. */
  leavingWithoutPicture: number
  /** Bilder der toningen var i gang uten at den nye siden hadde bildet sitt. */
  fadingWithoutPicture: number
  transition: number
  /** Indikatoren på den nye siden i det første bildet, som andel av slidens bredde. */
  progressAtStart: number | null
}

/** Bla med `key`, og se på hvert bilde nettleseren tegner til overgangen er ferdig. */
async function turnPage(page: Page, key: string): Promise<Seen> {
  await presentView(page).evaluate((root) => {
    const seen: Seen = { leavingWithoutPicture: 0, fadingWithoutPicture: 0, transition: 0, progressAtStart: null }
    const layer = (role: string) => root.querySelector(`.present__page[data-role="${role}"]`)
    const picture = (role: string) => layer(role)?.querySelector<HTMLImageElement>('.image-panel__img') ?? null
    const shown = (image: HTMLImageElement | null) => image !== null && image.complete && image.naturalWidth > 0
    const before = picture('current')
    const look = () => {
      if (layer('leaving')) {
        seen.transition++
        if (picture('leaving') !== before || !shown(picture('leaving'))) seen.leavingWithoutPicture++
        if (!root.querySelector('.present__pages[data-waiting]') && !shown(picture('current'))) seen.fadingWithoutPicture++
        const fill = layer('current')?.querySelector('[data-testid="slide-progress-fill"]')
        if (fill) seen.progressAtStart ??= fill.getBoundingClientRect().width / root.querySelector('.slide')!.getBoundingClientRect().width
      }
      requestAnimationFrame(look)
    }
    look()
    ;(window as unknown as { seen: Seen }).seen = seen
  })
  await page.keyboard.press(key)
  await expect.poll(() => page.evaluate(() => (window as unknown as { seen: Seen }).seen.transition)).toBeGreaterThan(0)
  await playerSettled(page)
  return page.evaluate(() => (window as unknown as { seen: Seen }).seen)
}

for (const kind of ['crossfade', 'fade-through'] satisfies SlideTransitionKind[]) {
  test(`bildene står i ro før og under overgangen (${kind})`, { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
    const base = createPresentation({ title: 'Bilder i overganger' })
    const slides = [1, 2, 3].map(() => createSlide({ hasTitle: false, root: createLeaf(createImage(IMAGE_ASSET.id)) }))
    const deck: Presentation = { ...base, transition: { kind, durationMs: 400 }, slides: [base.slides[0], ...slides], assets: [IMAGE_ASSET] }
    await openImportedDeck(page, deck, 'bilder.slaids', IMAGE_FILES)
    await expect(stage(page)).toBeVisible()
    await page.getByTestId('filmstrip-item').nth(1).getByTestId('filmstrip-thumb').click()
    await page.getByTestId('present').click()
    await expect(presentView(page).locator('.image-panel__img')).toBeVisible()

    // Side 2 → 3 → 4 og tilbake: siden som forlates, er også en som selv kom inn med en overgang.
    // Indikatoren begynner der den sto: side 2, 3 og 4 av fire står på 1/3, 2/3 og 3/3.
    for (const [key, from] of [['ArrowRight', 1 / 3], ['ArrowRight', 2 / 3], ['ArrowLeft', 1]] as const) {
      const seen = await turnPage(page, key)
      expect(seen, `${key} fra ${from}`).toMatchObject({ leavingWithoutPicture: 0, fadingWithoutPicture: 0 })
      expect(seen.progressAtStart, 'indikatoren hopper ikke').toBeCloseTo(from, 1)
    }
  })
}
