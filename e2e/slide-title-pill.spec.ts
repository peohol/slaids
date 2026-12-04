/**
 * Slidetitler i pilleformat (§ 8, § 15): et temavalg mellom ren tekst og en
 * tittelpille i aksentfargen. Pillen er like bred som teksten pluss
 * polstringen, står der tittelens justering sier, holder seg innenfor
 * tittelsonen, og en for lang tittel settes mindre i den. Et dekk lagret før
 * valget fantes, har fortsatt ren tekst. En kantpille (§ 15.6 E) går ut til
 * slidekanten tittelen er justert mot, og er en vanlig pille når den er midtstilt.
 */

import { expect, test, type Page } from './fixtures'
import { DEFAULT_PILL_COLOR, SECTION_PILL_PADDING_X_EM, SLIDE_WIDTH, type SlideTitleStyle } from '../src/domain/constants'
import { themeMetrics } from '../src/domain/metrics'
import { createPresentation as createDeck, defaultTheme } from '../src/domain/presentation'
import { titleDoc } from '../src/domain/richdoc'
import type { Presentation, TextAlign } from '../src/domain/types'
import {
  openTheme,
  G,
  caretInto,
  createPresentation,
  stage,
  watchForErrors,
  zoneRects,
} from './helpers'
import { openImportedDeck } from './deckArchive'

const PILL_THEME = { ...defaultTheme(), slideTitleStyle: 'pill' as const }
const TITLE_FONT = themeMetrics(PILL_THEME).titleFontSize
const PADDING_X = TITLE_FONT * SECTION_PILL_PADDING_X_EM

function rgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16)
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

interface TitleParts {
  zone: Box
  pill: Box
  /** Teksten selv, som et utvalg over linjen. */
  text: Box
  paddingLeft: number
  paddingRight: number
  background: string
}

/** Tittelsonen, pillen og teksten i den, i slidens enheter. */
async function titleParts(page: Page): Promise<TitleParts> {
  return stage(page).evaluate((slide) => {
    const scale = Number((slide as HTMLElement).dataset.scale)
    const origin = slide.getBoundingClientRect()
    const box = (rect: DOMRect) => ({
      x: (rect.left - origin.left) / scale,
      y: (rect.top - origin.top) / scale,
      w: rect.width / scale,
      h: rect.height / scale,
    })
    const zone = slide.querySelector('.slide-title-zone') as HTMLElement
    const pill = slide.querySelector('[data-testid="slide-title"]') as HTMLElement
    const range = document.createRange()
    range.selectNodeContents(pill.querySelector('p') as HTMLElement)
    const style = getComputedStyle(pill)
    return {
      zone: box(zone.getBoundingClientRect()),
      pill: box(pill.getBoundingClientRect()),
      text: box(range.getBoundingClientRect()),
      paddingLeft: parseFloat(style.paddingLeft),
      paddingRight: parseFloat(style.paddingRight),
      background: style.backgroundColor,
    }
  })
}

/** Velger en tittelstil i temaflaten og lukker den. */
async function chooseTitleStyle(page: Page, style: SlideTitleStyle): Promise<void> {
  await openTheme(page, 'layout')
  const modal = page.getByTestId('theme-workspace')
  await page.getByTestId(`theme-slide-title-${style}`).click()
  await expect(page.getByTestId(`theme-slide-title-${style}`)).toBeChecked()
  await modal.getByTestId('theme-done').click()
  await expect(modal).toHaveCount(0)
}

async function choosePill(page: Page): Promise<void> {
  await openTheme(page, 'layout')
  const modal = page.getByTestId('theme-workspace')
  await expect(modal).toBeVisible()
  const plain = modal.getByRole('radio', { name: 'Slidetittel som ren tekst', exact: true })
  const pill = modal.getByRole('radio', { name: 'Slidetittel i en tittelpille', exact: true })
  await expect(plain).toBeChecked()
  // Eksempelslidens tittel tegnes av slidens egen rendrer: pille først når den er valgt.
  const previewPill = modal.getByTestId('theme-preview').locator('[data-title-style]')
  await expect(modal.getByTestId('theme-preview-section-pill')).toBeVisible()
  await expect(previewPill).toHaveCount(0)
  await page.getByTestId('theme-slide-title-pill').click()
  await expect(pill).toBeChecked()
  await expect(previewPill).toHaveAttribute('data-title-style', 'pill')
  await modal.getByTestId('theme-done').click()
  await expect(modal).toHaveCount(0)
}

