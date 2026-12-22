/**
 * Titler i nøkkelbilder (§ 24.2 H): slidetittelen og tittelpanelet i et kort
 * som skifter justering, og tittelpanelet som går opp og ned bak innholdet.
 *
 * Fasiten for hver justering er den samme sliden uten nøkkelbilder, med tittelen
 * justert slik. Underveis er den det rette punktet mellom de to endene.
 */

import { expect, test, type Page } from './fixtures'
import { watchForErrors } from './helpers'
import {
  blurKillers,
  deckOf,
  drawn,
  drawnAt,
  finish,
  frame,
  linear,
  onStripes,
  present,
  pressAndFreeze,
  seek,
  state,
} from './keyframesMotion'
import { decodePng, type Bitmap } from './png'
import { presentView } from './stepsPlayer'
import { SLIDE_TITLE_STYLES, TITLED_CARD_STYLES } from '../src/domain/constants'
import { createTitledCard, createUntitledCard } from '../src/domain/content'
import { TITLE_NODE_ID } from '../src/domain/geometry'
import { createLeaf, createSplit } from '../src/domain/layout'
import { createSlide } from '../src/domain/presentation'
import { titleDoc } from '../src/domain/richdoc'
import { withSurfaceOverrides } from '../src/domain/surfaceEffect'
import type { ElementState, Keyframe } from '../src/domain/keyframes/types'
import type { ContentSlide, PresentationTheme, TextAlign, TitleDoc } from '../src/domain/types'

const MS = 4000
const GLASS = { card: { opacity: 0.4, blur: 14 }, cardTitle: { opacity: 0.6, blur: 10 } }
/** Tett nok til å se `spring` på det høyeste, som er omtrent midt i. */
const BOUNCE_TIMES = [0, 0.05, 0.25, 0.35, 0.45, 0.5, 0.55, 0.65, 0.75, 0.9]
/** Hvert av de seks skiftene, i én sekvens. */
const ALIGNMENTS: TextAlign[] = ['left', 'center', 'right', 'left', 'right', 'center', 'left']

function aligned(text: string, align: TextAlign): TitleDoc {
  const doc = titleDoc(text)
  return { ...doc, content: doc.content?.map((node) => ({ ...node, attrs: { ...node.attrs, textAlign: align } })) } as TitleDoc
}

interface TitleSeen {
  box: { x: number; y: number; width: number; height: number }
  text: { x: number; width: number }
  fontSize: string
  radii: number[]
  /** Skyggen og fyllet følger med: boksen har fortsatt en flate. */
  lines: number
}

/** Boksen `selector` og teksten i den, i logiske slidepiksler. */
async function titleSeen(page: Page, selector: string): Promise<TitleSeen> {
  return presentView(page).evaluate((root, wanted) => {
    const slide = root.querySelector('.present__page[data-role="current"] .slide')!
    const box = slide.querySelector<HTMLElement>(wanted)!
    const range = document.createRange()
    range.selectNodeContents(box.querySelector('.rich-doc > *')!)
    const [from, outer, ink] = [slide.getBoundingClientRect(), box.getBoundingClientRect(), range.getBoundingClientRect()]
    const unit = from.width / 1600
    const style = getComputedStyle(box)
    const corner = (value: string) => Math.min(parseFloat(value), box.offsetHeight / 2)
    return {
      box: { x: (outer.left - from.left) / unit, y: (outer.top - from.top) / unit, width: outer.width / unit, height: outer.height / unit },
      text: { x: (ink.left - from.left) / unit, width: ink.width / unit },
      fontSize: style.fontSize,
      radii: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].map(corner),
      lines: range.getClientRects().length,
    }
  }, selector)
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function expectBetween(seen: TitleSeen, from: TitleSeen, to: TitleSeen, t: number, where: string): void {
  const near = (value: number, a: number, b: number, what: string) =>
    expect(Math.abs(value - lerp(a, b, t)), `${what} ${where}: ${value} mellom ${a} og ${b}`).toBeLessThan(0.6)
  near(seen.box.x, from.box.x, to.box.x, 'boksen')
  near(seen.box.width, from.box.width, to.box.width, 'bredden')
  near(seen.text.x, from.text.x, to.text.x, 'teksten')
  near(seen.text.width, from.text.width, from.text.width, 'tekstbredden')
  near(seen.box.y, from.box.y, from.box.y, 'høyden på sliden')
  near(seen.box.height, from.box.height, from.box.height, 'høyden')
  seen.radii.forEach((radius, corner) => near(radius, from.radii[corner], to.radii[corner], `hjørne ${corner}`))
  expect(seen.fontSize, `skriften ${where}`).toBe(from.fontSize)
  expect(seen.lines, `linjene ${where}`).toBe(from.lines)
}

