/**
 * Bakgrunnseffekter på tittelpillene og aksentformateringen (§ 14.4), i den
 * ekte appen.
 *
 * Et dekk med en ensfarget bakgrunn og bare lysstyrke (ingen uskarphet, som
 * Chromium uten grafikkort ikke tegner pålitelig) importeres. Testen ser på
 * fargene nettleseren faktisk tegner i pillene: en tittelpille gjør
 * bakgrunnen lysere, en aksentpille i et gjennomsiktig kort ganger sin
 * lysstyrke med kortets (med klipping per kanal), og en aksentpille i et
 * heldekkende kort gjør kortets fyll lysere – likt i editoren, i
 * presentasjonsmodus og i «Bilde-PDF». Skriving, utvalg og angring i en
 * overskrift med effekt virker som før.
 */

import { expect, test, type Locator, type Page } from './fixtures'
import { backToLibrary, stage, waitForSaved, watchForErrors } from './helpers'
import { openImportedDeck } from './deckArchive'
import { downloadPdf, pdfImages, routeExportFonts } from './pdfDownload'
import { expectMoving } from './meshMotion'
import { decodePng, type Bitmap } from '../src/render/png'
import { setSectionAccentColor, setSectionBackgroundColor } from '../src/domain/commands'
import { animateMesh, startingMesh } from '../src/domain/meshEdit'
import { createTitledCard, createUntitledCard } from '../src/domain/content'
import { createLeaf, createSplit } from '../src/domain/layout'
import { normalizeGradient } from '../src/domain/gradient'
import { createPresentation } from '../src/domain/presentation'
import { titleDoc } from '../src/domain/richdoc'
import { NEUTRAL_THEME_SURFACE_EFFECTS, withSurfaceOverrides, type ThemeSurfaceEffects } from '../src/domain/surfaceEffect'
import type { Presentation, RichDoc, TitledCardContent, UntitledCardContent } from '../src/domain/types'

const BACKGROUND = [0x44, 0x55, 0x66] as const
const OPAQUE_CARD = [0x55, 0x66, 0x77] as const
const CARD_BRIGHTNESS = 2
const PILL_BRIGHTNESS = 1.5

/** Det en lysstyrke gjør med en farge: hver kanal ganget og klippet. */
const brighter = (color: readonly number[], ...factors: number[]) =>
  color.map((channel) => Math.min(255, factors.reduce((value, factor) => value * factor, channel)))

const hex = (color: readonly number[]) => `#${color.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`

const headed = (text: string): RichDoc => ({
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Brødtekst under overskriften.' }] },
  ],
})

function withDoc<T extends UntitledCardContent | TitledCardContent>(card: T, doc: RichDoc): T {
  return { ...card, body: { ...card.body, subfields: [{ ...card.body.subfields[0], doc }] } }
}

/**
 * Tittelpiller og kort helt gjennomsiktige, bare med lysstyrke. Aksentformateringen
 * har de samme valgene som tittelpillene (fra v28 følger den fellesverdien, ikke
 * tittelpillene). Det andre kortet er heldekkende.
 */
function pillDeck(): Presentation {
  const base = createPresentation({ title: 'Pilleeffekter' })
  const slide = base.slides[1]
  if (slide.kind !== 'content') throw new Error('Forventet en innholdsslide')
  const translucent = withDoc(createUntitledCard('#ffffff'), headed('Gjennomsiktig'))
  const opaque = withSurfaceOverrides(withDoc(createUntitledCard(hex(OPAQUE_CARD)), headed('Heldekkende')), {
    card: { opacity: 1 },
  })
  const deck: Presentation = {
    ...base,
    theme: {
      ...base.theme,
      slideTitleStyle: 'pill',
      cardEffects: {
        ...NEUTRAL_THEME_SURFACE_EFFECTS,
        card: { opacity: 0, blur: 0, brightness: CARD_BRIGHTNESS },
        titlePill: { opacity: 0, blur: 0, brightness: PILL_BRIGHTNESS },
        accent: { opacity: 0, blur: 0, brightness: PILL_BRIGHTNESS },
      },
    },
    slides: [
      base.slides[0],
      { ...slide, title: titleDoc('Tittelpille'), root: createSplit('x', [1, 1], [createLeaf(translucent), createLeaf(opaque)]) },
    ],
  }
  const colored = setSectionBackgroundColor(deck, deck.slides[0].id, hex(BACKGROUND))
  if (!colored.ok) throw new Error(colored.error.message)
  return colored.value
}

