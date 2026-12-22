/**
 * Skriveeffekten i nøkkelbilder (§ 24.2 H): teksten avdekkes ett tegn om
 * gangen i leserekkefølge, uten at linjene, skriften eller DOM-en endres.
 *
 * Hva som er synlig, leses av nettleseren selv: et beskåret tegn er ikke der
 * for en peker. Tekstene stegene skal gi, er skrevet for hånd.
 */

import { expect, test, type Page } from './fixtures'
import { watchForErrors } from './helpers'
import { deckOf, finish, frame, linear, present, pressAndFreeze, seek, state } from './keyframesMotion'
import { decodePng } from './png'
import { presentView } from './stepsPlayer'
import { createUntitledCard } from '../src/domain/content'
import { TITLE_NODE_ID } from '../src/domain/geometry'
import { createLeaf } from '../src/domain/layout'
import { createSlide } from '../src/domain/presentation'
import { titleDoc } from '../src/domain/richdoc'
import type { ContentSlide, RichDoc, RichNode } from '../src/domain/types'

/** Hvor lenge hvert steg står, så det er lett å stille tiden midt i det. */
const STEP = 20
const KORT = 'kortet'
const FELT = 'feltet'
const TEKST = `${KORT}#field:${FELT}`

const text = (value: string, ...marks: string[]): RichNode => ({ type: 'text', text: value, ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }) }) as RichNode
const block = (type: string, ...content: RichNode[]): RichNode => ({ type, content }) as RichNode
const paragraph = (value: string) => block('paragraph', text(value))
const docOf = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })

/** Et kort med teksten `doc`, uskrevet i det første nøkkelbildet og skrevet på `steps` steg i det neste. */
function writingSlide(doc: RichDoc, steps: number): ContentSlide {
  const card = createUntitledCard()
  const subfields = [{ ...card.body.subfields[0], id: FELT, doc }]
  return {
    ...createSlide({ root: createLeaf({ ...card, id: KORT, body: { ...card.body, subfields } }) }),
    keyframes: [frame('uskrevet', { [TEKST]: { written: false } }), frame('skrevet', { [TEKST]: { motion: linear(steps * STEP) } })],
  }
}

/** Teksten publikum ser, tegn for tegn i leserekkefølge. */
async function seenText(page: Page): Promise<string> {
  return presentView(page).evaluate((root) => {
    const doc = root.querySelector('.present__page[data-role="current"] [data-element-id="kortet#field:feltet"] .rich-doc')!
    const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let seen = ''
    let before = false
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      let at = 0
      for (const point of node.data) {
        range.setStart(node, at)
        range.setEnd(node, at + point.length)
        at += point.length
        const rect = [...range.getClientRects()].at(-1)
        // Et løst tegn uten egen bredde hører til tegnet før.
        if (rect && rect.width > 0) {
          before = document.elementsFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2).includes(node.parentElement!)
        }
        if (before) seen += point
      }
    }
    return seen
  })
}

/** Det som ikke skal endre seg mens teksten skrives. */
async function layout(page: Page): Promise<unknown> {
  return presentView(page).evaluate((root) => {
    const field = root.querySelector('.present__page[data-role="current"] [data-element-id="kortet#field:feltet"]')!
    const boxes = [...field.querySelectorAll('.rich-doc, .rich-doc *')].map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return [x, y, width, height, getComputedStyle(element).fontSize]
    })
    return { html: field.innerHTML, boxes }
  })
}

async function fieldShot(page: Page): Promise<Buffer> {
  return presentView(page).locator('.present__page[data-role="current"] .subfield').screenshot({ animations: 'allow' })
}

