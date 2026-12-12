/**
 * Bakgrunnseffekter på kortene (§ 14.3, § 15.6 D): innstillingene i
 * temaflaten og egenskapspanelet, prøvd i en ekte nettleser.
 *
 * Det enhetstestene ikke kan: at et drag i fellesverdiens glidebryter vises
 * straks på sliden og blir ett angresteg når det slippes, at Escape midt i
 * draget legger det tilbake uten å lukke flaten, at tallfeltet lagrer uten
 * noe drag og i trinnene, og at koblingsknappen frikobler et kort og gir det
 * temaets verdi tilbake – også på en telefon.
 */

import { devices } from '@playwright/test'
import { expect, test, type Locator, type Page } from './fixtures'
import { decodePng } from '../src/render/png'
import {
  backToLibrary,
  caretInto,
  closeTheme,
  createPresentation,
  openTheme,
  showThemeTab,
  stage,
  themeWorkspace,
  waitForSaved,
  watchForErrors,
} from './helpers'
import { openPanel } from './compactHelpers'
import { downloadPdf, pdfImages, routeExportFonts } from './pdfDownload'

const undo = (page: Page) => page.keyboard.press('Control+z')

/** Et nytt dekk med ett kort uten tittel på innholdssliden. */
async function deckWithCard(page: Page): Promise<void> {
  await createPresentation(page, 'Gjennomsiktige kort')
  await stage(page).getByTestId('empty-zone-untitled-card').first().click()
  await expect(card(page)).toHaveCount(1)
}

const card = (page: Page) => stage(page).locator('.zone-content--card')

/** Den første kortflatens dekkevne slik den tegnes: 1 når den ikke har noen gjennomsiktige lag. */
async function drawnOpacity(target: Locator): Promise<number> {
  return target.evaluate((element) => {
    const fill = element.querySelector('.surface-layer--fill')
    return fill ? Number(getComputedStyle(fill).opacity) : 1
  })
}

async function expectOpacity(target: Locator, value: number): Promise<void> {
  await expect.poll(() => drawnOpacity(target)).toBeCloseTo(value, 2)
}

/** Opasiteten tallfeltet viser, i prosent. */
async function shownPercent(number: Locator): Promise<number> {
  return Number(await number.inputValue())
}

/** Pekeren ned på glidebryteren ved brøken `from` av sporet, flyttet til `to`. */
async function pressAndMove(page: Page, slider: Locator, from: number, to: number): Promise<void> {
  await slider.scrollIntoViewIfNeeded()
  const box = await slider.boundingBox()
  if (!box) throw new Error('Glidebryteren er ikke synlig')
  const at = (share: number) => box.x + box.width * share
  const y = box.y + box.height / 2
  await page.mouse.move(at(from), y)
  await page.mouse.down()
  await page.mouse.move(at(to), y, { steps: 6 })
}

/** Temaflatens effektfane, med bakgrunnseffektene. */
async function openEffects(page: Page): Promise<Locator> {
  const tab = await openTheme(page, 'effects')
  await expect(tab.getByTestId('theme-shared-effect')).toBeVisible()
  return tab
}

