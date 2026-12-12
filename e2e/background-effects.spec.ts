/**
 * Bakgrunnslysstyrke og tekst med kontur (§ 14 og § 14.3), i den ekte appen.
 *
 * Et dekk med en bakgrunn som går fra svart til hvitt, der verken svart eller
 * hvit tekst kan leses overalt, og kort med bakgrunnslysstyrke – også uten
 * uskarphet og med helt gjennomsiktig fyll – importeres og vises i editoren og
 * i presentasjonsmodus. Testen ser på det nettleseren faktisk tegner:
 * filterlaget, konturen på teksten og at et heldekkende kort fortsatt tegnes
 * som før.
 */

import { expect, test, type Page } from './fixtures'
import { backToLibrary, stage, waitForSaved, watchForErrors } from './helpers'
import { openImportedDeck } from './deckArchive'
import { downloadPdf, pdfImages, routeExportFonts } from './pdfDownload'
import { decodePng, type Bitmap } from '../src/render/png'
import { setSectionBackgroundColor } from '../src/domain/commands'
import { createTitledCard, createUntitledCard } from '../src/domain/content'
import { normalizeGradient } from '../src/domain/gradient'
import { createLeaf, createSplit } from '../src/domain/layout'
import { createPresentation } from '../src/domain/presentation'
import { paragraphDoc, titleDoc } from '../src/domain/richdoc'
import { withSurfaceOverrides } from '../src/domain/surfaceEffect'
import type { Presentation, RichDoc, ZoneContent } from '../src/domain/types'

const SHOTS = process.env.SLAIDS_SHOTS

function withText<T extends ZoneContent>(content: T, text: string): T {
  if (!('body' in content)) return content
  const body = content.body
  return { ...content, body: { ...body, subfields: [{ ...body.subfields[0], doc: paragraphDoc(text) }] } }
}

/** Svart til hvitt: verken svart eller hvit tekst kan leses over hele. */
function blackToWhite() {
  const gradient = normalizeGradient({ type: 'linear', angle: 90, stops: [{ color: '#000000' }, { color: '#ffffff' }] })
  if (!gradient.ok) throw new Error(gradient.message)
  return gradient.value
}

function effectsDeck(): Presentation {
  const base = createPresentation({ title: 'Lysstyrke' })
  const slide = base.slides[1]
  if (slide.kind !== 'content') throw new Error('Forventet en innholdsslide')
  const cards = [
    // Gjennomsiktig, lysere bak, uten uskarphet.
    withSurfaceOverrides(withText(createUntitledCard('#1d4ed8'), 'Lysstyrke 180 % uten uskarphet'), {
      card: { opacity: 0.3, blur: 0, brightness: 1.8 },
    }),
    // Helt gjennomsiktig fyll: bare filteret virker.
    withSurfaceOverrides(withText(createUntitledCard('#ffffff'), 'Opasitet 0, lysstyrke 0 %'), {
      card: { opacity: 0, blur: 8, brightness: 0 },
    }),
    // Heldekkende: tegnes som før, uten filter.
    withSurfaceOverrides(withText(createTitledCard('Heldekkende'), 'Lysstyrke 300 % synes ikke'), {
      card: { opacity: 1, brightness: 3 },
    }),
    // Helt gjennomsiktig over svart–hvitt: teksten får kontur.
    withSurfaceOverrides(withText(createUntitledCard('#ffffff'), 'Kontur der ingen tekstfarge holder'), {
      card: { opacity: 0, blur: 0, brightness: 1 },
    }),
  ]
  const deck: Presentation = {
    ...base,
    slides: [
      base.slides[0],
      { ...slide, title: titleDoc('Bakgrunnslysstyrke og kontur'), root: createSplit('x', [1, 1, 1, 1], cards.map((card) => createLeaf(card))) },
    ],
  }
  const colored = setSectionBackgroundColor(deck, deck.slides[0].id, blackToWhite())
  if (!colored.ok) throw new Error(colored.error.message)
  return colored.value
}


async function openDeck(page: Page, deck: Presentation): Promise<void> {
  await openImportedDeck(page, deck, 'effekter.slaids')
  await expect(page.getByTestId('stage-slide')).toBeVisible()
}

