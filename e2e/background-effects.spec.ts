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

import { strToU8, zipSync } from 'fflate'
import { expect, test, type Page } from './fixtures'
import { stage, watchForErrors } from './helpers'
import { setSectionBackgroundColor } from '../src/domain/commands'
import { createTitledCard, createUntitledCard } from '../src/domain/content'
import { normalizeGradient } from '../src/domain/gradient'
import { createLeaf, createSplit } from '../src/domain/layout'
import { createPresentation } from '../src/domain/presentation'
import { paragraphDoc, titleDoc } from '../src/domain/richdoc'
import { withSurfaceOverrides } from '../src/domain/surfaceEffect'
import type { Presentation, ZoneContent } from '../src/domain/types'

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

function archiveOf(deck: Presentation): Buffer {
  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(
      JSON.stringify({ format: 'slaids-backup', version: 1, exportedAt: new Date().toISOString(), presentationCount: 1 }),
    ),
    'assets/index.json': strToU8('[]'),
    [`presentations/${deck.id}.json`]: strToU8(JSON.stringify(deck)),
  }
  return Buffer.from(zipSync(files, { level: 0 }))
}

async function openDeck(page: Page, deck: Presentation): Promise<void> {
  await page.goto('/')
  await page.getByTestId('import-input').setInputFiles({ name: 'effekter.slaids', mimeType: 'application/zip', buffer: archiveOf(deck) })
  await expect(page.getByTestId('presentation-card')).toHaveCount(1)
  await page.getByTestId('open-presentation').first().click()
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
  test('tegner lysstyrken i filterlaget og kontur der ingen tekstfarge holder', { tag: '@pr' }, async ({ page }) => {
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
