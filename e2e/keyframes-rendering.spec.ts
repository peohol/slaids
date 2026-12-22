/**
 * Nøkkelbilder slik nettleseren faktisk tegner dem (§ 24.2 H): samlet opasitet,
 * forskyvning og bevegelsen mellom to nøkkelbilder.
 *
 * Alle forventede tall er regnet ut for hånd fra tabellene i
 * `docs/KEYFRAMES_QA.md`, aldri hentet fra `resolvePose` eller `motionPlan`.
 * Tiden stoppes under målingene, så de ikke avhenger av hvor rask maskinen er.
 */

import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { expect, test } from './fixtures'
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
  type Drawn,
} from './keyframesMotion'
import { presentView } from './stepsPlayer'
import { createCardBody, createSubfield, createTitledCard, createUntitledCard } from '../src/domain/content'
import { TITLED_CARD_STYLES, type TitledCardStyle } from '../src/domain/constants'
import { SECTION_SUBTITLE_NODE_ID, SECTION_TITLE_NODE_ID, TITLE_NODE_ID } from '../src/domain/geometry'
import { slidePoseAt } from '../src/domain/keyframes/pose'
import { createLeaf, createSplit } from '../src/domain/layout'
import { createSection, createSlide } from '../src/domain/presentation'
import { paragraphDoc, titleDoc } from '../src/domain/richdoc'
import { withSurfaceOverrides } from '../src/domain/surfaceEffect'
import type { ContentSlide, LayoutNode, Presentation } from '../src/domain/types'
import type * as PoseMotion from '../src/ui/slide/poseMotion'

const RED = '#c0392b'

const named = <T extends LayoutNode>(id: string, node: T): T => ({ ...node, id })

/** `poseMotion.ts` bygget for siden, siden flaten som drar elementer ikke finnes i appen ennå. */
async function poseMotionScript(): Promise<string> {
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: fileURLToPath(new URL('../src/ui/slide/poseMotion.ts', import.meta.url)), formats: ['iife'], name: 'poseMotion' },
    },
  })
  const [bundle] = [built].flat()
  if (!('output' in bundle)) throw new Error('Byggingen ga ingen fil')
  return bundle.output[0].code
}

/* ------------------------------------------------------------------ */

const GROUP = 'gruppen'
const NESTED = 'kort-i-gruppe'
const [FIELD_1, FIELD_2] = ['felt-1', 'felt-2']
const PARTS = {
  tittel: '[data-element-id="kort-i-gruppe#title"] p',
  felt1: '[data-subfield-id="felt-1"] p',
  felt2: '[data-subfield-id="felt-2"] p',
}

/** Side 3 i testplanen: en gruppe med et kort med to delfelt, og ulik varighet på hvert nivå. */
function nestedDeck(look: TitledCardStyle, glass: boolean): Presentation {
  const body = { ...createCardBody(2), subfields: [
    { ...createSubfield(paragraphDoc('Første felt')), id: FIELD_1 },
    { ...createSubfield(paragraphDoc('Andre felt')), id: FIELD_2 },
  ] }
  const plain = { ...createTitledCard('Kort i gruppe'), id: NESTED, body }
  const card = glass ? withSurfaceOverrides(plain, { card: { opacity: 0.4, blur: 14 }, cardTitle: { opacity: 0.5, blur: 10 } }) : plain
  const group = named(GROUP, createSplit('y', [1, 1], [createLeaf(card), createLeaf(createUntitledCard(RED))]))
  const root = createSplit('x', [1, 1], [group, createLeaf(createUntitledCard())])
  return deckOf(
    {
      ...createSlide({ hasTitle: true, root }),
      title: titleDoc('Samlet opasitet'),
      keyframes: [
        frame('ordinær'),
        frame('nedtonet', {
          [GROUP]: { opacity: 0.5, motion: linear(4000) },
          [NESTED]: { opacity: 0.5, motion: linear(8000) },
          [`${NESTED}#body`]: { opacity: 0.8, motion: linear(4000) },
          [`${NESTED}#field:${FIELD_1}`]: { opacity: 0.5, motion: linear(8000) },
        }),
      ],
    },
    { titledCardStyle: look },
  )
}

