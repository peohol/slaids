/**
 * Presentasjonstrinnenes virkning på sonene (§ 24.1 E), slik nettleseren
 * faktisk tegner den.
 *
 * Opasitet på en forfader til et `backdrop-filter` gjør uskarpheten borte, så
 * en sone med glass eller bildetekst får ikke faktoren på seg selv. Faktoren
 * fordeles i stedet på delene under den. Denne testen ser at hver tegnet del –
 * flater, fyll ved siden av et filterlag, tekst og skygger – likevel ender på
 * nøyaktig faktoren, aldri på faktoren to ganger og aldri uten den. Og at en
 * skjuling toner ut før sonen blir usynlig, også for en sone uten bakteppe.
 */

import { expect, test, type Page } from './fixtures'
import { openImportedDeck } from './deckArchive'
import { watchForErrors } from './helpers'
import { createCaption, createImage, createTitledCard, createUntitledCard } from '../src/domain/content'
import { createLeaf, createSplit } from '../src/domain/layout'
import { createPresentation } from '../src/domain/presentation'
import { withSurfaceOverrides } from '../src/domain/surfaceEffect'
import { DEFAULT_TITLED_CARD_STYLE, TITLED_CARD_STYLES, type TitledCardStyle } from '../src/domain/constants'
import type { Presentation } from '../src/domain/types'

const DIM = 0.3
const HIDE_MS = 2000
const CAPTION = { type: 'doc' as const, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bildetekst' }] }] }
const ZONES = { glass: 'sone-glass', image: 'sone-bilde', plain: 'sone-kort' } as const

/** Et kort med tittel og uskarp kropp, et bilde med bildetekst og et ugjennomsiktig kort. */
function stepDeck(look: TitledCardStyle): Presentation {
  const base = createPresentation({ title: 'Trinnenes virkning' })
  const slide = base.slides[1]
  if (slide.kind !== 'content') throw new Error('Forventet en innholdsslide')
  const glass = withSurfaceOverrides(createTitledCard('Glass'), { card: { opacity: 0.35, blur: 16, brightness: 1.1 } })
  const image = createImage()
  const captioned = { ...image, image: { ...image.image, caption: createCaption('bottom', CAPTION) } }
  const plain = createUntitledCard('#ffffff')
  const leaf = (id: string, content: Parameters<typeof createLeaf>[0]) => ({ ...createLeaf(content), id })
  return {
    ...base,
    theme: { ...base.theme, boxShadows: true, titledCardStyle: look },
    slides: [
      base.slides[0],
      {
        ...slide,
        root: createSplit('x', [1, 1, 1], [
          leaf(ZONES.glass, glass),
          leaf(ZONES.image, captioned),
          leaf(ZONES.plain, plain),
        ]),
        presentationSteps: {
          steps: [
            { id: 'trinn-1', actions: [{ kind: 'highlight', targets: [plain.id], durationMs: 0, dimOpacity: DIM }] },
            {
              id: 'trinn-2',
              actions: [{ kind: 'clear-highlight', durationMs: 0 }, { kind: 'hide', targets: [plain.id], durationMs: HIDE_MS }],
            },
          ],
        },
      },
    ],
  }
}

interface Painted {
  /** Om delen selv tegner noe: tekst, bilde, flate, kant eller bakteppe. Forfedre som bare rammer inn, teller ikke. */
  paints: boolean
  /** Faktoren delen tegnes med: opasitet og `filter: opacity()` på den og forfedrene opp til sonen. */
  factor: number
  /** Summen av alfaene i skyggen, ganget med `factor`; 0 uten skygge. */
  shadow: number
}

/** Hver del i sonen, i dokumentrekkefølge, med det den faktisk tegnes med. */
async function painted(page: Page, nodeId: string): Promise<Painted[]> {
  return page.evaluate((id) => {
    const zone = document.querySelector<HTMLElement>(`[data-testid="present-view"] .slide-zone[data-node-id="${id}"]`)
    if (!zone) throw new Error(`Fant ikke sonen ${id}`)
    const own = (node: Element) => {
      const s = getComputedStyle(node)
      const filter = /opacity\(([\d.]+)\)/.exec(s.filter)
      return Number(s.opacity) * (filter ? Number(filter[1]) : 1)
    }
    const alpha = (shadow: string) =>
      shadow === 'none'
        ? 0
        : [...shadow.matchAll(/rgba?\(([^)]*)\)/g)].reduce((sum, [, parts]) => {
            const values = parts.split(/[,\s/]+/).filter(Boolean)
            return sum + (values.length > 3 ? Number(values[3]) : 1)
          }, 0)
    const transparent = (color: string) => /rgba\(.*,\s*0\)$|transparent/.test(color)
    const paints = (node: Element) => {
      const s = getComputedStyle(node)
      return (
        [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) ||
        /^(IMG|SVG|CANVAS|VIDEO|IFRAME)$/i.test(node.tagName) ||
        !transparent(s.backgroundColor) ||
        s.backgroundImage !== 'none' ||
        (s.backdropFilter !== '' && s.backdropFilter !== 'none') ||
        (['Top', 'Right', 'Bottom', 'Left'] as const).some(
          (side) => parseFloat(s[`border${side}Width`]) > 0 && !transparent(s[`border${side}Color`]),
        )
      )
    }
    return [zone, ...zone.querySelectorAll('*')].map((node) => {
      let factor = 1
      for (let at: Element | null = node; at; at = at === zone ? null : at.parentElement) factor *= own(at)
      return { paints: paints(node), factor, shadow: alpha(getComputedStyle(node).boxShadow) * factor }
    })
  }, nodeId)
}