/** Et punkt i pillen der ingen bokstav står: midt i polstringen til venstre, som andel av sliden. */
async function pillPoints(slide: Locator) {
  return slide.evaluate((root) => {
    const origin = root.getBoundingClientRect()
    const point = (pill: Element, text: Element) => {
      const box = pill.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(text)
      const glyphs = range.getBoundingClientRect()
      return {
        x: ((box.left + glyphs.left) / 2 - origin.left) / origin.width,
        y: (box.top + box.height / 2 - origin.top) / origin.height,
      }
    }
    const title = root.querySelector('.title-pill')!
    const [inTranslucent, inOpaque] = [...root.querySelectorAll('.zone-content--card :is(h1, .rd-heading)')]
    return {
      title: point(title, title.querySelector('p') ?? title),
      translucent: point(inTranslucent, inTranslucent),
      opaque: point(inOpaque, inOpaque),
    }
  })
}

type Points = Awaited<ReturnType<typeof pillPoints>>

const at = (bitmap: Bitmap, point: { x: number; y: number }) =>
  bitmap.at(Math.floor(point.x * bitmap.width), Math.floor(point.y * bitmap.height)).slice(0, 3)

/** Fargene i de tre pillene er det lysstyrkene gir, innenfor `tolerance` per kanal. */
function expectPillColors(bitmap: Bitmap, points: Points, tolerance: number, where: string): void {
  const expected = {
    title: brighter(BACKGROUND, PILL_BRIGHTNESS),
    translucent: brighter(BACKGROUND, CARD_BRIGHTNESS, PILL_BRIGHTNESS),
    opaque: brighter(OPAQUE_CARD, PILL_BRIGHTNESS),
  }
  for (const key of ['title', 'translucent', 'opaque'] as const) {
    const drawn = at(bitmap, points[key])
    const message = JSON.stringify({ where, key, drawn, expected: expected[key] })
    drawn.forEach((value, channel) => expect(Math.abs(value - expected[key][channel]), message).toBeLessThanOrEqual(tolerance))
  }
}

async function openPillDeck(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await openImportedDeck(page, pillDeck(), 'piller.slaids')
  await page.getByTestId('filmstrip-item').nth(1).getByTestId('filmstrip-thumb').click()
  await expect(stage(page).locator('.zone-content--card h1')).toHaveCount(2)
}