test.describe('skriveeffekten', { tag: '@omr-presentasjon' }, () => {
  test('hvert steg er ett tegn slik et menneske teller dem', async ({ page }) => {
    const watcher = watchForErrors(page)
    const [accent, family, flag, thumb] = ['e\u0301', '👩‍👩‍👧', '🇳🇴', '👍🏽']
    const expected = ['', 'B', 'Bl', 'Blå', 'Blåb', 'Blåbæ', 'Blåbær']
    for (const next of [accent, family, flag, thumb]) expected.push(expected.at(-1)! + next)
    const steps = expected.length - 1
    await present(page, deckOf(writingSlide(docOf(paragraph(`Blåbær${accent}${family}${flag}${thumb}`)), steps)))
    await expect(state(page, TEKST)).toHaveAttribute('inert', '')
    const before = await layout(page)

    await pressAndFreeze(page, 'ArrowRight')
    // Skjermlesere får hele teksten fra første tegn.
    await expect(state(page, TEKST)).not.toHaveAttribute('inert', '')
    await expect(state(page, TEKST)).not.toHaveAttribute('aria-hidden', 'true')
    for (const [index, seen] of expected.entries()) {
      if (index === steps) await finish(page)
      else await seek(page, (index + 0.5) * STEP)
      expect(await seenText(page), `etter ${index} steg`).toBe(seen)
      expect(await layout(page)).toEqual(before)
    }
    expect(watcher.errors).toEqual([])
  })

  test('linjer, lister og tabeller skrives i leserekkefølge, og punktmerket er ett steg', async ({ page }) => {
    const cell = (value: string) => block('tableCell', paragraph(value))
    const doc = docOf(
      { ...block('heading', text('Topp')), attrs: { level: 1, textAlign: 'center' } } as RichNode,
      block('paragraph', text('a'), text('b', 'bold'), text('c', 'superscript'), { type: 'hardBreak' }, text('de')),
      block('bulletList', block('listItem', paragraph('fg')), block('listItem', paragraph('h'))),
      block('table', block('tableRow', cell('ij'), cell('k')), block('tableRow', cell('l'), cell('m'))),
      paragraph('no'),
    )
    // 4 + 3 + 2, så merke + 2 og merke + 1, så 5 i tabellen og 2 til slutt.
    const steps = 4 + 5 + 3 + 2 + 5 + 2
    const all = 'Toppabcdefghijklmno'
    const visibleAfter = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 10, 11, 11, 12, 13, 14, 15, 16, 17, 18, 19]
    expect(visibleAfter).toHaveLength(steps + 1)
    await present(page, deckOf(writingSlide(doc, steps)))
    await pressAndFreeze(page, 'ArrowRight')
    const placed = await layout(page)
    for (const [index, count] of visibleAfter.entries()) {
      if (index === steps) await finish(page)
      else await seek(page, (index + 0.5) * STEP)
      expect(await seenText(page), `etter ${index} steg`).toBe(all.slice(0, count))
    }
    expect(await layout(page)).toEqual(placed)
  })

  test('uskrevet tekst er borte uten å endre plassen, og skrevet tekst tegnes som ellers', async ({ page }) => {
    const doc = docOf(paragraph('En lengre tekst som går over flere linjer i kortet, '.repeat(6)))
    const slide = writingSlide(doc, 300)
    await present(page, deckOf(slide))
    const empty = decodePng(await fieldShot(page))
    const ink = (bitmap: ReturnType<typeof decodePng>) => {
      let count = 0
      for (let x = 0; x < bitmap.width; x += 1) {
        for (let y = 0; y < bitmap.height; y += 1) if (bitmap.at(x, y)[0] < 128) count += 1
      }
      return count
    }
    expect(ink(empty)).toBe(0)
    await pressAndFreeze(page, 'ArrowRight')
    const seen: number[] = []
    for (const share of [0.1, 0.5, 0.9]) {
      await seek(page, 300 * STEP * share)
      seen.push(ink(decodePng(await fieldShot(page))))
    }
    await finish(page)
    const written = await fieldShot(page)
    seen.push(ink(decodePng(written)))
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
    expect(seen[0]).toBeGreaterThan(0)
    expect(seen[1] / seen[3]).toBeGreaterThan(0.45)
    expect(seen[1] / seen[3]).toBeLessThan(0.55)

    // Bakover viskes den ut igjen, på høyst 300 ms.
    await pressAndFreeze(page, 'ArrowLeft')
    const erased: number[] = []
    for (const ms of [1, 150, 299]) {
      await seek(page, ms)
      erased.push(ink(decodePng(await fieldShot(page))) / seen[3])
    }
    expect(erased[0]).toBeGreaterThan(0.95)
    expect(erased[1]).toBeGreaterThan(0.4)
    expect(erased[1]).toBeLessThan(0.6)
    expect(erased[2]).toBeLessThan(0.05)
    await finish(page)
    expect(ink(decodePng(await fieldShot(page)))).toBe(0)
  })

  test('pillen har samme størrelse uten tekst, og en ny retning fortsetter fra tegnet den var på', async ({ page }) => {
    const id = `${TITLE_NODE_ID}#text`
    const slide: ContentSlide = {
      ...createSlide({ hasTitle: true, root: createLeaf(createUntitledCard()) }),
      title: titleDoc('Tittelen skrives'),
      keyframes: [frame('1', { [id]: { written: false } }), frame('2', { [id]: { motion: linear(16 * STEP) } })],
    }
    await present(page, deckOf(slide, { slideTitleStyle: 'pill' }))
    const pill = presentView(page).locator('.present__page[data-role="current"] .title-pill')
    const box = await pill.boundingBox()
    await pressAndFreeze(page, 'ArrowRight')
    await seek(page, 8.5 * STEP)
    expect(await pill.boundingBox()).toEqual(box)
    const clip = () => state(page, id).evaluate((element) => getComputedStyle(element).clipPath)
    const halfway = await clip()
    expect(halfway).toContain('path(')
    await pressAndFreeze(page, 'ArrowLeft')
    await seek(page, 0)
    expect(await clip()).toBe(halfway)
    await finish(page)
    expect(await pill.boundingBox()).toEqual(box)
  })
})
