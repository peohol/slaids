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
import { TITLED_CARD_STYLES, type TitledCardStyle } from '../src/domain/constants'
import type { Presentation, RichDoc } from '../src/domain/types'

const BACKGROUND = [0x44, 0x55, 0x66]
const CARD = [0x55, 0x66, 0x77]
const PILL = 1.5
const hex = (color: readonly number[]) => `#${color.map((channel) => channel.toString(16)).join('')}`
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

/** Kortet rundt pillene. Uten valg er det gjennomsiktig og tegner ingenting. */
interface Card {
  brightness?: number
  opacity?: number
  /** Utformingen av et kort med tittel, som alltid er hvitt. Uten er det et kort uten tittel i fargen `CARD`. */
  titled?: TitledCardStyle
  shadows?: boolean
}

function pillDeck({ brightness = 1, opacity = 0, titled, shadows = false }: Card, keyframes?: Keyframe[]): Presentation {
  const content = titled ? createTitledCard('Kort') : createUntitledCard(hex(CARD))
  const subfields = [{ ...content.body.subfields[0], id: 'feltet', doc: DOC }]
  const deck = deckOf(
    { ...createSlide({ root: createLeaf({ ...content, id: KORT, body: { ...content.body, subfields } }) }), ...(keyframes && { keyframes }) },
    {
      boxShadows: shadows,
      ...(titled && { titledCardStyle: titled }),
      progressIndicator: false,
      cardEffects: {
        ...NEUTRAL_THEME_SURFACE_EFFECTS,
        card: { opacity, blur: 0, brightness },
        accent: { opacity: 0, blur: 0, brightness: PILL },
      },
    },
  )
  const [cover, ...rest] = deck.slides
  if (cover.kind !== 'section') throw new Error('Dekket begynner ikke med en forside')
  return { ...deck, slides: [{ ...cover, backgroundColor: hex(BACKGROUND) }, ...rest] }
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

/** Kortflaten like innenfor over- og underkanten, midt på, der verken tekst eller piller står. */
async function cardColors(page: Page): Promise<{ top: number[]; bottom: number[] }> {
  const bitmap = decodePng(await slideOf(page).screenshot({ animations: 'allow' }))
  const [x, top, bottom] = await slideOf(page).evaluate((slide) => {
    const origin = slide.getBoundingClientRect()
    const box = (slide.querySelector('.card-body') ?? slide.querySelector('.zone-content--card'))!.getBoundingClientRect()
    const inset = (6 * origin.width) / 1600
    return [box.left + box.width / 2 - origin.left, box.top + inset - origin.top, box.bottom - inset - origin.top]
  })
  const at = (y: number) => bitmap.at(Math.floor(x), Math.floor(y)).slice(0, 3)
  return { top: at(top), bottom: at(bottom) }
}

/** Hvor mange piksler som er synlig ulike i to like store bilder. */
function differing(one: Bitmap, other: Bitmap): number {
  expect([other.width, other.height]).toEqual([one.width, one.height])
  let count = 0
  for (let y = 0; y < one.height; y += 1) {
    for (let x = 0; x < one.width; x += 1) {
      const [a, b] = [one.at(x, y), other.at(x, y)]
      if ([0, 1, 2].some((channel) => Math.abs(a[channel] - b[channel]) > 8)) count += 1
    }
  }
  return count
}

/**
 * Spill bevegelsen `key` starter i vanlig fart, og tell hvor mye som er tegnet
 * av teksten i hvert bilde nettleseren viser. Et stillbilde med stoppet tid
 * viser ikke et lag som mangler bare mens det tegnes på nytt. Annethvert punkt
 * i hver retning holder.
 */
async function playedInk(page: Page, key: string): Promise<number[]> {
  const area = await slideOf(page).locator('.rich-doc--pills').evaluate((text) => {
    const { left, top, right, bottom } = text.getBoundingClientRect()
    return { left: left / innerWidth, top: top / innerHeight, right: right / innerWidth, bottom: bottom / innerHeight }
  })
  const pictures: { at: number; data: string }[] = []
  const client = await page.context().newCDPSession(page)
  client.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    pictures.push({ at: metadata.timestamp ?? 0, data })
    // Et bilde kan komme idet opptaket stoppes. Da er det ingen igjen å kvittere til.
    client.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  await client.send('Page.startScreencast', { format: 'png' })
  await page.keyboard.press(key)
  await expect(presentView(page)).toHaveAttribute('data-animating', /.*/)
  await expect(presentView(page)).not.toHaveAttribute('data-animating', /.*/, { timeout: 15_000 })
  await client.send('Page.stopScreencast')
  await client.detach()
  // Bildene pakkes hver for seg og kan komme i feil rekkefølge.
  return pictures.sort((one, other) => one.at - other.at).map(({ data }) => {
    const bitmap = decodePng(Buffer.from(data, 'base64'))
    let ink = 0
    for (let y = Math.ceil(area.top * bitmap.height); y < area.bottom * bitmap.height; y += 2) {
      for (let x = Math.ceil(area.left * bitmap.width); x < area.right * bitmap.width; x += 2) {
        if (bitmap.at(x, y).some((value, channel) => channel < 3 && Math.abs(value - BACKGROUND[channel]) > 3)) ink += 1
      }
    }
    return ink
  })
}

/** Fargen til en pille med synligheten `shown` i et kort med lysstyrken `card` og den samme synligheten. */
function expectColor(drawn: number[], card: number, shown: number, where: string): void {
  const fade = (from: number, factor: number) => from * (1 - shown) + Math.min(255, from * factor) * shown
  const expected = BACKGROUND.map((channel) => fade(fade(channel, card), PILL))
  drawn.forEach((value, index) => expect(Math.abs(value - expected[index]), `${where}: ${drawn} mot ${expected}`).toBeLessThanOrEqual(3))
}

test.describe('aksentpiller med effekt i nøkkelbilder', { tag: '@omr-presentasjon' }, () => {
  for (const [name, card, titled] of [['uten kort', 1, undefined], ['i et gjennomsiktig kort', 1.25, undefined], ['i et gjennomsiktig kort med tittel', 1.25, 'joined']] as const) {
    test(`fargen er den samme mens pillen skrives, flyttes og tones (${name})`, async ({ page }) => {
      const watcher = watchForErrors(page)
      await present(
        page,
        pillDeck({ brightness: card, titled }, [
          frame('uskrevet', { [TEKST]: { written: false } }),
          frame('skrevet', { [TEKST]: { motion: linear(STEPS * STEP) } }),
          frame('flyttet', { [KORT]: { x: 40, motion: linear(1000) } }),
          frame('nedtonet', { [KORT]: { x: 40, opacity: 0.5, motion: linear(1000) } }),
          frame('borte', { [KORT]: { x: 40, opacity: 0, motion: linear(1000) } }),
        ]),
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

  test('ingenting av teksten blinker mens den skrives og tones i vanlig fart', async ({ page }) => {
    await present(
      page,
      pillDeck({}, [
        frame('uskrevet', { [TEKST]: { written: false } }),
        frame('skrevet', { [TEKST]: { motion: linear(3000) } }),
        frame('nedtonet', { [KORT]: { opacity: 0.5, motion: linear(1000) } }),
      ]),
    )
    const written = await playedInk(page, 'ArrowRight')
    expect(written.length, 'bilder av skrivingen').toBeGreaterThan(10)
    // Det som er skrevet, blir stående: hvert bilde har minst like mye som det før.
    const lost = written.filter((ink, index) => ink < Math.max(0, ...written.slice(0, index)) * 0.98)
    expect(lost, `mangler tekst: ${written.join(' ')}`).toEqual([])
    const faded = await playedInk(page, 'ArrowRight')
    expect(faded.length, 'bilder av toningen').toBeGreaterThan(5)
    // Et punkt helt i kanten av en bokstav kan falle under grensen når det er halvt tonet.
    const whole = Math.max(...written)
    expect(faded.filter((ink) => ink < whole * 0.9), `mangler tekst: ${faded.join(' ')}`).toEqual([])
  })

  for (const titled of [undefined, ...TITLED_CARD_STYLES]) {
    for (const opacity of [1, 0.5]) {
      const name = `${titled ? `kort med tittel, ${titled}` : 'kort uten tittel'}, ${opacity === 1 ? 'heldekkende' : 'gjennomsiktig uten filter'}`
      test(`kortet bak pillen tones sammen med den (${name})`, async ({ page }) => {
        await present(
          page,
          pillDeck({ opacity, titled }, [
            frame('ordinær'),
            frame('nedtonet', { [KORT]: { opacity: 0.5, motion: linear(1000) } }),
            frame('borte', { [KORT]: { opacity: 0, motion: linear(1000) } }),
          ]),
        )
        const fill = titled ? [255, 255, 255] : CARD
        const check = async (shown: number, where: string) => {
          const card = BACKGROUND.map((channel, index) => channel + (fill[index] - channel) * opacity * shown)
          const pill = card.map((channel) => channel * (1 - shown) + Math.min(255, channel * PILL) * shown)
          const close = (drawn: number[], expected: number[], part: string) =>
            drawn.forEach((value, index) => expect(Math.abs(value - expected[index]), `${part}, ${where}: ${drawn} mot ${expected}`).toBeLessThanOrEqual(3))
          const edges = await cardColors(page)
          close(edges.top, card, 'kortet øverst')
          close(edges.bottom, card, 'kortet nederst')
          close((await pillColors(page)).left, pill, 'pillen')
        }
        await check(1, 'i ro')
        await pressAndFreeze(page, 'ArrowRight')
        for (const [ms, shown] of [[1, 1], [500, 0.75], [999, 0.5]]) {
          await seek(page, ms)
          await check(shown, `${ms} ms`)
        }
        await finish(page)
        await check(0.5, 'nedtonet')
        await pressAndFreeze(page, 'ArrowRight')
        await seek(page, 500)
        await check(0.25, 'på vei bort')
      })
    }
  }

  for (const titled of [undefined, ...TITLED_CARD_STYLES]) {
    test(`et heldekkende kort med piller tegnes i ro som uten nøkkelbilder (${titled ?? 'uten tittel'})`, async ({ page }) => {
      const card: Card = { opacity: 1, titled, shadows: true }
      const [cover, ordinarySlide] = pillDeck(card).slides
      const keyframed = pillDeck(card, [frame('ordinær')])
      const view = await present(page, { ...keyframed, slides: [cover, ordinarySlide, keyframed.slides[1]] })
      const shot = async () => decodePng(await slideOf(page).screenshot())
      const before = await shot()
      await page.keyboard.press('ArrowRight')
      await expect(slideOf(page).locator('.rich-doc--pills')).toHaveCount(1)
      await expect(view).not.toHaveAttribute('data-animating', /.*/)
      // Kantpikslene langs kortet jevnes ut litt annerledes i et nøkkelbilde.
      expect(differing(before, await shot()) / (before.width * before.height)).toBeLessThan(0.005)
    })
  }

  test('teksten står på nøyaktig samme sted med og uten nøkkelbilder', async ({ page }) => {
    const [cover, ordinarySlide] = pillDeck({ brightness: 1.25 }).slides
    const keyframedDeck = pillDeck({ brightness: 1.25 }, [frame('ordinær')])
    const view = await present(page, { ...keyframedDeck, slides: [cover, ordinarySlide, keyframedDeck.slides[1]] })
    // Teksten med pillene. Kortets egen ytterkant jevnes ut litt annerledes i et nøkkelbilde.
    const shot = async () => decodePng(await slideOf(page).locator('.subfields').screenshot())
    const ordinary = await shot()
    await expect(slideOf(page).locator('.rich-doc--pills')).toHaveCount(0)
    await page.keyboard.press('ArrowRight')
    await expect(slideOf(page).locator('.rich-doc--pills')).toHaveCount(1)
    await expect(view).not.toHaveAttribute('data-animating', /.*/)
    const keyframed = await shot()
    expect(differing(ordinary, keyframed)).toBe(0)
  })
})