test.describe('bakgrunnseffekter på pillene', () => {
  test(
    'tittelpillen og aksentpillene gjør det bak seg lysere, ganget gjennom kortet, i editoren og presentasjonen',
    { tag: '@omr-tema' },
    async ({ page }) => {
      const watcher = watchForErrors(page)
      await openPillDeck(page)
      const slide = stage(page)
      await expect(slide.locator('.slide').first()).toHaveAttribute('data-accent-surface', 'filter')
      // Ingen overskrift har farge på seg selv: pillen er lagene bak teksten.
      const own = await slide.locator('.zone-content--card h1').first().evaluate((h1) => getComputedStyle(h1).backgroundImage)
      expect(own).toBe('none')
      await page.locator('body').click({ position: { x: 2, y: 2 } })

      expectPillColors(decodePng(await slide.screenshot()), await pillPoints(slide), 4, 'editoren')

      await page.getByTestId('present').click()
      const presented = page.getByTestId('present-view').locator('.slide').first()
      await expect(presented).toBeVisible()
      expectPillColors(decodePng(await presented.screenshot()), await pillPoints(presented), 4, 'presentasjonen')
      expect(watcher.errors).toEqual([])
    },
  )

  test('skriving, utvalg og angring i en overskrift med effekt virker som før', { tag: '@omr-tema' }, async ({ page }) => {
    await openPillDeck(page)
    const heading = stage(page).locator('.zone-content--card h1').first()
    // Midt på høyden: pillens avrundede hjørne tar ikke imot trykk, og hvor
    // stort det er, følger skriften.
    const { height } = (await heading.boundingBox())!
    await heading.click({ position: { x: 4, y: height / 2 } })
    await page.keyboard.press('End')
    await page.keyboard.type(' mer')
    await expect(heading).toHaveText('Gjennomsiktig mer')
    await page.keyboard.press('Shift+Home')
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('Gjennomsiktig mer')
    // Utvalget står over teksten, innenfor pillen.
    const [selection, box] = await Promise.all([
      page.evaluate(() => {
        const rect = window.getSelection()!.getRangeAt(0).getBoundingClientRect()
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
      }),
      heading.boundingBox(),
    ])
    expect(selection.left).toBeGreaterThanOrEqual(box!.x)
    expect(selection.right).toBeLessThanOrEqual(box!.x + box!.width + 0.5)
    expect(selection.top).toBeGreaterThanOrEqual(box!.y - 0.5)
    await page.keyboard.press('End')
    await page.keyboard.press('Control+z')
    await expect(heading).toHaveText('Gjennomsiktig')
  })

  test('«Bilde-PDF» har de samme pillefargene', { tag: '@omr-eksport' }, async ({ page }) => {
    await routeExportFonts(page)
    await openPillDeck(page)
    const points = await pillPoints(stage(page))
    await waitForSaved(page)
    await backToLibrary(page)
    const [, content] = pdfImages(await downloadPdf(page, 'pilleeffekter.pdf'))
    expectPillColors(content, points, 8, 'Bilde-PDF')
  })

  test('en animert mesh-gradient beveger seg i aksentpillene med effekt, arvet og valgt', { tag: '@omr-tema' }, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 })
    await openImportedDeck(page, animatedPillDeck(), 'animert.slaids')
    await page.getByTestId('filmstrip-item').nth(1).getByTestId('filmstrip-thumb').click()
    await expect(stage(page).locator('.zone-content--card .rd-heading, .zone-content--card h1')).toHaveCount(2)
    await page.getByTestId('present').click()
    const shown = page.getByTestId('present-view')
    await expect(shown.locator('.slide').first()).toHaveAttribute('data-accent-surface', 'filter')
    const headings = shown.locator('.zone-content--card :is(h1, .rd-heading)')
    await expect(headings).toHaveCount(2)
    for (const heading of await headings.all()) {
      const layer = heading.locator(':scope > .mesh-animation-layer')
      await expect(layer).toHaveCount(1)
      await expect(heading).toHaveAttribute('data-mesh-drawn', '')
      const drawn = await heading.evaluate((node) => {
        const canvas = node.querySelector<HTMLElement>(':scope > .mesh-animation-layer')!
        const rect = node.getBoundingClientRect()
        return {
          // Fyllets dekkevne er pillens, og stillbildet på fyllaget er skjult under lerretet.
          opacity: getComputedStyle(canvas).opacity,
          still: getComputedStyle(node, '::after').backgroundImage,
          filter: getComputedStyle(node, '::before').backdropFilter,
          // Teksten står over laget.
          onTop: node.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
        }
      })
      expect(drawn).toMatchObject({ opacity: String(ANIMATED_PILL.opacity), still: 'none', onTop: true })
      expect(drawn.filter).toContain('brightness(1.5)')
      await expectMoving(page, heading)
    }

    // Med «redusert bevegelse» står stillbildet på fyllaget, med pillens dekkevne.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(shown.locator('.zone-content--card .mesh-animation-layer')).toHaveCount(0)
    const still = await headings.first().evaluate((node) => {
      const after = getComputedStyle(node, '::after')
      return { image: after.backgroundImage.slice(0, 10), opacity: after.opacity }
    })
    expect(still).toEqual({ image: 'url("blob:', opacity: String(ANIMATED_PILL.opacity) })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(shown.locator('.zone-content--card .mesh-animation-layer')).toHaveCount(2)
  })
})

/** Aksentpillene: halvt gjennomsiktige og lysere, arvet fra tittelpillene. */
const ANIMATED_PILL = { opacity: 0.5, blur: 0, brightness: 1.5 }

/**
 * En animert mesh-gradient som inndelingens aksent, arvet av den første
 * overskriften, og en annen animert gradient valgt på den andre – i et
 * gjennomsiktig kort, med aksentpiller med effekt.
 */
function animatedPillDeck(): Presentation {
  const base = createPresentation({ title: 'Animerte piller' })
  const slide = base.slides[1]
  if (slide.kind !== 'content') throw new Error('Forventet en innholdsslide')
  const own = animateMesh(startingMesh('#aa5533'), 2).fill
  const doc: RichDoc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Arvet' }] },
      { type: 'heading', attrs: { level: 1, color: own }, content: [{ type: 'text', text: 'Valgt' }] },
    ],
  }
  const effects: ThemeSurfaceEffects = {
    ...NEUTRAL_THEME_SURFACE_EFFECTS,
    card: { opacity: 0.3, blur: 0, brightness: 1 },
    titlePill: ANIMATED_PILL,
    accent: ANIMATED_PILL,
  }
  const deck: Presentation = {
    ...base,
    theme: { ...base.theme, cardEffects: effects },
    slides: [base.slides[0], { ...slide, root: createLeaf(withDoc(createUntitledCard('#ffffff'), doc)) }],
  }
  const accented = setSectionAccentColor(deck, deck.slides[0].id, animateMesh(startingMesh('#3355aa'), 1).fill)
  if (!accented.ok) throw new Error(accented.error.message)
  const colored = setSectionBackgroundColor(accented.value, deck.slides[0].id, hex(BACKGROUND))
  if (!colored.ok) throw new Error(colored.error.message)
  return colored.value
}