async function typeTitle(page: Page, text: string): Promise<void> {
  const field = stage(page).locator('[data-testid="slide-title"] .tiptap')
  await caretInto(field)
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText(text)
  await expect(field).toHaveText(text)
}

async function align(page: Page, to: TextAlign): Promise<void> {
  await caretInto(stage(page).locator('[data-testid="slide-title"] .tiptap'))
  await page.getByTestId(`align-${to}`).click()
}

/** Pillens plass i sonen er tekstens bredde pluss polstringen, og ingenting stikker ut. */
function expectPillAroundText(parts: TitleParts): void {
  expect(parts.paddingLeft).toBeCloseTo(PADDING_X, 1)
  expect(parts.paddingRight).toBeCloseTo(PADDING_X, 1)
  expect(Math.abs(parts.pill.w - (parts.text.w + 2 * PADDING_X))).toBeLessThanOrEqual(1.5)
  expectInside(parts.pill, parts.zone)
}

function expectInside(inner: Box, outer: Box): void {
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - 0.5)
  expect(inner.y).toBeGreaterThanOrEqual(outer.y - 0.5)
  expect(inner.x + inner.w).toBeLessThanOrEqual(outer.x + outer.w + 0.5)
  expect(inner.y + inner.h).toBeLessThanOrEqual(outer.y + outer.h + 0.5)
}

/** Et dekk slik det ble lagret før valget fantes: versjon 25, uten `slideTitleStyle`. */
function olderDeck(): Presentation {
  const base = createDeck({ title: 'Gammelt dekk' })
  const { slideTitleStyle: _style, ...theme } = base.theme
  const slide = base.slides[1]
  if (slide.kind !== 'content') throw new Error('Forventet en innholdsslide')
  return {
    ...base,
    schemaVersion: 25,
    theme: theme as Presentation['theme'],
    slides: [base.slides[0], { ...slide, title: titleDoc('Gammel tittel') }],
  }
}