test.describe('kortenes gjennomsiktighet i editoren', () => {
  test('fellesverdiens glidebryter: utkast under draget, ett angresteg, Escape legger tilbake', { tag: '@omr-tema' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await deckWithCard(page)
    await expectOpacity(card(page), 1)

    const tab = await openEffects(page)
    const slider = tab.getByTestId('theme-shared-effect-opacity-slider')
    const number = tab.getByTestId('theme-shared-effect-opacity-number')
    await expect(number).toHaveValue('100')
    // Kortbakgrunnen følger fellesverdien: kontrollen er avslått og koblingen trykket inn.
    await expect(tab.getByTestId('theme-card-effect-opacity-slider')).toBeDisabled()
    await expect(tab.getByTestId('theme-card-effect-opacity-link')).toHaveAttribute('aria-pressed', 'true')

    // Under draget vises utkastet på sliden.
    await pressAndMove(page, slider, 0.98, 0.5)
    await expect.poll(() => drawnOpacity(card(page))).toBeLessThan(0.7)
    await page.mouse.up()
    const dragged = await shownPercent(number)
    expect(dragged).toBeGreaterThanOrEqual(30)
    expect(dragged).toBeLessThanOrEqual(70)
    // Glidebryteren går i trinn på ti prosentpoeng.
    expect(dragged % 10).toBe(0)
    await expect(tab.getByTestId('theme-card-effect-opacity-number')).toHaveValue(String(dragged))

    // Escape midt i et drag legger det tilbake og lukker ikke flaten.
    // Mot et lavt trinn, men ikke 0: ved 0 tegnes intet fyllag å lese dekkevnen fra.
    await pressAndMove(page, slider, dragged / 100, 0.22)
    await expect.poll(() => drawnOpacity(card(page))).toBeLessThan(0.35)
    await page.keyboard.press('Escape')
    // Resten av den samme bevegelsen gjør ingenting, selv om pekeren dras videre.
    const box = (await slider.boundingBox())!
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, { steps: 4 })
    await page.mouse.up()
    await expect(tab).toBeVisible()
    await expect(number).toHaveValue(String(dragged))
    await expectOpacity(card(page), dragged / 100)

    // Tallfeltet lagrer uten noe drag, og et tall mellom trinnene blir det nærmeste.
    await number.fill('34')
    await number.press('Enter')
    await expect(number).toHaveValue('30')
    await expectOpacity(card(page), 0.3)

    // Uskarpheten har sin egen kontroll, i piksler.
    await expect(tab.getByTestId('theme-shared-effect-blur-number')).toHaveValue('0')

    // To angresteg – tallfeltet og draget – og kortet er heldekkende igjen.
    await closeTheme(page)
    await undo(page)
    await expectOpacity(card(page), dragged / 100)
    await undo(page)
    await expectOpacity(card(page), 1)
    expect(watcher.errors).toEqual([])
  })

  test('en frikoblet gruppe står fast når fellesverdien endres, og kobles igjen', { tag: '@omr-tema' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await deckWithCard(page)
    const tab = await openEffects(page)
    const link = tab.getByTestId('theme-card-effect-opacity-link')
    await link.click()
    await expect(link).toHaveAttribute('aria-pressed', 'false')
    await expect(tab.getByTestId('theme-card-effect-opacity-slider')).toBeEnabled()
    await tab.getByTestId('theme-card-effect-opacity-number').fill('60')
    await tab.getByTestId('theme-card-effect-opacity-number').press('Enter')
    await expectOpacity(card(page), 0.6)

    // Fellesverdien endrer de koblede gruppene, ikke kortbakgrunnen.
    await tab.getByTestId('theme-shared-effect-opacity-number').fill('20')
    await tab.getByTestId('theme-shared-effect-opacity-number').press('Enter')
    await expect(tab.getByTestId('theme-cardTitle-effect-opacity-number')).toHaveValue('20')
    await expectOpacity(card(page), 0.6)

    // Gjenkobling tar over fellesverdien.
    await link.click()
    await expect(link).toHaveAttribute('aria-pressed', 'true')
    await expectOpacity(card(page), 0.2)
    await undo(page)
    await expectOpacity(card(page), 0.6)
    expect(watcher.errors).toEqual([])
  })

  test('kortets eget valg i egenskapspanelet, og koblingen gir temaets verdi tilbake', { tag: '@omr-tema' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await deckWithCard(page)
    await card(page).click()
    const group = page.getByTestId('inspector-surface-effects')
    await expect(group).toBeVisible()
    // Et kort uten tittel har bare kortbakgrunnen.
    await expect(group.getByTestId('inspector-cardTitle-effect')).toHaveCount(0)
    const link = group.getByTestId('inspector-card-effect-opacity-link')
    const slider = group.getByTestId('inspector-card-effect-opacity-slider')
    const number = group.getByTestId('inspector-card-effect-opacity-number')
    await expect(link).toHaveAttribute('aria-pressed', 'true')
    await expect(slider).toBeDisabled()

    // Frikobling endrer ingenting før man stiller verdien.
    await link.click()
    await expect(link).toHaveAttribute('aria-pressed', 'false')
    await expectOpacity(card(page), 1)
    await number.fill('40')
    await number.press('Enter')
    await expectOpacity(card(page), 0.4)

    // Piltastene: ett trinn og ett angresteg per trykk.
    await slider.focus()
    await page.keyboard.press('ArrowLeft')
    await expect(number).toHaveValue('30')
    await expectOpacity(card(page), 0.3)

    // Temaet endrer ikke et kort med eget valg.
    const tab = await openEffects(page)
    await tab.getByTestId('theme-shared-effect-opacity-number').fill('70')
    await tab.getByTestId('theme-shared-effect-opacity-number').press('Enter')
    await closeTheme(page)
    await expectOpacity(card(page), 0.3)

    // Koblingen gir arven tilbake – nå temaets 70 %.
    await link.click()
    await expect(link).toHaveAttribute('aria-pressed', 'true')
    await expectOpacity(card(page), 0.7)
    await expect(number).toHaveValue('70')

    await undo(page)
    await expectOpacity(card(page), 0.3)
    await undo(page)
    await expectOpacity(card(page), 0.3)
    await undo(page)
    await expectOpacity(card(page), 0.4)
    expect(watcher.errors).toEqual([])
  })
})

