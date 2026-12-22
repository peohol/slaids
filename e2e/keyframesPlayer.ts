/**
 * Spilleren i nettlesertestene av nøkkelbilder: hvor den er, hva den tegner, og
 * fasiten for det (`docs/KEYFRAMES_QA.md`).
 */

import { expect, type Locator, type Page } from './fixtures'
import { EXPECTED_ENTRIES, EXPECTED_KEYFRAMES, KEYFRAMES_DECK_PAGES, type ExpectedElement, type KeyframedPage, type KeyframesDeck } from './keyframesDeck'
import { presentView, slideZoneRects } from './stepsPlayer'

export type DrawnState = 'visible' | 'partial' | 'hidden'

/** Tilstanden fasiten gir hvert element i nøkkelbildet, uten gruppene, som ikke tegner noe selv. */
export function expectedStates({ elements }: KeyframesDeck, page: KeyframedPage, index: number): Record<string, DrawnState> {
  const row = EXPECTED_KEYFRAMES[page][index] as Record<string, ExpectedElement>
  return Object.fromEntries(
    Object.entries(elements[page])
      .filter(([name]) => !GROUPS.has(name))
      .map(([name, id]) => {
        const { hidden, opacity = 1 } = row[name] ?? {}
        return [id, hidden ? 'hidden' : opacity < 1 ? 'partial' : 'visible']
      }),
  )
}

const GROUPS: ReadonlySet<string> = new Set(['all', 'both', 'group', 'leftColumn', 'rightColumn'])

/** Tilstanden hvert element på den tegnede sliden har. */
export function drawnStates(slide: Locator): Promise<Record<string, DrawnState>> {
  return slide.evaluate((root) =>
    Object.fromEntries(
      [...root.querySelectorAll<HTMLElement>('[data-element-id]')].map((element) => [element.dataset.elementId!, element.dataset.elementState as DrawnState]),
    ),
  )
}

/** Soneboksene på sliden i `root` slik de er lagt ut, uten forskyvningen nøkkelbildet gir. */
export async function layoutOf(root: Locator): Promise<Record<string, number[]>> {
  const style = await root.page().addStyleTag({ content: '.slide-zone { translate: none !important }' })
  const rects = await slideZoneRects(root)
  await style.evaluate((node) => (node as Element).remove())
  return rects
}

/** Siden publikum ser. */
export const currentPage = (page: Page): Locator => presentView(page).locator('.present__page[data-role="current"]')

/** At spilleren tegner nøkkelbildet slik fasiten sier. */
export async function expectKeyframe(page: Page, built: KeyframesDeck, name: KeyframedPage, index: number): Promise<void> {
  const where = `${name}, nøkkelbilde ${index + 1}`
  await expect(presentView(page), where).toHaveAttribute('data-page', String(KEYFRAMES_DECK_PAGES[name]))
  await expect(presentView(page), where).toHaveAttribute('data-step', String(index))
  await expect.poll(() => drawnStates(currentPage(page)), where).toEqual(expectedStates(built, name, index))
}

/** Hvor spilleren er: `side:nøkkelbilde fase`, og `stanset` når den ikke går videre av seg selv. */
export async function position(page: Page): Promise<string> {
  const { page: number, step, playback, held } = (await presentView(page).evaluate((view) => ({ ...(view as HTMLElement).dataset }))) as Record<string, string>
  return `${number}:${Number(step) + 1} ${playback}${held === undefined ? '' : ' stanset'}`
}

/** Trykk tastene etter hverandre. */
export const press = (page: Page, ...keys: string[]) => keys.reduce((before, key) => before.then(() => page.keyboard.press(key)), Promise.resolve())

/** Så langt før og etter en frist det måles: tidtakere runder av til hele millisekunder. */
export const MARGIN_MS = 5

/** Spol klokken frem, og si hvor spilleren er da. */
export async function after(page: Page, ms: number): Promise<string> {
  await page.clock.fastForward(ms)
  return position(page)
}

/** Sidene med nøkkelbilder, i rekkefølgen de ligger i presentasjonen. */
const PAGES = Object.keys(EXPECTED_KEYFRAMES) as KeyframedPage[]

/**
 * Spill alle sidene med nøkkelbilder i takt med fasiten, fra det første
 * nøkkelbildet på forsiden til siden etter den siste. Klokken må være stanset.
 */
export async function playDeckForward(page: Page, built: KeyframesDeck): Promise<void> {
  for (const name of PAGES) {
    const number = KEYFRAMES_DECK_PAGES[name]
    const entries = EXPECTED_ENTRIES[name]
    await expectKeyframe(page, built, name, 0)
    for (const [index, { waitMs, totalMs }] of entries.entries()) {
      const to = index + 2
      if (waitMs === null) {
        expect(await position(page), `${name}, før nøkkelbilde ${to}`).toBe(`${number}:${to - 1} rest`)
        await press(page, 'ArrowRight')
      } else {
        if (waitMs > 0) expect(await after(page, waitMs - MARGIN_MS), `${name}, venter på nøkkelbilde ${to}`).toBe(`${number}:${to - 1} waiting`)
        await page.clock.fastForward(MARGIN_MS * 2)
      }
      expect(await after(page, totalMs - MARGIN_MS), `${name}, på vei til nøkkelbilde ${to}`).toBe(`${number}:${to} moving`)
      // Alt er i måltilstanden mens det beveger seg.
      await expectKeyframe(page, built, name, index + 1)
      const next = entries[index + 1]
      const arrived = await after(page, MARGIN_MS * 2)
      // Uten ventetid går den rett videre.
      if (next?.waitMs !== 0) expect(arrived, `${name}, i nøkkelbilde ${to}`).toBe(`${number}:${to} ${next?.waitMs ? 'waiting' : 'rest'}`)
    }
    // Det siste nøkkelbildet går aldri videre av seg selv.
    expect(await after(page, 60_000)).toBe(`${number}:${entries.length + 1} rest`)
    await press(page, 'ArrowRight')
  }
}

/** Gå hele veien tilbake, ett nøkkelbilde om gangen. */
export async function playDeckBack(page: Page, built: KeyframesDeck): Promise<void> {
  for (const name of [...PAGES].reverse()) {
    const last = EXPECTED_ENTRIES[name].length
    for (let index = last; index >= 0; index -= 1) {
      const at = `${KEYFRAMES_DECK_PAGES[name]}:${index + 1}`
      const where = `${name}, tilbake i nøkkelbilde ${index + 1}`
      await press(page, 'ArrowLeft')
      await expectKeyframe(page, built, name, index)
      // Det siste nøkkelbildet på en side man kommer bakfra til, vises straks. Ellers
      // spilles overgangen tilbake på 300 ms, også skrivingen, og blir stående.
      expect(await after(page, 300 - MARGIN_MS), where).toBe(index === last ? `${at} rest stanset` : `${at} moving stanset`)
      expect(await after(page, 2 * MARGIN_MS), where).toBe(`${at} rest stanset`)
    }
  }
}
