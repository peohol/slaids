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
import type { Presentation, RichDoc, RichNode } from '../src/domain/types'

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

const block = (type: string, ...content: RichNode[]): RichNode => ({ type, content })
const text = (value: string): RichNode => ({ type: 'text', text: value })
const pill = (value: string): RichNode => ({ ...block('heading', text(value)), attrs: { level: 1 } })
const paragraph = (value: string): RichNode => block('paragraph', text(value))

/** Teksten i sitatene og tabellen under, i leserekkefølge. */
const NESTED_TEXTS = ['Først', 'Vanlig', 'Etterpå', 'Topp', 'Tekst', 'Celle', 'Pille', 'Siste']
const [FIRST, PLAIN, AFTER, HEAD, HEAD_TEXT, CELL_TEXT, CELL_PILL, LAST] = NESTED_TEXTS
/** Piller i sitater og i en tabell. Sitatmerket er ett steg i skrivingen. */
const NESTED: RichDoc = {
  type: 'doc',
  content: [
    block('blockquote', pill(FIRST)),
    block('blockquote', paragraph(PLAIN), pill(AFTER)),
    block(
      'table',
      block('tableRow', block('tableHeader', pill(HEAD)), block('tableHeader', paragraph(HEAD_TEXT))),
      block('tableRow', block('tableCell', paragraph(CELL_TEXT), pill(CELL_PILL)), block('tableCell', paragraph(LAST))),
    ),
  ],
}
/** Det samme med en lang pille til slutt, så nettleseren har mye å tegne for hvert tegn. */
const NESTED_LONG: RichDoc = { ...NESTED, content: [...(NESTED.content ?? []), block('blockquote', pill(LONG))] }
/** Stegene som er tatt når alt før `value` er skrevet. */
const nestedStepsBefore = (value: string): number => {
  const before = NESTED_TEXTS.slice(0, NESTED_TEXTS.indexOf(value))
  return before.join('').length + [FIRST, PLAIN].filter((quoted) => before.includes(quoted)).length
}
const NESTED_STEPS = nestedStepsBefore(LAST) + LAST.length

/** Kortet rundt pillene. Uten valg er det gjennomsiktig og tegner ingenting. */
interface Card {
  brightness?: number
  opacity?: number
  /** Utformingen av et kort med tittel, som alltid er hvitt. Uten er det et kort uten tittel i fargen `CARD`. */
  titled?: TitledCardStyle
  shadows?: boolean
}