/** Spill gjennom alle skiftene og hold hvert av dem mot den samme sliden uten nøkkelbilder. */
async function expectAlignments(page: Page, build: (align: TextAlign, keyframes?: Keyframe[]) => ContentSlide, elementId: string, selector: string, theme: Partial<PresentationTheme>) {
  const ordinary = new Map<TextAlign, TitleSeen>()
  for (const align of ['left', 'center', 'right'] as const) {
    await present(page, deckOf(build(align), theme))
    ordinary.set(align, await titleSeen(page, selector))
    await clearStored(page)
  }
  const keyframes = ALIGNMENTS.map((align, index) => frame(`n${index}`, { [elementId]: { align, motion: linear(MS) } }))
  await present(page, deckOf(build('center', keyframes), theme))
  for (let index = 1; index < ALIGNMENTS.length; index += 1) {
    const [from, to] = [ALIGNMENTS[index - 1], ALIGNMENTS[index]]
    const [start, end] = [ordinary.get(from)!, ordinary.get(to)!]
    await pressAndFreeze(page, 'ArrowRight')
    for (const t of [0, 0.1, 0.5, 0.9]) {
      await seek(page, MS * t)
      expectBetween(await titleSeen(page, selector), start, end, t, `${from} → ${to} ved ${t * 100} %`)
    }
    await finish(page)
    expectBetween(await titleSeen(page, selector), end, end, 1, `i ro, ${to}`)
  }
}