/** Det filterlaget og teksten i hvert kort faktisk tegnes med, i rekkefølgen kortene står. */
async function drawn(page: Page, root = stage(page)) {
  return root.locator('[data-content-kind]').evaluateAll((cards) =>
    cards.map((card) => {
      const filter = card.querySelector<HTMLElement>('.surface-layer--filter')
      const text = card.querySelector<HTMLElement>('.rich-doc p')
      const style = text ? getComputedStyle(text) : null
      return {
        filter: filter ? getComputedStyle(filter).backdropFilter : null,
        stroke: style ? parseFloat(style.webkitTextStrokeWidth) : 0,
        fontSize: style ? parseFloat(style.fontSize) : 0,
        color: style?.color ?? null,
        shadow: style?.textShadow ?? null,
      }
    }),
  )
}

test.describe('bakgrunnslysstyrke og tekst med kontur', () => {
  test('tegner lysstyrken i filterlaget og kontur der ingen tekstfarge holder', { tag: '@omr-tema' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await page.setViewportSize({ width: 1600, height: 1000 })
    await openDeck(page, effectsDeck())
    await page.getByTestId('stage-slide').locator('[data-content-kind]').first().waitFor()
    // Filmstripen tegner de samme sidene; her er det scenen som sjekkes.
    await stage(page).click({ position: { x: 5, y: 5 } }).catch(() => undefined)

    const cards = await drawn(page)
    expect(cards).toHaveLength(4)
    // Uskarphet først, så lysstyrke – og lysstyrke også uten uskarphet.
    expect(cards[0].filter).toBe('brightness(1.8)')
    expect(cards[1].filter).toMatch(/^blur\(.+\) brightness\(0\)$/)
    // Heldekkende: intet filter, og ingen kontur.
    expect(cards[2].filter).toBeNull()
    expect(cards[2].stroke).toBe(0)
    // Gjennomsiktig over svart–hvitt: hvit tekst med kontur i forhold til skriftstørrelsen.
    expect(cards[3].color).toBe('rgb(255, 255, 255)')
    expect(cards[3].stroke / cards[3].fontSize).toBeCloseTo(0.06, 3)
    expect(cards[3].shadow).not.toBe('none')

    // Slidetittelen står rett på bakgrunnen, som ingen tekstfarge kan leses over: den får også kontur.
    const title = await page.getByTestId('slide-title').locator('.rich-doc p').first().evaluate((p) => {
      const style = getComputedStyle(p)
      return { stroke: parseFloat(style.webkitTextStrokeWidth), size: parseFloat(style.fontSize), color: style.color }
    })
    expect(title.color).toBe('rgb(255, 255, 255)')
    expect(title.stroke / title.size).toBeCloseTo(0.06, 3)
    // Kontrastmerket står fortsatt i redigeringsmodus: konturen er ingen garanti.
    await expect(page.getByTestId('contrast-badge')).toBeVisible()

    if (SHOTS) await page.getByTestId('stage-slide').screenshot({ path: `${SHOTS}/1-editor.png` })

    await page.getByTestId('present').click()
    await expect(page.getByTestId('present-view')).toBeVisible()
    const presented = await drawn(page, page.getByTestId('present-view'))
    expect(presented.map((card) => [card.filter, card.stroke > 0])).toEqual(cards.map((card) => [card.filter, card.stroke > 0]))
    if (SHOTS) await page.getByTestId('present-view').screenshot({ path: `${SHOTS}/2-presentasjon.png` })
    expect(watcher.errors).toEqual([])
  })
})

/** Et kort med så mye tekst at sonen det står i, tegnes forminsket (`ZoneFitBox`). */
function overfull(): RichDoc {
  return {
    type: 'doc',
    content: Array.from({ length: 14 }, (_, index) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: `Avsnitt ${index + 1} i et kort som må forminskes for å få plass.` }],
    })),
  }
}

/**
 * En ujevn gradient bak et helt gjennomsiktig kort med lysstyrke, i en liten
 * sone nede til høyre som tegnes forminsket. Kortet står altså verken øverst
 * til venstre eller i slidens skala.
 */