test.describe('slidetitler i pilleformat', () => {
  test(
    'en tittelpille er like bred som teksten pluss polstringen, følger justeringen og står i tittelsonen',
    { tag: '@pr' },
    async ({ page }) => {
      const guard = watchForErrors(page)
      await createPresentation(page, 'Tittelpille')
      // Ren tekst før valget: ingen pille.
      await expect(stage(page).locator('.slide-title-zone')).toHaveCount(0)
      const before = (await zoneRects(page))[0]

      await choosePill(page)
      await typeTitle(page, 'Kort tittel')

      const centred = await titleParts(page)
      expectPillAroundText(centred)
      expect(centred.background).toBe(rgb(DEFAULT_PILL_COLOR))
      // Tittelsonen er så høy som temaet sier, og pillen står midt i den.
      expect(centred.zone.h).toBeCloseTo(themeMetrics(PILL_THEME).titleZoneHeight, 0)
      expect(Math.abs(centred.pill.x + centred.pill.w / 2 - (centred.zone.x + centred.zone.w / 2))).toBeLessThanOrEqual(1)
      expect(Math.abs(centred.pill.y + centred.pill.h / 2 - (centred.zone.y + centred.zone.h / 2))).toBeLessThanOrEqual(1)
      // Hovedsonen begynner ett gap under den høyere tittelsonen.
      const main = (await zoneRects(page))[0]
      expect(Math.abs(main.y - (centred.zone.y + centred.zone.h + G))).toBeLessThanOrEqual(1)
      expect(main.y).toBeGreaterThan(before.y)

      await align(page, 'left')
      const left = await titleParts(page)
      expectPillAroundText(left)
      expect(Math.abs(left.pill.x - left.zone.x)).toBeLessThanOrEqual(1)

      await align(page, 'right')
      const right = await titleParts(page)
      expectPillAroundText(right)
      expect(Math.abs(right.pill.x + right.pill.w - (right.zone.x + right.zone.w))).toBeLessThanOrEqual(1)

      // Miniatyren tegner den samme pillen.
      await expect(page.getByTestId('filmstrip-item').nth(1).locator('.slide-title--pill')).toHaveCount(1)
      expect(guard.errors).toEqual([])
    },
  )

  test(
    'en kantpille går ut til kanten tittelen er justert mot, og en midtstilt tittel får vanlig pille',
    { tag: '@pr' },
    async ({ page }) => {
      const guard = watchForErrors(page)
      await createPresentation(page, 'Kantpille')
      await chooseTitleStyle(page, 'edge-pill')
      await typeTitle(page, 'Kort tittel')
      const title = stage(page).locator('.slide-title-zone')

      // Midtstilt: ingen kant å gå ut til, så pillen er en vanlig pille.
      await expect(title).toHaveAttribute('data-title-style', 'pill')
      expectPillAroundText(await titleParts(page))

      // Venstre: pillen begynner i slidekanten, og teksten står i tittelsonens kant, på linje med innholdet.
      await align(page, 'left')
      await expect(title).toHaveAttribute('data-title-style', 'edge-pill')
      const left = await titleParts(page)
      expect(Math.abs(left.pill.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(left.text.x - left.zone.x)).toBeLessThanOrEqual(1.5)
      expect(Math.abs(left.pill.x + left.pill.w - (left.text.x + left.text.w + PADDING_X))).toBeLessThanOrEqual(1.5)

      // Høyre: speilvendt, pillen slutter i slidekanten.
      await align(page, 'right')
      const right = await titleParts(page)
      expect(Math.abs(right.pill.x + right.pill.w - SLIDE_WIDTH)).toBeLessThanOrEqual(1)
      expect(Math.abs(right.text.x + right.text.w - (right.zone.x + right.zone.w))).toBeLessThanOrEqual(1.5)
      expect(Math.abs(right.pill.x - (right.text.x - PADDING_X))).toBeLessThanOrEqual(1.5)

      // Miniatyren tegner den samme kantpillen.
      await expect(page.getByTestId('filmstrip-item').nth(1).locator('[data-title-style="edge-pill"]')).toHaveCount(1)
      expect(guard.errors).toEqual([])
    },
  )

  test('en lang tittel settes mindre i pillen, og pillen holder seg innenfor tittelsonen', async ({ page }) => {
    await createPresentation(page, 'Lang tittelpille')
    await choosePill(page)
    await typeTitle(page, 'En svært lang tittel som ikke får plass på én linje i pillen '.repeat(2).trim())

    const title = stage(page).getByTestId('slide-title')
    await expect(title).toHaveAttribute('data-title-fit', /^0\.\d+$/)
    const parts = await titleParts(page)
    expectInside(parts.pill, parts.zone)
    // Pillen fyller nesten hele sonen, og teksten står innenfor polstringen.
    // Ikke på pikselen: skalaen regnes ut fra bredden før teksten ble mindre,
    // skrift krymper ikke helt lineært, og pillen er så bred som teksten den
    // får – hvor mye smalere, følger skriften maskinen har.
    expect(parts.pill.w).toBeGreaterThan(parts.zone.w * 0.97)
    expect(parts.text.x).toBeGreaterThanOrEqual(parts.pill.x + PADDING_X - 1)
    expect(parts.text.x + parts.text.w).toBeLessThanOrEqual(parts.pill.x + parts.pill.w - PADDING_X + 1)
  })

  test('et dekk lagret før valget fantes, viser fortsatt ren tekst', async ({ page }) => {
    const guard = watchForErrors(page)
    await openImportedDeck(page, olderDeck(), 'gammelt.slaids')
    await page.getByTestId('filmstrip-item').nth(1).getByTestId('filmstrip-thumb').click()

    const title = stage(page).getByTestId('slide-title')
    await expect(title).toContainText('Gammel tittel')
    await expect(stage(page).locator('.slide-title-zone')).toHaveCount(0)
    await expect(title).not.toHaveClass(/slide-title--pill/)
    expect(await title.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0)')

    await openTheme(page, 'layout')
    await expect(page.getByRole('radio', { name: 'Slidetittel som ren tekst' })).toBeChecked()
    expect(guard.errors).toEqual([])
  })
})