test.describe('titler i nøkkelbilder', { tag: '@omr-presentasjon' }, () => {
  for (const style of SLIDE_TITLE_STYLES) {
    test(`slidetittelen går jevnt mellom alle justeringene (${style})`, async ({ page }) => {
      const watcher = watchForErrors(page)
      await expectAlignments(
        page,
        (align, keyframes) => ({
          ...createSlide({ hasTitle: true, root: createLeaf(createUntitledCard()) }),
          title: aligned('En tittel som flytter seg', align),
          ...(keyframes && { keyframes }),
        }),
        TITLE_NODE_ID,
        '.slide-title',
        { slideTitleStyle: style },
      )
      expect(watcher.errors).toEqual([])
    })
  }

  test('en for lang tittel har samme skrift i alle nøkkelbilder, også på kanten', async ({ page }) => {
    const slide: ContentSlide = {
      ...createSlide({ hasTitle: true, root: createLeaf(createUntitledCard()) }),
      title: aligned('En tittel som er så lang at den ikke får plass på én linje uten å bli satt med mindre skrift enn ellers', 'left'),
      keyframes: [frame('1'), frame('2', { [TITLE_NODE_ID]: { align: 'center', motion: linear(MS) } })],
    }
    await present(page, deckOf(slide, { slideTitleStyle: 'edge-pill' }))
    const start = await titleSeen(page, '.slide-title')
    expect(parseFloat(start.fontSize)).toBeLessThan(50)
    await pressAndFreeze(page, 'ArrowRight')
    // Tilpasningen av skriften kjøres på nytt når pillen endrer størrelse, og må gi det samme svaret underveis.
    const settled = async () => {
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))))
      return titleSeen(page, '.slide-title')
    }
    for (const t of [0.1, 0.5, 0.9]) {
      await seek(page, MS * t)
      expect((await settled()).fontSize, `skriften ved ${t * 100} %`).toBe(start.fontSize)
    }
    await finish(page)
    const end = await settled()
    expect(end.fontSize).toBe(start.fontSize)
    expect(end.box.x).toBeGreaterThanOrEqual(47.5)
    expect(end.box.x + end.box.width).toBeLessThanOrEqual(1552.5)
  })

  test('en ny retning midt i bevegelsen begynner der tittelen og panelet er', async ({ page }) => {
    const card = { ...createTitledCard('Tittelpanelet'), id: 'kortet' }
    const at = (align: TextAlign, panel?: 'down') => ({
      [TITLE_NODE_ID]: { align, motion: linear(MS) },
      'kortet#title': { ...(panel && { panel }), motion: linear(MS) },
    })
    const slide: ContentSlide = {
      ...createSlide({ hasTitle: true, root: createLeaf(card) }),
      title: aligned('En tittel som snur', 'left'),
      keyframes: [frame('1', at('left', 'down')), frame('2', at('right')), frame('3', at('center', 'down'))],
    }
    await present(page, deckOf(slide, { slideTitleStyle: 'edge-pill' }))
    await pressAndFreeze(page, 'ArrowRight')
    await finish(page)
    await pressAndFreeze(page, 'ArrowRight')
    const seen = async () => [await titleSeen(page, '.slide-title'), await titleSeen(page, '.card-header')]
    // «Neste» fullfører en bevegelse. Bare «forrige» snur den, og kan gjøre det igjen underveis.
    for (const [from, time] of [['nøkkelbilde 3', MS / 2], ['nøkkelbilde 2', 100]] as const) {
      await seek(page, time)
      const before = await seen()
      await pressAndFreeze(page, 'ArrowLeft')
      await seek(page, 0)
      const after = await seen()
      after.forEach((title, index) => expectBetween(title, before[index], before[index], 0, `på vei fra ${from}`))
    }
  })

  for (const look of TITLED_CARD_STYLES) {
    test(`med sprett går verken slidetittelen eller tittelpanelet forbi plassen sin (${look})`, async ({ page }) => {
      const card = { ...createTitledCard('Et tittelpanel'), id: 'kortet' }
      const at = (align: TextAlign) => {
        const own: ElementState = { align, motion: { durationMs: MS, easing: 'spring' } }
        return { [TITLE_NODE_ID]: own, 'kortet#title': own }
      }
      const slide: ContentSlide = {
        ...createSlide({ hasTitle: true, root: createLeaf(card) }),
        title: titleDoc('En tittel som spretter'),
        keyframes: [frame('1', at('left')), frame('2', at('right'))],
      }
      await present(page, deckOf(slide, { slideTitleStyle: 'pill', titledCardStyle: look }))
      const places = async () => [(await titleSeen(page, '.slide-title')).text.x, (await titleSeen(page, '.card-header')).text.x]
      const start = await places()
      await pressAndFreeze(page, 'ArrowRight')
      const seen: number[][] = []
      for (const t of BOUNCE_TIMES) {
        await seek(page, MS * t)
        seen.push(await places())
      }
      await finish(page)
      const end = await places()
      end.forEach((rest, index) => {
        const xs = seen.map((each) => each[index])
        expect(rest).toBeGreaterThan(start[index] + 100)
        expect(Math.max(...xs), 'aldri forbi plassen sin').toBeLessThanOrEqual(rest + 0.5)
        // Den er nesten framme, og spretter så litt tilbake.
        expect(Math.min(...xs.slice(xs.findIndex((x) => x > lerp(start[index], rest, 0.9)))), 'spretter tilbake').toBeLessThan(lerp(start[index], rest, 0.93))
      })
    })

    test(`tittelpanelet i et kort går jevnt mellom alle justeringene (${look})`, async ({ page }) => {
      await expectAlignments(
        page,
        (align, keyframes) => {
          const card = { ...createTitledCard(''), id: 'kortet', title: aligned('Et tittelpanel', align) }
          return {
            ...createSlide({ root: createSplit('x', [1, 1], [createLeaf(card), createLeaf(createUntitledCard())]) }),
            ...(keyframes && { keyframes }),
          }
        },
        'kortet#title',
        '.card-header',
        { titledCardStyle: look },
      )
    })

    for (const glass of [false, true]) {
      test(`kortet tegnes i ro akkurat som uten nøkkelbilder (${look}, ${glass ? 'glass' : 'tett'})`, async ({ page }) => {
        const plain = { ...createTitledCard('Tittelpanelet'), id: 'kortet' }
        const card = glass ? withSurfaceOverrides(plain, GLASS) : plain
        const slide = { ...createSlide({ hasTitle: true, root: createLeaf(card) }), title: titleDoc('Slidetittelen') }
        const theme = { titledCardStyle: look, slideTitleStyle: 'edge-pill' } as const
        await present(page, onStripes(deckOf(slide, theme)))
        const ordinary = await slideShot(page)
        await clearStored(page)
        await present(page, onStripes(deckOf({ ...slide, keyframes: [frame('1'), frame('2')] }, theme)))
        await expect(state(page, 'kortet#title')).toHaveAttribute('data-element-state', 'visible')
        expect(shareDifferent(ordinary, await slideShot(page))).toBeLessThan(look === 'joined' ? 0.006 : 0.0001)
      })
    }

    for (const glass of [false, true]) {
      test(`tittelpanelet synes aldri gjennom innholdet på vei opp eller ned (${look}, ${glass ? 'glass' : 'tett'})`, async ({ page }) => {
        const watcher = watchForErrors(page)
        const slideWith = (first: ElementState) => {
          const plain = { ...createTitledCard('Tittelpanelet'), id: 'kortet' }
          const card = glass ? withSurfaceOverrides(plain, GLASS) : plain
          return {
            ...createSlide({ root: createSplit('x', [1, 1], [createLeaf(card), createLeaf(createUntitledCard())]) }),
            keyframes: [frame('nede', { 'kortet#title': first }), frame('oppe', { 'kortet#title': { motion: { durationMs: MS, easing: 'spring' } } })],
          } satisfies ContentSlide
        }
        await present(page, onStripes(deckOf(slideWith({ panel: 'down' }), { titledCardStyle: look })))
        const body = await drawnAt(page, '.card-body')
        const panel = '.card-header'
        await expect(state(page, 'kortet#title')).toHaveAttribute('data-element-state', 'hidden')
        expect(await presentView(page).locator(panel).evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden')

        // Et kort uten synlig tittelpanel har ingen skygge rundt plassen det står på.
        const shadows = { kort: '[data-titled-style]', innhold: '.card-body' }
        const cast = await drawn(page, shadows)
        expect(cast.kort.shadow).toBe(0)
        expect(cast.innhold.shadow).toBeGreaterThan(0)

        // Innholdspanelet med panelet borte. Hjørnene regnes ikke med: der synes det bak kortet.
        const closed = await shot(page, body)
        await pressAndFreeze(page, 'ArrowRight')
        const heights = new Map<number, number>()
        for (const t of BOUNCE_TIMES) {
          await seek(page, MS * t)
          heights.set(t, (await drawnAt(page, panel)).y)
        }
        for (const t of [0.05, 0.25, 0.5, 0.75]) {
          await seek(page, MS * t)
          expect(await drawnAt(page, '.card-body'), `innholdspanelet ved ${t * 100} %`).toEqual(body)
          expect(worstDifference(closed, await shot(page, body)), `innholdspanelets piksler ved ${t * 100} %`).toBeLessThanOrEqual(2)
          if (glass) expect(await blurKillers(page), `uskarpheten ved ${t * 100} %`).toEqual([])
        }
        await finish(page)
        await expect(state(page, 'kortet#title')).toHaveAttribute('data-element-state', 'visible')
        expect(await drawnAt(page, '.card-body')).toEqual(body)
        const rest = (await drawnAt(page, panel)).y
        for (const [t, y] of heights) expect(y, `panelet går aldri forbi plassen sin (${t * 100} %)`).toBeGreaterThanOrEqual(rest - 0.5)
        expect(heights.get(0)!, 'panelet kommer nedenfra').toBeGreaterThan(rest + 30)
        expect(watcher.errors).toEqual([])
      })
    }
  }
})

