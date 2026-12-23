/**
 * Hvor langt temaets skygge (§ 15.6 C) tegnes, slik nettleseren faktisk tegner
 * den: på et kort i en forminsket sone, og under tittelpanelet i et kort.
 *
 * En forminsket sone klipper innholdet sitt, så en markør i teksten ikke kan
 * rulle det ut av rammen. Skyggen er maling utenfor kortet og skal likevel
 * tegnes helt, så langt temaets skygge når – også en skarp skygge forskjøvet
 * så langt det går, til begge sider. Skyggen er en del av kortet og forminskes
 * med det, så den når `64 × sonens skala` logiske px ut. Testen ser på
 * pikslene i presentasjonen: skyggens farge der den skal være, bakgrunnen like
 * utenfor.
 */

import { expect, test, type Page } from './fixtures'
import { openImportedDeck } from './deckArchive'
import { watchForErrors } from './helpers'
import { decodePng } from '../src/render/png'
import { setSectionBackgroundColor } from '../src/domain/commands'
import { createTitledCard, createTitledImageCard, createUntitledCard } from '../src/domain/content'
import { createLeaf, createSplit } from '../src/domain/layout'
import { createPresentation } from '../src/domain/presentation'
import { SLIDE_WIDTH } from '../src/domain/constants'
import { BOX_SHADOW_RANGES, DEFAULT_BOX_SHADOW } from '../src/domain/boxShadow'
import { withSurfaceOverrides } from '../src/domain/surfaceEffect'
import type { Keyframe } from '../src/domain/keyframes/types'
import type {
  ContentSlide,
  Presentation,
  PresentationTheme,
  RichDoc,
  TitledCardContent,
  TitledImageCardContent,
  UntitledCardContent,
} from '../src/domain/types'

const BACKGROUND = [0x20, 0x30, 0x40] as const
const SHADOW = [0xff, 0x00, 0x00] as const
const OFFSET = BOX_SHADOW_RANGES.offsetX.max

/** Så mye tekst at kortet tegnes forminsket i en halv slide. */
const LONG: RichDoc = {
  type: 'doc',
  content: Array.from({ length: 9 }, (_, index) => ({
    type: 'paragraph',
    content: [{ type: 'text', text: `Avsnitt ${index + 1} som gjør innholdet for høyt for sonen det står i.` }],
  })),
}

function filledCard(): UntitledCardContent {
  const card = createUntitledCard('#ffffff')
  return { ...card, body: { ...card.body, subfields: [{ ...card.body.subfields[0], doc: LONG }] } }
}

/** Et dekk med én innholdsslide og en skarp, rød skygge forskjøvet `offset`. */
function redShadowDeck(offset: { offsetX: number; offsetY: number }, content: Partial<ContentSlide>, theme: Partial<PresentationTheme> = {}): Presentation {
  const base = createPresentation({ title: 'Skyggens rekkevidde' })
  const slide = base.slides[1]
  if (slide.kind !== 'content') throw new Error('Forventet en innholdsslide')
  const deck: Presentation = {
    ...base,
    theme: {
      ...base.theme,
      boxShadows: true,
      boxShadow: { ...DEFAULT_BOX_SHADOW, ...offset, blur: 0, spread: 0, color: '#ff0000', opacity: 1 },
      ...theme,
    },
    slides: [base.slides[0], { ...slide, ...content }],
  }
  const colored = setSectionBackgroundColor(deck, deck.slides[0].id, '#203040')
  if (!colored.ok) throw new Error(colored.error.message)
  return colored.value
}

/** Et forminsket kort på den ene siden og en tom sone på den andre. */
function shadowDeck(offsetX: number): Presentation {
  const card = createLeaf(filledCard())
  const empty = createLeaf()
  return redShadowDeck({ offsetX, offsetY: 0 }, { root: createSplit('x', [1, 1], offsetX > 0 ? [card, empty] : [empty, card]) })
}

async function present(page: Page, deck: Presentation) {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await openImportedDeck(page, deck, 'skygge.slaids')
  await page.getByTestId('filmstrip-item').nth(1).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('present').click()
  const slide = page.getByTestId('present-view').locator('.slide').first()
  await expect(slide).toBeVisible()
  return slide
}