/**
 * Et kort med tittel i en liten sone nede til høyre, så fullt at innholdet
 * tegnes forminsket under tittelen: kortet og pillen i det står i hver sin
 * skala. Innholdet er helt gjennomsiktig og lysere, aksentpillen likeså, over
 * en ujevn gradient.
 */
function shrunkTitledDeck(): Presentation {
  const base = createPresentation({ title: 'Forminsket med tittel' })
  const slide = base.slides[1]
  if (slide.kind !== 'content') throw new Error('Forventet en innholdsslide')
  const doc: RichDoc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Pille' }] },
      ...Array.from({ length: 8 }, (_, index) => ({
        type: 'paragraph',
        content: [{ type: 'text', text: `Avsnitt ${index + 1} som gjør innholdet for høyt for sonen.` }],
      })),
    ],
  }
  const card = withSurfaceOverrides(withDoc(createTitledCard('Tittel'), doc), { card: { opacity: 0, blur: 0, brightness: 1.5 } })
  const root = createSplit('y', [1, 1], [
    createLeaf(withDoc(createUntitledCard('#ffffff'), headed('Øverst'))),
    createSplit('x', [2, 1], [createLeaf(withDoc(createUntitledCard('#ffffff'), headed('Ved siden av'))), createLeaf(card)]),
  ])
  const gradient = normalizeGradient({
    type: 'linear',
    angle: 90,
    stops: [{ color: '#203040' }, { color: '#605030' }, { color: '#304020' }],
  })
  if (!gradient.ok) throw new Error(gradient.message)
  const deck: Presentation = {
    ...base,
    theme: {
      ...base.theme,
      cardEffects: {
        ...NEUTRAL_THEME_SURFACE_EFFECTS,
        titlePill: { opacity: 0, blur: 0, brightness: 1.4 },
        accent: { opacity: 0, blur: 0, brightness: 1.4 },
      },
    },
    slides: [base.slides[0], { ...slide, title: titleDoc('Forminsket'), root }],
  }
  const colored = setSectionBackgroundColor(deck, deck.slides[0].id, gradient.value)
  if (!colored.ok) throw new Error(colored.error.message)
  return colored.value
}

test.describe('aksentpiller i «Bilde-PDF»', () => {
  test('en pille i forminsket innhold under en korttittel har de samme fargene som i presentasjonen', { tag: '@omr-eksport' }, async ({ page }) => {
    await routeExportFonts(page)
    await page.setViewportSize({ width: 1600, height: 1000 })
    await openImportedDeck(page, shrunkTitledDeck(), 'forminsket.slaids')
    await page.getByTestId('filmstrip-item').nth(1).getByTestId('filmstrip-thumb').click()
    await expect(stage(page).locator('.zone-content--titled')).toHaveCount(1)

    await page.getByTestId('present').click()
    const presented = page.getByTestId('present-view').locator('.slide').first()
    await expect(presented).toBeVisible()
    const measured = await presented.evaluate((root) => {
      const origin = root.getBoundingClientRect()
      const body = root.querySelector<HTMLElement>('.zone-content--titled .card-body')!
      const pill = body.querySelector<HTMLElement>(':is(h1, .rd-heading)')!
      const scale = (element: HTMLElement) => element.getBoundingClientRect().width / element.offsetWidth
      const box = pill.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(pill)
      const glyphs = range.getBoundingClientRect()
      const y = (box.top + box.height / 2 - origin.top) / origin.height
      return {
        // Pillen står i en mindre skala enn kortflaten den ser gjennom.
        ratio: scale(pill) / scale(body),
        points: [
          { x: ((box.left + glyphs.left) / 2 - origin.left) / origin.width, y },
          { x: ((glyphs.right + box.right) / 2 - origin.left) / origin.width, y },
          { x: (box.left + 0.95 * box.width - origin.left) / origin.width, y },
        ],
      }
    })
    expect(measured.ratio).toBeLessThan(0.9)
    const png = await presented.screenshot()
    const shown = decodePng(png)
    const expected = measured.points.map((point) => at(shown, point))
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('present-view')).toHaveCount(0)

    await waitForSaved(page)
    await backToLibrary(page)
    const [, content] = pdfImages(await downloadPdf(page, 'forminsket-med-tittel.pdf'))
    measured.points.forEach((point, index) => {
      const drawn = at(content, point)
      const message = JSON.stringify({ point, drawn, expected: expected[index] })
      drawn.forEach((value, channel) => expect(Math.abs(value - expected[index][channel]), message).toBeLessThanOrEqual(8))
    })
  })
})