/** Tøm det lagrede, så det neste dekket er det eneste. */
async function clearStored(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      await new Promise((done) => {
        const request = indexedDB.deleteDatabase(name!)
        request.onsuccess = request.onerror = request.onblocked = done
      })
    }
  })
}

/** Et bilde av hele sliden. */
async function slideShot(page: Page): Promise<Bitmap> {
  const slide = presentView(page).locator('.present__page[data-role="current"] .slide')
  return decodePng(await slide.screenshot({ animations: 'allow' }))
}

/** Et bilde av innholdspanelet innenfor hjørnebuene. */
async function shot(page: Page, body: { x: number; y: number; width: number; height: number }): Promise<Bitmap> {
  const slide = (await presentView(page).locator('.present__page[data-role="current"] .slide').boundingBox())!
  const unit = slide.width / 1600
  const inset = 18
  const clip = {
    x: Math.ceil(slide.x + (body.x + inset) * unit),
    y: Math.ceil(slide.y + (body.y + 1) * unit),
    width: Math.floor((body.width - 2 * inset) * unit),
    height: Math.floor(Math.min(200, body.height - inset) * unit),
  }
  return decodePng(await page.screenshot({ clip, animations: 'allow' }))
}

function worstDifference(a: Bitmap, b: Bitmap): number {
  let worst = 0
  for (let x = 0; x < a.width; x += 1) {
    for (let y = 0; y < a.height; y += 1) {
      const [one, other] = [a.at(x, y), b.at(x, y)]
      for (let channel = 0; channel < 3; channel += 1) worst = Math.max(worst, Math.abs(one[channel] - other[channel]))
    }
  }
  return worst
}

/**
 * Andelen av pikslene som er synlig ulike. Kantene på et sammenhengende kort
 * jevnes ut litt annerledes når kortet ikke klipper seg selv, og det er en halv
 * prosent av sliden; bare skyggen rundt kortet er mange ganger så mye.
 */
function shareDifferent(a: Bitmap, b: Bitmap): number {
  let different = 0
  for (let x = 0; x < a.width; x += 1) {
    for (let y = 0; y < a.height; y += 1) {
      const [one, other] = [a.at(x, y), b.at(x, y)]
      if ([0, 1, 2].some((channel) => Math.abs(one[channel] - other[channel]) > 2)) different += 1
    }
  }
  return different / (a.width * a.height)
}
