/**
 * Aksentpiller med bakgrunnseffekt i nøkkelbilder (§ 24.2 H): pillen har den
 * samme fargen mens den skrives, flyttes og tones, som når den står stille.
 *
 * Bakgrunnen er ensfarget, og pillen har bare lysstyrke og ikke noe fyll. Da er
 * fargen i den bakgrunnens ganget med faktoren, og en nedtonet pille er rett
 * linje mellom de to. Fargene måles i det nettleseren tegner.
 */

import { expect, test, type Page } from './fixtures'
import { watchForErrors } from './helpers'
import { deckOf, finish, frame, linear, present, pressAndFreeze, seek } from './keyframesMotion'
import { decodePng, type Bitmap } from './png'
import { presentView } from './stepsPlayer'
import { createTitledCard, createUntitledCard } from '../src/domain/content'
import type { Keyframe } from '../src/domain/keyframes/types'
import { createLeaf } from '../src/domain/layout'
import { createSlide } from '../src/domain/presentation'
import { NEUTRAL_THEME_SURFACE_EFFECTS } from '../src/domain/surfaceEffect'
import type { Presentation, RichDoc } from '../src/domain/types'

const BACKGROUND = [0x44, 0x55, 0x66]
const PILL = 1.5
const KORT = 'kortet'
const TEKST = `${KORT}#field:feltet`
const STEP = 20

const LONG = 'En lang overskrift som går over flere linjer. '.repeat(6).trim()
/** Tegnene i de tre avsnittene. */
const STEPS = 'Hvem er du?'.length + 'Brødtekst'.length + LONG.length

const DOC: RichDoc = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Hvem ' }, { type: 'text', text: 'er du?', marks: [{ type: 'italic' }] }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Brødtekst' }] },
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: LONG }] },
  ],
}

/** `card` er lysstyrken til det gjennomsiktige kortet rundt. 1 er et kort som ikke tegner noe. */
function pillDeck(card: number, keyframes: Keyframe[] | undefined, titled = false): Presentation {
  const content = titled ? createTitledCard('Kort') : createUntitledCard()
  const subfields = [{ ...content.body.subfields[0], id: 'feltet', doc: DOC }]
  const deck = deckOf(
    { ...createSlide({ root: createLeaf({ ...content, id: KORT, body: { ...content.body, subfields } }) }), ...(keyframes && { keyframes }) },
    {
      boxShadows: false,
      progressIndicator: false,
      cardEffects: {
        ...NEUTRAL_THEME_SURFACE_EFFECTS,
        card: { opacity: 0, blur: 0, brightness: card },
        accent: { opacity: 0, blur: 0, brightness: PILL },
      },
    },
  )
  const [cover, ...rest] = deck.slides
  if (cover.kind !== 'section') throw new Error('Dekket begynner ikke med en forside')
  const backgroundColor = `#${BACKGROUND.map((channel) => channel.toString(16)).join('')}`
  return { ...deck, slides: [{ ...cover, backgroundColor }, ...rest] }
}

const slideOf = (page: Page) => presentView(page).locator('.present__page[data-role="current"] .slide')

/** Midt i polstringen på hver side av pille nummer `index`, der ingen bokstav står. `line` er linjen i pillen, fra 0. */
async function pillColors(page: Page, index = 0, line = 0): Promise<{ left: number[]; right: number[] }> {
  const bitmap: Bitmap = decodePng(await slideOf(page).screenshot({ animations: 'allow' }))
  const points = await slideOf(page).evaluate((slide, [index, line]) => {
    const origin = slide.getBoundingClientRect()
    const heading = slide.querySelectorAll<HTMLElement>('.rd-heading')[index]
    const box = heading.getBoundingClientRect()
    const inset = (7 * origin.width) / 1600
    const middle = 2 + (line + 0.5) * parseFloat(getComputedStyle(heading).lineHeight)
    const y = (box.top + (middle * box.height) / heading.offsetHeight - origin.top) / origin.height
    return { left: { x: (box.left + inset - origin.left) / origin.width, y }, right: { x: (box.right - inset - origin.left) / origin.width, y } }
  }, [index, line])
  const at = ({ x, y }: { x: number; y: number }) => bitmap.at(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height)).slice(0, 3)
  return { left: at(points.left), right: at(points.right) }
}

/** Fargen til en pille med synligheten `shown` i et kort med lysstyrken `card` og den samme synligheten. */
function expectColor(drawn: number[], card: number, shown: number, where: string): void {
  const fade = (from: number, factor: number) => from * (1 - shown) + Math.min(255, from * factor) * shown
  const expected = BACKGROUND.map((channel) => fade(fade(channel, card), PILL))
  drawn.forEach((value, index) => expect(Math.abs(value - expected[index]), `${where}: ${drawn} mot ${expected}`).toBeLessThanOrEqual(3))
}