test.describe('nøkkelbilder på sliden', { tag: '@omr-presentasjon' }, () => {
  for (const look of TITLED_CARD_STYLES) {
    for (const glass of [false, true]) {
      test(`opasitetene ganges nedover, i ro og midt i bevegelsen (${look}, ${glass ? 'glass' : 'tett'})`, async ({ page }) => {
        const watcher = watchForErrors(page)
        const deck = nestedDeck(look, glass)
        await present(page, glass ? onStripes(deck) : deck)
        const surfaces = {
          kort: `[data-element-id="${NESTED}"] [data-titled-style]`,
          panel: `[data-element-id="${NESTED}#title"]`,
          innhold: `[data-element-id="${NESTED}#body"]`,
        }
        const ordinary = await drawn(page, { ...PARTS, ...surfaces })
        const cast = Math.max(...Object.values(ordinary).map(({ shadow }) => shadow))
        expect(cast, 'kortet kaster en skygge').toBeGreaterThan(0)

        await pressAndFreeze(page, 'ArrowRight')
        // Tid → tittel, delfelt 1 og delfelt 2: gruppe × kort, og × innhold, og × felt.
        const expected: [ms: number, title: number, field1: number, field2: number][] = [
          [0, 1, 1, 1],
          [2000, 0.75 * 0.875, 0.75 * 0.875 * 0.9 * 0.875, 0.75 * 0.875 * 0.9],
          [4000, 0.5 * 0.75, 0.5 * 0.75 * 0.8 * 0.75, 0.5 * 0.75 * 0.8],
          [8000, 0.25, 0.1, 0.2],
        ]
        for (const [ms, title, field1, field2] of expected) {
          if (ms < 8000) await seek(page, ms)
          else await finish(page)
          const now = await drawn(page, { ...PARTS, ...surfaces })
          const at = (name: string) => `${name} ved ${ms} ms`
          expect(now.tittel.opacity, at('tittelen')).toBeCloseTo(title, 2)
          expect(now.felt1.opacity, at('delfelt 1')).toBeCloseTo(field1, 2)
          expect(now.felt2.opacity, at('delfelt 2')).toBeCloseTo(field2, 2)
          // Skyggen følger flatene: et sammenhengende kort kaster den felles, og tittelpanelet resten.
          // Nettleseren oppgir alfa i hele 255-deler, så målingen kan ligge et halvt steg unna.
          const expectShadow = (part: Drawn, share: number, name: string) =>
            expect(Math.abs(part.shadow / cast - share), `${at(name)}: ${part.shadow / cast} mot ${share}`).toBeLessThan(0.5 / 255 / cast + 0.005)
          if (look === 'joined') {
            expectShadow(now.kort, field2, 'kortets skygge')
            expectShadow(now.panel, title - field2, 'tittelpanelets egen skygge')
            expectShadow(now.innhold, 0, 'innholdets egen skygge')
          } else {
            expectShadow(now.innhold, field2, 'innholdets skygge')
          }
          if (glass) expect(await blurKillers(page), at('uskarpheten')).toEqual([])
        }
        expect(watcher.errors).toEqual([])
      })
    }
  }

  test('et skjult element beholder plassen, og kan ikke nås fra det øyeblikket overgangen begynner', async ({ page }) => {
    const card = { ...createUntitledCard(RED), id: 'kortet' }
    const slide: ContentSlide = {
      ...createSlide({ root: createSplit('x', [1, 1], [createLeaf(card), createLeaf(createUntitledCard())]) }),
      keyframes: [frame('synlig'), frame('skjult', { kortet: { opacity: 0, motion: linear(4000) } })],
    }
    await present(page, deckOf(slide))
    const box = state(page, 'kortet')
    const before = await drawnAt(page, '[data-element-id="kortet"]')
    await expect(box).toHaveAttribute('data-element-state', 'visible')

    await pressAndFreeze(page, 'ArrowRight')
    await seek(page, 2000)
    await expect(box).toHaveAttribute('data-element-state', 'hidden')
    await expect(box).toHaveAttribute('inert')
    await expect(box).toHaveAttribute('aria-hidden', 'true')
    expect(await box.evaluate((element) => getComputedStyle(element).visibility), 'tegnes til bevegelsen er ferdig').toBe('visible')
    expect((await drawn(page, { kort: '[data-element-id="kortet"]' })).kort.opacity).toBeCloseTo(0.5, 2)

    await finish(page)
    expect(await box.evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden')
    expect(await drawnAt(page, '[data-element-id="kortet"]')).toEqual(before)
  })

  test('gruppens og kortets forskyvning legges sammen, og et forankret element blir utenfor', async ({ page }) => {
    const ids = { flyttes: 'flyttes', venstre: 'venstre', hoyre: 'høyre' }
    const group = named(GROUP, createSplit('y', [1, 1, 1], Object.values(ids).map((id) => createLeaf({ ...createUntitledCard(RED), id }))))
    const slide: ContentSlide = {
      ...createSlide({ root: createSplit('x', [1, 1], [group, createLeaf(createUntitledCard())]) }),
      keyframes: [
        frame('1', { [ids.hoyre]: { x: 'right' } }),
        frame('2', {
          [GROUP]: { x: 300, y: -40, motion: linear(4000) },
          [ids.flyttes]: { x: 100, motion: linear(8000) },
          [ids.venstre]: { x: 'left', motion: linear(4000) },
          [ids.hoyre]: { x: 'right' },
        }),
      ],
    }
    await present(page, deckOf(slide))
    const at = (id: string) => drawnAt(page, `[data-element-id="${id}"]`)
    const start = { flyttes: await at(ids.flyttes), venstre: await at(ids.venstre), hoyre: await at(ids.hoyre) }
    // Skyggen er med i rammen, så selve kortet står litt lenger ut enn kanten.
    expect(start.hoyre.x).toBeGreaterThan(1600)

    await pressAndFreeze(page, 'ArrowRight')
    for (const [ms, groupX, cardX, y] of [[0, 0, 0, 0], [2000, 150, 25, -20], [4000, 300, 50, -40], [8000, 300, 100, -40]]) {
      if (ms < 8000) await seek(page, ms)
      else await finish(page)
      const card = await at(ids.flyttes)
      expect(card.x - start.flyttes.x, `x ved ${ms} ms`).toBeCloseTo(groupX + cardX, 0)
      expect(card.y - start.flyttes.y, `y ved ${ms} ms`).toBeCloseTo(y, 0)
      // Kortet som står utenfor høyre kant i begge nøkkelbildene, kommer aldri inn på sliden.
      expect((await at(ids.hoyre)).x, `forankret ved ${ms} ms`).toBeCloseTo(start.hoyre.x, 0)
    }
    const left = await at(ids.venstre)
    expect(left.x + left.width, 'helt utenfor venstre kant').toBeLessThanOrEqual(0)
    expect(left.x + left.width, 'og ikke lenger enn skyggen krever').toBeGreaterThan(-60)
    await expect(state(page, ids.venstre)).toHaveAttribute('data-element-state', 'hidden')
  })

  test('et forankret kort som dras inn, vises med alt i seg, utenom det som er skjult av seg selv', async ({ page }) => {
    const card = (id: string) => {
      const body = { ...createCardBody(2), subfields: [
        { ...createSubfield(paragraphDoc('Første felt')), id: `${id}-1` },
        { ...createSubfield(paragraphDoc('Andre felt')), id: `${id}-2` },
      ] }
      return { ...createTitledCard('Kort utenfor'), id, body }
    }
    const slide: ContentSlide = {
      ...createSlide({ root: createSplit('x', [1, 1], [createLeaf(card('helt')), createLeaf(card('delvis'))]) }),
      keyframes: [
        frame('1', {
          helt: { x: 'left' },
          delvis: { x: 'right' },
          'delvis#title': { panel: 'down' },
          'delvis#field:delvis-2': { opacity: 0 },
        }),
      ],
    }
    await present(page, deckOf(slide))
    await page.addScriptTag({ content: await poseMotionScript() })
    const drag = (id: string, x: number | null) =>
      presentView(page).evaluate(
        (root, { slide, pose, id, x }) => {
          const { setLiveOffset } = (window as unknown as { poseMotion: typeof PoseMotion }).poseMotion
          setLiveOffset(root.querySelector('.slide')!.parentElement!, slide, new Map(pose), id, x === null ? null : { x, y: 0 })
        },
        { slide, pose: [...slidePoseAt(slide, 0)!], id, x },
      )
    const visible = (ids: string[]) =>
      presentView(page).evaluate(
        (root, wanted) =>
          wanted.filter((id) => getComputedStyle(root.querySelector(`.slide [data-element-id="${id}"]`)!).visibility === 'visible'),
        ids,
      )
    const parts = (id: string) => ['', '#title', '#title-text', '#body', `#field:${id}-1`, `#field:${id}-2`].map((part) => id + part)

    expect(await visible([...parts('helt'), ...parts('delvis')])).toEqual([])
    await drag('helt', 400)
    await drag('helt', 500)
    expect(await visible(parts('helt'))).toEqual(parts('helt'))
    await drag('delvis', -500)
    expect(await visible(parts('delvis'))).toEqual(['delvis', 'delvis#body', 'delvis#field:delvis-1'])
    await drag('helt', null)
    await drag('delvis', null)
    expect(await visible([...parts('helt'), ...parts('delvis')])).toEqual([])
  })

  for (const titlePill of [false, true]) {
    test(`slidetittelen settes rett utenfor kanten etter bredden den tegnes med (${titlePill ? 'pille' : 'tekst'})`, async ({ page }) => {
      const slide: ContentSlide = {
        ...createSlide({ hasTitle: true, root: createLeaf(createUntitledCard()) }),
        title: titleDoc('Kort tittel'),
        keyframes: [frame('1', { [TITLE_NODE_ID]: { x: 'left' } }), frame('2', { [TITLE_NODE_ID]: { x: 'right' } }), frame('3')],
      }
      await present(page, deckOf(slide, { slideTitleStyle: titlePill ? 'pill' : 'text' }))
      const box = titlePill ? '.title-pill' : '.slide-title p'
      const inkOf = () =>
        titlePill
          ? drawnAt(page, box)
          : presentView(page).evaluate((root, wanted) => {
              const slideBox = root.querySelector('.present__page[data-role="current"] .slide')!
              const range = document.createRange()
              range.selectNodeContents(slideBox.querySelector(wanted)!)
              const [from, ink] = [slideBox.getBoundingClientRect(), range.getBoundingClientRect()]
              const unit = from.width / 1600
              return { x: (ink.left - from.left) / unit, width: ink.width / unit }
            }, box)
      const margin = titlePill ? 60 : 1.5
      const first = await inkOf()
      expect(first.x + first.width).toBeLessThanOrEqual(0.5)
      expect(first.x + first.width).toBeGreaterThan(-margin)
      await page.keyboard.press('ArrowRight')
      await expect(presentView(page)).toHaveAttribute('data-step', '1')
      await expect(presentView(page)).not.toHaveAttribute('data-animating', /.*/)
      const second = await inkOf()
      expect(second.x).toBeGreaterThanOrEqual(1599.5)
      expect(second.x).toBeLessThan(1600 + margin)
    })
  }

  test('en ny retning midt i bevegelsen begynner der elementet er', async ({ page }) => {
    const slide: ContentSlide = {
      ...createSlide({ root: createSplit('x', [1, 1], [createLeaf({ ...createUntitledCard(RED), id: 'kortet' }), createLeaf(createUntitledCard())]) }),
      keyframes: [frame('1', { kortet: { opacity: 0.2, x: -200 } }), frame('2', { kortet: { motion: linear(8000) } })],
    }
    await present(page, deckOf(slide))
    const x = async () => (await drawnAt(page, '[data-element-id="kortet"]')).x
    const start = await x()
    await pressAndFreeze(page, 'ArrowRight')
    await seek(page, 2000)
    expect((await x()) - start).toBeCloseTo(50, 0)
    await pressAndFreeze(page, 'ArrowLeft')
    await seek(page, 0)
    expect((await x()) - start, 'uten hopp').toBeCloseTo(50, 0)
    expect((await drawn(page, { kort: '[data-element-id="kortet"]' })).kort.opacity, 'uten blink').toBeCloseTo(0.4, 2)
    await finish(page)
    expect((await x()) - start).toBeCloseTo(0, 0)
  })

  test('en bevegelse som avbrytes, hopper ikke, heller ikke i det den nye ikke rører', async ({ page }) => {
    // Bakover fra 3 til 2 flyttes bare kortet, og fra 2 til 1 tones bare naboen. Begge tar 300 ms.
    const slide: ContentSlide = {
      ...createSlide({
        root: createSplit('x', [1, 1], [
          createLeaf({ ...createUntitledCard(RED), id: 'kortet' }),
          createLeaf({ ...createUntitledCard(), id: 'naboen' }),
        ]),
      }),
      keyframes: [
        frame('1', { naboen: { opacity: 0.5 } }),
        frame('2', { naboen: { motion: linear(300) } }),
        frame('3', { kortet: { x: -200, motion: linear(300) } }),
      ],
    }
    await present(page, deckOf(slide))
    const x = async () => (await drawnAt(page, '[data-element-id="kortet"]')).x
    const start = await x()
    for (let step = 0; step < 2; step += 1) {
      await pressAndFreeze(page, 'ArrowRight')
      await finish(page)
    }
    expect((await x()) - start).toBeCloseTo(-200, 0)
    await pressAndFreeze(page, 'ArrowLeft')
    await seek(page, 150)
    expect((await x()) - start, 'halvveis').toBeCloseTo(-100, 0)
    await pressAndFreeze(page, 'ArrowLeft')
    await seek(page, 0)
    expect((await x()) - start, 'uten hopp').toBeCloseTo(-100, 0)
    await seek(page, 299)
    expect((await x()) - start, 'framme når den nye er ferdig').toBeCloseTo(0, 0)
  })

  test('tiden regnes av den lengste bevegelsen, også når andre er ferdige', async ({ page }) => {
    const slide: ContentSlide = {
      ...createSlide({
        root: createSplit('x', [1, 1], [
          createLeaf({ ...createUntitledCard(RED), id: 'kortet' }),
          createLeaf({ ...createUntitledCard(), id: 'naboen' }),
        ]),
      }),
      keyframes: [
        frame('1', { kortet: { opacity: 0.2 }, naboen: { x: 200 } }),
        frame('2', { kortet: { motion: linear(2000) }, naboen: { motion: linear(8000) } }),
      ],
    }
    await present(page, deckOf(slide))
    const x = async () => (await drawnAt(page, '[data-element-id="naboen"]')).x
    const start = await x()
    await pressAndFreeze(page, 'ArrowRight')
    // Den korte er ferdig og står på sluttiden sin, som når den spilles av seg selv.
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        if (!(animation.effect as KeyframeEffect).target?.closest('.pose-box')) continue
        const end = Number(animation.effect!.getComputedTiming().endTime)
        animation.currentTime = Math.min(6000, end)
      }
    })
    expect(start - (await x())).toBeCloseTo(150, 0)
    await pressAndFreeze(page, 'ArrowLeft')
    await seek(page, 0)
    expect(start - (await x()), 'uten hopp').toBeCloseTo(150, 0)
  })

  test('tittel og undertittel på en inndeling har hver sin tilstand', async ({ page }) => {
    const section = createSection({ title: 'Inndeling', subtitle: 'Undertittel' })
    await present(page, deckOf({
      ...section,
      keyframes: [frame('1', { [SECTION_SUBTITLE_NODE_ID]: { opacity: 0 } }), frame('2', { [SECTION_TITLE_NODE_ID]: { opacity: 0.4 } })],
    }))
    await expect(state(page, SECTION_TITLE_NODE_ID)).toHaveAttribute('data-element-state', 'visible')
    await expect(state(page, SECTION_SUBTITLE_NODE_ID)).toHaveAttribute('data-element-state', 'hidden')
    await page.keyboard.press('ArrowRight')
    await expect(state(page, SECTION_TITLE_NODE_ID)).toHaveAttribute('data-element-state', 'partial')
    await expect(state(page, SECTION_SUBTITLE_NODE_ID)).toHaveAttribute('data-element-state', 'visible')
  })
})