async function present(page: Page, look: TitledCardStyle = DEFAULT_TITLED_CARD_STYLE) {
  await page.setViewportSize({ width: 1600, height: 1000 })
  await openImportedDeck(page, stepDeck(look), 'trinn.slaids')
  await page.getByTestId('filmstrip-item').nth(1).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('present').click()
  const view = page.getByTestId('present-view')
  await expect(view).toHaveAttribute('data-step', '0')
  return view
}

test.describe('presentasjonstrinn i sonene', () => {
  for (const look of TITLED_CARD_STYLES) {
    test(`nedtoning gir hver tegnet del faktoren nøyaktig én gang, også glass, fyll og skygger (${look})`, { tag: '@omr-presentasjon' }, async ({ page }) => {
      const watcher = watchForErrors(page)
      const view = await present(page, look)
      const before = { glass: await painted(page, ZONES.glass), image: await painted(page, ZONES.image) }

      await page.keyboard.press('ArrowRight')
      await expect(view).toHaveAttribute('data-step', '1')
      for (const zone of ['glass', 'image'] as const) {
        await expect(view.locator(`.slide-zone[data-node-id="${ZONES[zone]}"]`)).toHaveAttribute('data-element-state', 'partial')
      }
      await expect(view.locator(`.slide-zone[data-node-id="${ZONES.plain}"]`)).toHaveAttribute('data-element-state', 'visible')

      for (const zone of ['glass', 'image'] as const) {
        const after = await painted(page, ZONES[zone])
        expect(after).toHaveLength(before[zone].length)
        const fill = await page.evaluate(
          (id) => {
            const zoneEl = document.querySelector(`[data-testid="present-view"] .slide-zone[data-node-id="${id}"]`)!
            return [zoneEl, ...zoneEl.querySelectorAll('*')].findIndex((n) => n.matches('.surface-layer--filter ~ .surface-layer--fill'))
          },
          ZONES[zone],
        )
        if (zone === 'glass') expect(fill, 'kortet har et fyll ved siden av filterlaget').toBeGreaterThanOrEqual(0)
        let shadows = 0
        let parts = 0
        before[zone].forEach((visible, index) => {
          const dimmed = after[index]
          if (visible.paints && visible.factor > 0.01) {
            parts++
            expect(dimmed.factor / visible.factor, `${zone}, del ${index}${index === fill ? ' (fyllet)' : ''}`).toBeCloseTo(DIM, 2)
          }
          if (visible.shadow > 0.001) {
            shadows++
            expect(dimmed.shadow / visible.shadow, `${zone}, skyggen på del ${index}`).toBeCloseTo(DIM, 2)
          }
        })
        expect(parts, `${zone} har tegnede deler`).toBeGreaterThan(2)
        expect(shadows, `${zone} har en skygge å tone`).toBeGreaterThan(0)
      }
      expect(watcher.errors).toEqual([])
    })
  }

  test('en skjult sone toner ut før den blir usynlig', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    const view = await present(page)
    const plain = view.locator(`.slide-zone[data-node-id="${ZONES.plain}"]`)
    await page.keyboard.press('ArrowRight')
    await expect(plain).toHaveAttribute('data-element-state', 'visible')
    await page.keyboard.press('ArrowRight')
    await expect(plain).toHaveAttribute('data-element-state', 'hidden')

    await page.waitForTimeout(HIDE_MS / 4)
    const midway = await plain.evaluate((zone) => {
      const s = getComputedStyle(zone)
      return { visibility: s.visibility, opacity: Number(s.opacity) }
    })
    expect(midway.visibility, 'midt i uttoningen er sonen fortsatt synlig').toBe('visible')
    expect(midway.opacity).toBeGreaterThan(0)
    expect(midway.opacity).toBeLessThan(1)

    await expect.poll(() => plain.evaluate((zone) => getComputedStyle(zone).visibility), { timeout: HIDE_MS * 2 }).toBe('hidden')
    expect(watcher.errors).toEqual([])
  })
})