test.describe('kortenes gjennomsiktighet i «Bilde-PDF»', () => {
  test('beholder dekkevnen, uskarpheten og den lesbare teksten', { tag: '@omr-eksport' }, async ({ page }) => {
    await routeExportFonts(page)
    await page.goto('/')
    await page.getByTestId('new-presentation').click()
    await page.getByTestId('presentation-title-input').fill('Gjennomsiktig PDF')
    await page.getByTestId('create-presentation').click()
    const modal = themeWorkspace(page)
    // En bakgrunn med variasjon, så både dekkevnen og uskarpheten har noe å vise.
    await showThemeTab(page, 'colors')
    await page.getByTestId('theme-front-background').click()
    const picker = page.locator('.popover').getByTestId('fill-picker')
    await picker.getByTestId('fill-mode-gradient').click()
    await picker.locator('[data-gradient-id="builtin:mesh-aurora"]').click()
    await page.keyboard.press('Escape')
    await showThemeTab(page, 'effects')
    for (const [property, value] of [['opacity', '30'], ['blur', '16'], ['brightness', '150']]) {
      await modal.getByTestId(`theme-shared-effect-${property}-number`).fill(value)
      await modal.getByTestId(`theme-shared-effect-${property}-number`).press('Enter')
    }
    await closeTheme(page)
    await stage(page).getByTestId('empty-zone-untitled-card').first().click()
    await caretInto(card(page).locator('.subfield .tiptap').first())
    await page.keyboard.insertText('Lesbar tekst på et gjennomsiktig kort')
    await waitForSaved(page)

    // Kortet slik det vises, med lysstyrken men uten uskarpheten: «Bilde-PDF» tegner begge som
    // vanlige filtre (§ 14.4), og en uskarphet på 16 px endrer lite i en jevn mesh-gradient.
    // Skjermbildet tas uten uskarphet: Chromium i testmiljøet (uten grafikkort) tegner
    // bakgrunnsuskarphet over en mesh-gradient fra feil sted i bakgrunnen.
    const slide = stage(page).locator('.slide').first()
    await card(page)
      .locator('.surface-layer--filter')
      .evaluate((layer) => (layer as HTMLElement).style.setProperty('--surface-backdrop', 'var(--surface-backdrop-sharp)'))
    await page.locator('body').click({ position: { x: 2, y: 2 } })
    const shown = decodePng(await slide.screenshot())
    const box = await slide.boundingBox()
    const relative = async (target: Locator) => {
      const rect = (await target.boundingBox())!
      return { x: (rect.x - box!.x) / box!.width, y: (rect.y - box!.y) / box!.height, width: rect.width / box!.width, height: rect.height / box!.height }
    }
    const cardArea = await relative(card(page))
    const textArea = await relative(card(page).locator('.subfield .tiptap p').first())
    await backToLibrary(page)

    const [, content] = pdfImages(await downloadPdf(page, 'gjennomsiktig-pdf.pdf'))
    const at = (bitmap: typeof content, x: number, y: number) =>
      bitmap.at(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height)).slice(0, 3)
    // Et hjørne av kortet, unna teksten: samme farge som på skjermen – ikke hvitt og ikke bare bakgrunnen.
    const corner = { x: cardArea.x + cardArea.width * 0.9, y: cardArea.y + cardArea.height * 0.9 }
    const [pdf, screen] = [at(content, corner.x, corner.y), at(shown, corner.x, corner.y)]
    pdf.forEach((value, channel) => expect(Math.abs(value - screen[channel]), JSON.stringify({ pdf, screen })).toBeLessThanOrEqual(16))
    expect(Math.min(...pdf)).toBeLessThan(230)
    // Teksten står i PDF-en: lyse og mørke punkter side om side i tekstlinjen.
    const line = Array.from({ length: 80 }, (_, i) => at(content, textArea.x + (textArea.width * i) / 80, textArea.y + textArea.height / 2))
    const lightness = line.map(([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b)
    expect(Math.max(...lightness) - Math.min(...lightness)).toBeGreaterThan(90)
  })
})

test.describe('kortenes gjennomsiktighet på en telefon', () => {
  // Uten nettlesertypen, som bare kan velges for hele prosjektet.
  const { defaultBrowserType: _browser, ...phone } = devices['Pixel 7']
  test.use(phone)

  test('tallfeltene stiller kortet uten å dra', { tag: '@omr-mobil' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await createPresentation(page, 'Gjennomsiktige kort')
    await openPanel(page, 'zone')
    await page.getByTestId('inspector-add-untitled-card').click()
    await expect(card(page)).toHaveCount(1)

    await openPanel(page, 'zone')
    const link = page.getByTestId('inspector-card-effect-opacity-link')
    await link.scrollIntoViewIfNeeded()
    await link.tap()
    await page.getByTestId('inspector-card-effect-blur-link').tap()
    const number = page.getByTestId('inspector-card-effect-opacity-number')
    await number.fill('25')
    await number.press('Enter')
    // 25 ligger mellom trinnene 20 og 30 og blir det nærmeste.
    expect([0.2, 0.3]).toContain(Number(await number.inputValue()) / 100)
    await expectOpacity(card(page), Number(await number.inputValue()) / 100)
    await page.getByTestId('inspector-card-effect-blur-number').fill('8')
    await page.getByTestId('inspector-card-effect-blur-number').press('Enter')
    await expect(page.getByTestId('inspector-card-effect-blur-number')).toHaveValue('8')
    await link.tap()
    await expectOpacity(card(page), 1)
    expect(watcher.errors).toEqual([])
  })
})