test.describe('aksentpiller med effekt i nøkkelbilder', { tag: '@omr-presentasjon' }, () => {
  for (const [name, card, titled] of [['uten kort', 1, false], ['i et gjennomsiktig kort', 1.25, false], ['i et gjennomsiktig kort med tittel', 1.25, true]] as const) {
    test(`fargen er den samme mens pillen skrives, flyttes og tones (${name})`, async ({ page }) => {
      const watcher = watchForErrors(page)
      await present(
        page,
        pillDeck(card, [
          frame('uskrevet', { [TEKST]: { written: false } }),
          frame('skrevet', { [TEKST]: { motion: linear(STEPS * STEP) } }),
          frame('flyttet', { [KORT]: { x: 40, motion: linear(1000) } }),
          frame('nedtonet', { [KORT]: { x: 40, opacity: 0.5, motion: linear(1000) } }),
          frame('borte', { [KORT]: { x: 40, opacity: 0, motion: linear(1000) } }),
        ], titled),
      )
      const check = async (shown: number, where: string) => {
        const { left, right } = await pillColors(page)
        expectColor(left, card, shown, `${where}, venstre`)
        expectColor(right, card, shown, `${where}, høyre`)
      }
      const plain = BACKGROUND.map((channel) => channel * card)
      const unwritten = (drawn: number[], where: string) =>
        drawn.forEach((value, index) => expect(Math.abs(value - plain[index]), `${where}: ${drawn} mot ${plain}`).toBeLessThanOrEqual(3))

      unwritten((await pillColors(page)).left, 'uskrevet')
      await pressAndFreeze(page, 'ArrowRight')
      // Midt i den rette teksten, og midt i den kursive, der kanten heller.
      for (const written of [2, 7]) {
        await seek(page, (written + 0.5) * STEP)
        const writing = await pillColors(page)
        expectColor(writing.left, card, 1, `etter ${written} tegn`)
        unwritten(writing.right, `det som ikke er skrevet etter ${written} tegn`)
      }
      // Tidlig på den andre linjen i den siste pillen: den første er hel, den tredje er tom.
      const secondLine = await slideOf(page).evaluate((slide) => {
        const text = slide.querySelectorAll('.rd-heading__text')[1].firstChild as Text
        const range = document.createRange()
        const top = (at: number) => {
          range.setStart(text, at)
          range.setEnd(text, at + 1)
          return range.getBoundingClientRect().top
        }
        return [...text.data].findIndex((_, at) => top(at) > top(0) + 5)
      })
      expect(secondLine).toBeGreaterThan(5)
      await seek(page, (STEPS - LONG.length + secondLine + 3.5) * STEP)
      const [first, next] = [await pillColors(page, 1, 0), await pillColors(page, 1, 1)]
      expectColor(first.left, card, 1, 'første linje, venstre')
      expectColor(first.right, card, 1, 'første linje, høyre')
      expectColor(next.left, card, 1, 'andre linje, venstre')
      unwritten(next.right, 'andre linje, høyre')
      await seek(page, STEPS * STEP - 1)
      await check(1, 'rett før siste tegn')
      await finish(page)
      await check(1, 'ferdig skrevet')

      await pressAndFreeze(page, 'ArrowRight')
      await seek(page, 500)
      await check(1, 'mens den flyttes')
      await finish(page)

      await pressAndFreeze(page, 'ArrowRight')
      for (const [ms, shown] of [[1, 1], [500, 0.75], [999, 0.5]]) {
        await seek(page, ms)
        await check(shown, `tones, ${ms} ms`)
      }
      await finish(page)
      await check(0.5, 'nedtonet')
      await pressAndFreeze(page, 'ArrowRight')
      await seek(page, 500)
      await check(0.25, 'på vei bort')
      await finish(page)
      expect((await pillColors(page)).left).toEqual(BACKGROUND)
      expect(watcher.errors).toEqual([])
    })
  }

  test('teksten står på nøyaktig samme sted med og uten nøkkelbilder', async ({ page }) => {
    const [cover, ordinarySlide] = pillDeck(1.25, undefined).slides
    const keyframedDeck = pillDeck(1.25, [frame('ordinær')])
    const view = await present(page, { ...keyframedDeck, slides: [cover, ordinarySlide, keyframedDeck.slides[1]] })
    // Teksten med pillene. Kortets egen ytterkant jevnes ut litt annerledes i et nøkkelbilde.
    const shot = async () => decodePng(await slideOf(page).locator('.subfields').screenshot())
    const ordinary = await shot()
    await expect(slideOf(page).locator('.rich-doc--pills')).toHaveCount(0)
    await page.keyboard.press('ArrowRight')
    await expect(slideOf(page).locator('.rich-doc--pills')).toHaveCount(1)
    await expect(view).not.toHaveAttribute('data-animating', /.*/)
    const keyframed = await shot()
    expect([keyframed.width, keyframed.height]).toEqual([ordinary.width, ordinary.height])
    let different = 0
    for (let y = 0; y < ordinary.height; y += 1) {
      for (let x = 0; x < ordinary.width; x += 1) {
        const [a, b] = [ordinary.at(x, y), keyframed.at(x, y)]
        if ([0, 1, 2].some((channel) => Math.abs(a[channel] - b[channel]) > 8)) different += 1
      }
    }
    expect(different).toBe(0)
  })
})