test.describe('skyggen på et forminsket kort', () => {
  for (const offsetX of [OFFSET, -OFFSET]) {
    test(`tegnes helt, forskjøvet ${offsetX} px`, { tag: '@omr-tema' }, async ({ page }) => {
      const watcher = watchForErrors(page)
      const slide = await present(page, shadowDeck(offsetX))
      const card = slide.locator('.zone-content--card')
      await expect(card).toHaveCount(1)
      await expect(slide.locator('.zone-fit__clip--scaled')).toHaveCount(1)

      const zoneScale = Number(await card.evaluate((node) => getComputedStyle(node).getPropertyValue('--slaids-zone-scale')))
      const slideBox = (await slide.boundingBox())!
      const cardBox = (await card.boundingBox())!
      const screenPerLogical = slideBox.width / SLIDE_WIDTH
      // Så langt skyggen når på skjermen, og et punkt langt forbi den gamle faste margen på 24 px.
      const reach = Math.abs(offsetX) * zoneScale * screenPerLogical
      expect(zoneScale).toBeLessThan(1)
      expect(0.8 * Math.abs(offsetX) * zoneScale).toBeGreaterThan(24 + 8)

      const edge = offsetX > 0 ? cardBox.x + cardBox.width : cardBox.x
      const direction = Math.sign(offsetX)
      const y = cardBox.y + cardBox.height / 2
      const bitmap = decodePng(await slide.screenshot())
      const at = (x: number) => {
        const px = Math.floor(((x - slideBox.x) / slideBox.width) * bitmap.width)
        const py = Math.floor(((y - slideBox.y) / slideBox.height) * bitmap.height)
        return bitmap.at(px, py).slice(0, 3)
      }
      const close = (drawn: number[], expected: readonly number[], where: string) =>
        drawn.forEach((value, channel) =>
          expect(Math.abs(value - expected[channel]), JSON.stringify({ where, drawn, expected })).toBeLessThanOrEqual(6),
        )
      for (const share of [0.2, 0.5, 0.8]) close(at(edge + direction * reach * share), SHADOW, `skygge ${share}`)
      close(at(edge + direction * (reach + 6)), BACKGROUND, 'bakgrunn')
      expect(watcher.errors).toEqual([])
    })
  }
})

/** Hvor langt under tittelpanelet skyggen dens når. Mer enn gapet i den svevende utformingen. */
const BELOW = BOX_SHADOW_RANGES.offsetY.max

/** Kortene skyggen under tittelpanelet kunne synes gjennom, og om den skal synes under panelet. */
const BODIES: { name: string; card: TitledCardContent | TitledImageCardContent; keyframes?: Keyframe[]; shown: boolean }[] = [
  { name: 'gjennomsiktig innhold', card: withSurfaceOverrides(createTitledCard('Tittel'), { card: { opacity: 0 } }), shown: false },
  { name: 'tomt bilde', card: createTitledImageCard(null, 'Tittel'), shown: false },
  { name: 'nedtonet innhold', card: { ...createTitledCard('Tittel'), id: 'kortet' }, keyframes: [{ id: '1', elements: { 'kortet#body': { opacity: 0.4 } } }], shown: false },
  { name: 'skjult innhold', card: { ...createTitledCard('Tittel'), id: 'kortet' }, keyframes: [{ id: '1', elements: { 'kortet#body': { opacity: 0 } } }], shown: true },
]

test.describe('skyggen under tittelpanelet i et kort', () => {
  for (const look of ['tab', 'floating'] as const) {
    for (const { name, card, keyframes, shown } of BODIES) {
      test(`${shown ? 'tegnes under panelet alene' : 'synes ikke gjennom innholdet'} (${look}, ${name})`, { tag: '@omr-tema' }, async ({ page }) => {
        const watcher = watchForErrors(page)
        const deck = redShadowDeck({ offsetX: 0, offsetY: BELOW }, { root: createLeaf(card), ...(keyframes && { keyframes }) }, { titledCardStyle: look })
        const slide = await present(page, deck)
        const slideBox = (await slide.boundingBox())!
        const header = (await slide.locator('.card-header').boundingBox())!
        const body = (await slide.locator('.card-body').boundingBox())!
        const unit = slideBox.width / SLIDE_WIDTH
        const bitmap = decodePng(await slide.screenshot())
        // Nær panelets venstre kant, så verken tittelen eller ikonet i bilderammen er i veien.
        const redAt = (y: number) => {
          const [r, g] = bitmap.at(
            Math.floor(((header.x + 30 * unit - slideBox.x) / slideBox.width) * bitmap.width),
            Math.floor(((y - slideBox.y) / slideBox.height) * bitmap.height),
          )
          return r - g > 60
        }
        // Skyggen når `BELOW` under panelets underkant, og innholdet begynner over det.
        const bottom = header.y + header.height + BELOW * unit
        // Står panelet alene, er også stykket en fane går ned bak innholdet synlig, og skyggen begynner under det.
        const top = shown ? Math.max(body.y, header.y + header.height) : body.y
        expect(bottom - top).toBeGreaterThan(10 * unit)
        for (const share of [0.15, 0.5, 0.85]) {
          expect(redAt(top + (bottom - top) * share), `${share * 100} % ned i skyggen`).toBe(shown)
        }
        // Over innholdet er skyggen som før: i gapet under en svevende tittel.
        if (look === 'floating') expect(redAt((header.y + header.height + body.y) / 2)).toBe(true)
        expect(watcher.errors).toEqual([])
      })
    }
  }
})