function shrunkDeck(): Presentation {
  const base = createPresentation({ title: 'Forminsket' })
  const slide = base.slides[1]
  if (slide.kind !== 'content') throw new Error('Forventet en innholdsslide')
  const plain = withText(createUntitledCard('#ffffff'), 'Et vanlig kort')
  const shrunk = withSurfaceOverrides(createUntitledCard('#ffffff'), { card: { opacity: 0, blur: 0, brightness: 1.5 } })
  const overfullCard = { ...shrunk, body: { ...shrunk.body, subfields: [{ ...shrunk.body.subfields[0], doc: overfull() }] } }
  const root = createSplit('y', [3, 1], [
    createLeaf(plain),
    createSplit('x', [2, 1], [createLeaf(withText(createUntitledCard('#ffffff'), 'Ved siden av')), createLeaf(overfullCard)]),
  ])
  const gradient = normalizeGradient({
    type: 'linear',
    angle: 90,
    stops: [{ color: '#203040' }, { color: '#a0b080' }, { color: '#402010' }],
  })
  if (!gradient.ok) throw new Error(gradient.message)
  const deck: Presentation = { ...base, slides: [base.slides[0], { ...slide, title: titleDoc('Forminsket kort'), root }] }
  const colored = setSectionBackgroundColor(deck, deck.slides[0].id, gradient.value)
  if (!colored.ok) throw new Error(colored.error.message)
  return colored.value
}

/** Punkter i det forminskede kortets øvre polstring, der ingen bokstav står, som andeler av sliden. */
async function paddingPoints(page: Page, root = stage(page)) {
  return root.locator('.slide').first().evaluate((slide) => {
    const origin = slide.getBoundingClientRect()
    const card = [...slide.querySelectorAll<HTMLElement>('[data-content-kind]')].find((element) =>
      element.querySelector('.surface-layer--filter'),
    )!
    const box = card.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(card.querySelector('.rich-doc p')!)
    const firstLine = range.getClientRects()[0]
    const y = (box.top + firstLine.top) / 2
    const scale = card.getBoundingClientRect().width / card.offsetWidth
    return {
      scale,
      points: [0.15, 0.5, 0.85].map((share) => ({
        x: (box.left + share * box.width - origin.left) / origin.width,
        y: (y - origin.top) / origin.height,
      })),
    }
  })
}

const colorAt = (bitmap: Bitmap, point: { x: number; y: number }) =>
  bitmap.at(Math.floor(point.x * bitmap.width), Math.floor(point.y * bitmap.height)).slice(0, 3)

test.describe('bakgrunnslysstyrke i «Bilde-PDF»', () => {
  test('et forminsket kort over en gradient har de samme fargene som i presentasjonen', { tag: '@omr-eksport' }, async ({ page }) => {
    await routeExportFonts(page)
    await page.setViewportSize({ width: 1600, height: 1000 })
    await openImportedDeck(page, shrunkDeck(), 'forminsket.slaids')
    await page.getByTestId('filmstrip-item').nth(1).getByTestId('filmstrip-thumb').click()
    await expect(stage(page).locator('.surface-layer--filter')).toHaveCount(1)

    await page.getByTestId('present').click()
    const presented = page.getByTestId('present-view').locator('.slide').first()
    await expect(presented).toBeVisible()
    const { scale, points } = await paddingPoints(page, page.getByTestId('present-view'))
    const slideScale = await presented.evaluate((slide) => slide.getBoundingClientRect().width / (slide as HTMLElement).offsetWidth)
    // Kortet er tegnet mindre enn sliden rundt det.
    expect(scale / slideScale).toBeLessThan(0.9)
    const shown = decodePng(await presented.screenshot())
    const expected = points.map((point) => colorAt(shown, point))
    // Gradienten gir ulike farger på tvers av kortet: en feil plassert kopi ville synes.
    expect(new Set(expected.map((color) => color.join())).size).toBe(points.length)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('present-view')).toHaveCount(0)

    await waitForSaved(page)
    await backToLibrary(page)
    const [, content] = pdfImages(await downloadPdf(page, 'forminsket.pdf'))
    points.forEach((point, index) => {
      const drawn = colorAt(content, point)
      const message = JSON.stringify({ point, drawn, expected: expected[index] })
      drawn.forEach((value, channel) => expect(Math.abs(value - expected[index][channel]), message).toBeLessThanOrEqual(8))
    })
  })
})