function pillDeck({ brightness = 1, opacity = 0, titled, shadows = false }: Card, keyframes?: Keyframe[], doc = DOC): Presentation {
  const content = titled ? createTitledCard('Kort') : createUntitledCard(hex(CARD))
  const subfields = [{ ...content.body.subfields[0], id: 'feltet', doc }]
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

interface Nested {
  /** Hver pille i leserekkefølge: fargen i den, og rett utenfor den. */
  pills: { inside: number[]; outside: number[] }[]
  /** Fargen i hver celle, i et hjørne uten tekst. */
  cells: number[][]
  /** Hvor mye det sterkeste i hvert sitattegn skiller seg fra bakgrunnen. */
  marks: number[]
}

/** Det som er tegnet av pillene, cellene og sitattegnene i `NESTED`. */
async function nestedColors(page: Page): Promise<Nested> {
  const bitmap = decodePng(await slideOf(page).screenshot({ animations: 'allow' }))
  const places = await slideOf(page).evaluate((slide) => {
    const origin = slide.getBoundingClientRect()
    const scale = origin.width / 1600
    const boxes = (selector: string) =>
      [...slide.querySelectorAll(selector)].map((element) => {
        const box = element.getBoundingClientRect()
        return { left: box.left - origin.left, top: box.top - origin.top, right: box.right - origin.left, bottom: box.bottom - origin.top }
      })
    return {
      pills: boxes('.rd-heading').map(({ left, top, bottom }) => ({ inside: left + 7 * scale, outside: left - 7 * scale, y: (top + bottom) / 2 })),
      cells: boxes('.rd-th, .rd-td').map(({ right, bottom }) => ({ x: right - 5 * scale, y: bottom - 5 * scale })),
      quotes: boxes('.rd-quote').map((quote, index) => ({ ...quote, right: quote.left + parseFloat(getComputedStyle(slide.querySelectorAll('.rd-quote')[index]).paddingLeft) * scale })),
    }
  })
  const at = (x: number, y: number) => bitmap.at(Math.floor(x), Math.floor(y)).slice(0, 3)
  return {
    pills: places.pills.map(({ inside, outside, y }) => ({ inside: at(inside, y), outside: at(outside, y) })),
    cells: places.cells.map(({ x, y }) => at(x, y)),
    marks: places.quotes.map(({ left, top, right, bottom }) => {
      let strongest = 0
      for (let y = Math.ceil(top); y < bottom; y += 1) {
        for (let x = Math.ceil(left); x < right - 1; x += 1) {
          at(x, y).forEach((value, channel) => (strongest = Math.max(strongest, Math.abs(value - BACKGROUND[channel]))))
        }
      }
      return strongest
    }),
  }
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

  for (const [name, doc] of [['blokker', DOC], ['sitater og tabeller', NESTED_LONG]] as const) {
    test(`ingenting av teksten blinker mens den skrives og tones i vanlig fart (${name})`, async ({ page }) => {
      await present(
        page,
        pillDeck(
          {},
          [
            frame('uskrevet', { [TEKST]: { written: false } }),
            frame('skrevet', { [TEKST]: { motion: linear(3000) } }),
            frame('nedtonet', { [KORT]: { opacity: 0.5, motion: linear(1000) } }),
          ],
          doc,
        ),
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
  }

  test('piller i sitater og tabeller har den samme fargen mens de skrives og tones', async ({ page }) => {
    const watcher = watchForErrors(page)
    await present(
      page,
      pillDeck(
        {},
        [
          frame('uskrevet', { [TEKST]: { written: false } }),
          frame('skrevet', { [TEKST]: { motion: linear(NESTED_STEPS * STEP) } }),
          frame('nedtonet', { [KORT]: { opacity: 0.5, motion: linear(1000) } }),
          frame('borte', { [KORT]: { opacity: 0, motion: linear(1000) } }),
        ],
        NESTED,
      ),
    )
    const close = (drawn: number[], expected: number[], where: string, within = 3) =>
      drawn.forEach((value, index) => expect(Math.abs(value - expected[index]), `${where}: ${drawn} mot ${expected}`).toBeLessThanOrEqual(within))
    const mixed = (from: number[], to: (channel: number) => number, share: number) => from.map((channel) => channel + (to(channel) - channel) * share)
    let rest: Nested | null = null
    /** `pills`, `heads` og `marks` er hvor mange som er skrevet, og `shown` er synligheten til dem. */
    const check = async (where: string, { pills = 4, heads = 2, marks = 2, shown = 1 } = {}) => {
      const drawn = await nestedColors(page)
      drawn.pills.forEach(({ inside, outside }, index) => {
        const written = index < pills
        close(inside, mixed(outside, (channel) => Math.min(255, channel * PILL), written ? shown : 0), `pille ${index}, ${where}`)
      })
      drawn.cells.forEach((cell, index) => close(cell, mixed(BACKGROUND, () => 128, index < heads ? 0.18 * shown : 0), `celle ${index}, ${where}`))
      rest ??= pills === 4 && shown === 1 ? drawn : null
      drawn.marks.forEach((mark, index) => {
        if (index >= marks) expect(mark, `sitattegn ${index}, ${where}`).toBeLessThanOrEqual(3)
        else if (rest) expect(Math.abs(mark - rest.marks[index] * shown), `sitattegn ${index}, ${where}: ${mark}`).toBeLessThanOrEqual(6)
        else expect(mark, `sitattegn ${index}, ${where}`).toBeGreaterThan(40)
      })
    }

    await check('uskrevet', { pills: 0, heads: 0, marks: 0 })
    await pressAndFreeze(page, 'ArrowRight')
    // To tegn inn i hver pille, og helt på slutten.
    const reached: [string, Parameters<typeof check>[1]][] = [
      [FIRST, { pills: 1, heads: 0, marks: 1 }],
      [AFTER, { pills: 2, heads: 0, marks: 2 }],
      [HEAD, { pills: 3, heads: 1 }],
      [CELL_PILL, { pills: 4 }],
    ]
    for (const [value, written] of reached) {
      await seek(page, (nestedStepsBefore(value) + (value === FIRST ? 1 : 0) + 2.5) * STEP)
      await check(`to tegn inn i «${value}»`, written)
    }
    await seek(page, NESTED_STEPS * STEP - 1)
    await check('rett før siste tegn')
    await finish(page)
    await check('ferdig skrevet')

    await pressAndFreeze(page, 'ArrowRight')
    for (const [ms, shown] of [[1, 1], [500, 0.75], [999, 0.5]]) {
      await seek(page, ms)
      await check(`tones, ${ms} ms`, { shown })
    }
    await finish(page)
    await check('nedtonet', { shown: 0.5 })
    await pressAndFreeze(page, 'ArrowRight')
    await seek(page, 500)
    await check('på vei bort', { shown: 0.25 })
    await finish(page)
    await check('borte', { shown: 0 })
    expect(watcher.errors).toEqual([])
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

  for (const [name, doc] of [['blokker', DOC], ['sitater og tabeller', NESTED]] as const) {
    test(`teksten står på nøyaktig samme sted med og uten nøkkelbilder (${name})`, async ({ page }) => {
      const [cover, ordinarySlide] = pillDeck({ brightness: 1.25 }, undefined, doc).slides
      const keyframedDeck = pillDeck({ brightness: 1.25 }, [frame('ordinær')], doc)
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
  }

  test('en pille først i et sitat har effekten, og sitattegnet står på høyde med den', async ({ page }) => {
    await present(page, pillDeck({}, undefined, NESTED))
    const { pills, marks } = await nestedColors(page)
    pills[0].inside.forEach((value, channel) => expect(Math.abs(value - BACKGROUND[channel] * PILL)).toBeLessThanOrEqual(3))
    // Tegnet i det første sitatet er det samme som i det andre, der et avsnitt står først. Kantene jevnes ut ulikt.
    expect(Math.abs(marks[0] - marks[1])).toBeLessThanOrEqual(15)
    expect(marks[1]).toBeGreaterThan(40)
    const middles = await slideOf(page).locator('.rd-quote').first().evaluate((quote) => {
      const mark = getComputedStyle(quote, '::before')
      const heading = quote.querySelector<HTMLElement>('.rd-heading')!
      return [parseFloat(mark.marginTop) + parseFloat(mark.height) / 2, heading.offsetTop + heading.offsetHeight / 2]
    })
    expect(Math.abs(middles[0] - middles[1])).toBeLessThan(1)
  })
})
