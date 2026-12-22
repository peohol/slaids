/**
 * Redigeringsflaten «Nøkkelbilder» (IMPLEMENTATION_PLAN.md § 24.2 J): sliden på
 * scenen i det valgte nøkkelbildet, valg og drag rett på den, kontrollene under
 * og forhåndsvisningen.
 *
 * Flaten er bak `?nokkelbilder` til den erstatter «Presentasjonstrinn».
 */

import { expect, test, type Page } from './fixtures'
import { openImportedDeck } from './deckArchive'
import { clickSlide, motionSettled, slidePoint, stage, themeWorkspace, watchForErrors } from './helpers'
import { KEYFRAMES_DECK_PAGES, buildKeyframesDeck, type AuthoredPage } from './keyframesDeck'
import { presentView } from './stepsPlayer'

/** Åpne testpresentasjonen på `name`, med flaten foldet ut. */
async function openKeyframes(page: Page, name: AuthoredPage) {
  const built = buildKeyframesDeck()
  await openImportedDeck(page, built.deck, 'nokkelbilder.slaids', {}, '/?nokkelbilder')
  await page.getByTestId('filmstrip-item').nth(KEYFRAMES_DECK_PAGES[name] - 1).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('bottom-surface-keyframes').click()
  await motionSettled(themeWorkspace(page))
  await expect(viewport(page)).toHaveAttribute('data-keyframe-preview', name === 'plain' ? '0' : '1')
  return built.elements
}

const viewport = (page: Page) => page.getByTestId('stage-viewport')
const path = (page: Page) => page.getByTestId('keyframe-path')
const selected = (page: Page) => page.getByTestId('keyframe-selected')
const row = (page: Page, id: string) => page.locator(`[data-testid="keyframe-element"][data-target="${id}"]`)
const element = (page: Page, id: string) => stage(page).locator(`[data-element-id="${id}"]`)

/** Plassen til et element på sliden, i hele slide-px. */
async function placeOf(page: Page, id: string): Promise<{ x: number; y: number }> {
  const origin = await slidePoint(page, 0, 0)
  const unit = (await slidePoint(page, 1000, 0)).x - origin.x
  const box = (await element(page, id).boundingBox())!
  return { x: Math.round(((box.x - origin.x) / unit) * 1000), y: Math.round(((box.y - origin.y) / unit) * 1000) }
}

/** Trykk ned på `from`, og før pekeren gjennom `points`, i slide-px. Knappen holdes nede. */
async function drag(page: Page, from: [number, number], ...points: [number, number][]): Promise<void> {
  const move = async ([x, y]: [number, number], steps: number): Promise<void> => {
    const point = await slidePoint(page, x, y)
    await page.mouse.move(point.x, point.y, { steps })
  }
  await move(from, 1)
  await page.mouse.down()
  for (const point of points) await move(point, 10)
}

test.describe('redigeringsflaten for nøkkelbilder', () => {
  test('står bak bryteren, deler flate med temaet, og gir vanlig redigering når den foldes sammen', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
    const watcher = watchForErrors(page)
    const { opacity } = await openKeyframes(page, 'opacity')
    await expect(page.getByTestId('bottom-surface-steps')).toHaveCount(0)
    await expect(page.getByTestId('keyframe-stage-badge')).toHaveText('Nøkkelbilde 1 av 5')

    // Verken tekst eller soner kan endres på scenen.
    await clickSlide(page, 300, 380)
    await page.keyboard.type('abc')
    await page.keyboard.press('Delete')
    await expect(element(page, opacity.field1)).toHaveText('Første delfelt')
    await expect(page.getByTestId('undo')).toBeDisabled()

    await page.getByTestId('theme-workspace-collapse').click()
    await expect(viewport(page)).not.toHaveAttribute('data-keyframe-preview')
    await expect(page.getByTestId('keyframe-marks')).toHaveCount(0)
    await expect(stage(page).locator('[contenteditable="true"]').first()).toBeVisible()

    // Uten bryteren åpnes den samme presentasjonen med presentasjonstrinnene.
    await page.goto('/')
    await expect(page.getByTestId('bottom-surface-steps')).toBeVisible()
    await expect(page.getByTestId('bottom-surface-keyframes')).toHaveCount(0)
    expect(watcher.errors).toEqual([])
  })

  test('et trykk velger kortet, og flere trykk går dypere', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
    const { opacity } = await openKeyframes(page, 'opacity')
    const target = selected(page)
    for (const id of [opacity.card, opacity.body, opacity.field1]) {
      await clickSlide(page, 200, 316)
      await expect(target).toHaveAttribute('data-target', id)
    }
    // Stien viser vei tilbake, også til gruppene, som et trykk aldri velger.
    await path(page).locator(`[data-target="${opacity.group}"]`).click()
    await expect(target).toHaveAttribute('data-target', opacity.group)
    await expect(row(page, opacity.group)).toHaveAttribute('aria-pressed', 'true')

    // Pekeren over et nivå viser det på sliden.
    await path(page).locator(`[data-target="${opacity.sibling}"]`).hover()
    await expect(stage(page).locator('.kf-hover')).toHaveText('Søsken i samme gruppe')

    await clickSlide(page, 200, 316)
    await clickSlide(page, 200, 316)
    await expect(target).toHaveAttribute('data-target', opacity.body)
    await page.keyboard.press('Escape')
    // Ett nivå ut om gangen, til ingenting er valgt.
    await expect(target).toHaveAttribute('data-target', opacity.card)
    for (const id of [opacity.group, opacity.both]) {
      await page.keyboard.press('Escape')
      await expect(target).toHaveAttribute('data-target', id)
    }
    await page.keyboard.press('Escape')
    await expect(target).toHaveCount(0)
  })

  test('flere valgte har bare felles egenskaper, og ulike verdier merkes', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const { opacity } = await openKeyframes(page, 'opacity')
    await clickSlide(page, 1200, 600)
    await page.getByTestId('keyframe-visibility').getByText('Skjul').click()
    await expect(page.getByTestId('keyframe-opacity-value')).toHaveText('0 %')
    // Et skjult kort har et omriss, og kan fortsatt treffes.
    await expect(page.getByTestId('keyframe-ghost')).toHaveAttribute('data-target', opacity.beside)

    const second = await slidePoint(page, 300, 700)
    await page.keyboard.down('Shift')
    await page.mouse.click(second.x, second.y)
    await page.keyboard.up('Shift')
    await expect(selected(page)).toHaveCount(2)
    await expect(page.getByTestId('keyframe-opacity-value')).toHaveText('Ulike')

    await row(page, opacity.panel).click({ modifiers: ['Shift'] })
    await expect(path(page)).toContainText('3 valgt')
    await expect(page.getByTestId('theme-group-keyframe-opacity')).toBeVisible()
    await expect(page.getByTestId('theme-group-keyframe-offset')).toHaveCount(0)

    await page.getByTestId('keyframe-visibility').getByText('Vis').click()
    await expect(page.getByTestId('keyframe-opacity-value')).toHaveText('100 %')
    await expect(page.getByTestId('keyframe-ghost')).toHaveCount(0)
  })

  test('et drag fester seg til midtlinjen, låses med Shift og er ett angresteg', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
    const { opacity } = await openKeyframes(page, 'opacity')
    const home = await placeOf(page, opacity.card)
    const from: [number, number] = [200, 316]

    // Nesten vannrett: høyden holdes på midten av sonen, og linjen viser det.
    await drag(page, from, [300, 322])
    await expect(page.getByTestId('keyframe-coordinates')).toHaveText('X 100 · Y 0')
    await expect(page.getByTestId('keyframe-middle')).toHaveAttribute('data-axis', 'y')
    await page.mouse.up()
    expect(await placeOf(page, opacity.card)).toEqual({ x: home.x + 100, y: home.y })
    await expect(page.getByTestId('keyframe-x')).toHaveValue('100')
    await expect(page.getByTestId('keyframe-y')).toHaveValue('0')

    // Tilbake mot midten: elementet slår seg til ro på sin ordinære plass.
    await drag(page, [300, 316], [206, 312])
    await expect(page.getByTestId('keyframe-coordinates')).toHaveText('X 0 · Y 0')
    await expect(page.getByTestId('keyframe-middle')).toHaveCount(2)
    await page.mouse.up()
    expect(await placeOf(page, opacity.card)).toEqual(home)

    // Ett angresteg for hele draget.
    await page.getByTestId('undo').click()
    expect(await placeOf(page, opacity.card)).toEqual({ x: home.x + 100, y: home.y })
    await page.getByTestId('undo').click()
    expect(await placeOf(page, opacity.card)).toEqual(home)
    await expect(page.getByTestId('undo')).toBeDisabled()

    // Shift holder draget på retningen hånden går i.
    await page.keyboard.down('Shift')
    await drag(page, from, [240, 480])
    await expect(page.getByTestId('keyframe-coordinates')).toHaveText('X 0 · Y 164')
    await page.keyboard.up('Shift')
    // Escape legger alt tilbake og lagrer ingenting, og valget står.
    await page.keyboard.press('Escape')
    await page.mouse.up()
    expect(await placeOf(page, opacity.card)).toEqual(home)
    await expect(page.getByTestId('undo')).toBeDisabled()
    await expect(selected(page)).toHaveAttribute('data-target', opacity.card)
  })

  test('kontrollene endrer bare dette nøkkelbildet, til man ber om flere', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
    const { opacity } = await openKeyframes(page, 'opacity')
    await clickSlide(page, 1200, 600)

    // Glidebryteren går i steg på 10 %, og tastene er én endring hver.
    await page.getByTestId('keyframe-opacity').focus()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await expect(page.getByTestId('keyframe-opacity-value')).toHaveText('80 %')
    await expect(row(page, opacity.beside)).toContainText('80 %')

    // Rett utenfor høyre kant: et merke viser hvor det er, og kan trykkes.
    await page.getByTestId('keyframe-edge-right').click()
    await expect(page.getByTestId('keyframe-x')).toHaveAttribute('placeholder', 'kant')
    const outside = page.getByTestId('keyframe-outside')
    await expect(outside).toHaveText('Utenfor gruppen')
    await page.getByTestId('keyframe-path-keyframe').click()
    await expect(selected(page)).toHaveCount(0)
    await outside.click()
    await expect(selected(page)).toHaveAttribute('data-target', opacity.beside)

    // Piltastene i tallfeltet begynner der elementet er.
    await page.getByTestId('keyframe-x').press('ArrowDown')
    await expect(page.getByTestId('keyframe-x')).not.toHaveValue('')
    await page.getByTestId('keyframe-x').fill('-120')
    await page.getByTestId('keyframe-x').press('Enter')
    await expect(outside).toHaveCount(0)
    await page.getByTestId('theme-group-keyframe-offset-reset').click()
    await expect(page.getByTestId('keyframe-x')).toHaveValue('0')
    await expect(page.getByTestId('theme-group-keyframe-offset-reset')).toBeDisabled()

    // Opasiteten i alle nøkkelbildene: også i det siste.
    await page.getByTestId('menu-button-keyframe-scope-opacity').click()
    await page.getByTestId('context-menu').getByTestId('menu-all').click()
    await selectLast(page)
    await expect(viewport(page)).toHaveAttribute('data-keyframe-preview', '5')
    await expect(page.getByTestId('keyframe-opacity-value')).toHaveText('80 %')
  })

  test('piltastene i X flytter en tittel ved kanten inn på sliden, én piksel om gangen', { tag: '@omr-presentasjon' }, async ({ page }) => {
    // På forsiden står tittelen rett utenfor venstre kant i det første nøkkelbildet.
    const { cover } = await openKeyframes(page, 'cover')
    const x = page.getByTestId('keyframe-x')
    const title = element(page, cover.title)
    await row(page, cover.title).click()
    await expect(x).toHaveValue('')
    await expect(title).toHaveAttribute('data-element-state', 'hidden')
    // Det første trykket er nok til at den ikke lenger er helt utenfor …
    await x.press('ArrowUp')
    await expect(title).toHaveAttribute('data-element-state', 'visible')
    await expect(x).not.toHaveValue('')
    // … og ett tilbake er på kanten igjen. Lenger ut går den ikke.
    await x.press('ArrowDown')
    await expect(x).toHaveValue('')
    await expect(title).toHaveAttribute('data-element-state', 'hidden')
    await page.getByTestId('undo').click()
    await page.getByTestId('undo').click()
    await expect(page.getByTestId('undo')).toBeDisabled()
    await x.press('ArrowDown')
    await expect(page.getByTestId('undo')).toBeDisabled()
  })

  test('en justert tittel har rammen og kanten der den er tegnet', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const { titlePill } = await openKeyframes(page, 'titlePill')
    const x = page.getByTestId('keyframe-x')
    const title = element(page, titlePill.title)
    await row(page, titlePill.title).click()
    for (const align of ['Midten', 'Høyre', 'Venstre']) {
      await page.getByTestId('keyframe-align').getByLabel(align).click()
      // Omrisset ligger rundt tittelen man ser.
      await expect(async () => {
        const drawn = (await title.locator('.title-pill').boundingBox())!
        const frame = (await selected(page).boundingBox())!
        expect(Math.abs(frame.x + frame.width / 2 - (drawn.x + drawn.width / 2))).toBeLessThan(3)
        expect(Math.abs(frame.width - drawn.width)).toBeLessThan(8)
      }).toPass({ timeout: 5000 })
      for (const [edge, inwards] of [['right', 'ArrowDown'], ['left', 'ArrowUp']] as const) {
        await page.getByTestId(`keyframe-edge-${edge}`).click()
        await expect(title).toHaveAttribute('data-element-state', 'hidden')
        await x.press(inwards)
        await expect(title).toHaveAttribute('data-element-state', 'visible')
      }
      await page.getByTestId('theme-group-keyframe-offset-reset').click()
      await expect(x).toHaveValue('0')
    }
  })

  test('piltastene i X flytter flere valgte fra hver sin grense, som ett angresteg', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const { edges } = await openKeyframes(page, 'edges')
    const x = page.getByTestId('keyframe-x')
    const cards = [edges.left, edges.right]
    await row(page, edges.left).click()
    await row(page, edges.right).click({ modifiers: ['Shift'] })
    await page.getByTestId('keyframe-edge-left').click()
    for (const id of cards) await expect(element(page, id)).toHaveAttribute('data-element-state', 'hidden')

    // Begge kommer én piksel inn: feltet har ikke lenger ett tall for dem.
    await x.press('ArrowUp')
    for (const id of cards) await expect(element(page, id)).toHaveAttribute('data-element-state', 'visible')
    await expect(x).toHaveAttribute('placeholder', 'ulik')
    // Skyggen kommer først inn, så selve kortene ender like ved kanten.
    for (const id of cards) {
      const box = (await element(page, id).boundingBox())!
      const edge = (await slidePoint(page, 0, 0)).x
      expect(Math.abs(box.x + box.width - edge)).toBeLessThan(20)
    }
    await page.getByTestId('undo').click()
    for (const id of cards) await expect(element(page, id)).toHaveAttribute('data-element-state', 'hidden')
  })

  test('tittelpanel, justering, skrevet tekst og egen bevegelse', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const { reference } = await openKeyframes(page, 'reference')
    await selectLast(page)
    await expect(page.getByTestId('keyframe-stage-badge')).toHaveText('Nøkkelbilde 7 av 7')

    await row(page, reference.panel).click()
    await page.getByTestId('keyframe-panel').getByText('Trukket ned').click()
    await expect(row(page, reference.panel)).toContainText('nede')

    await row(page, reference.text).click()
    await page.getByTestId('keyframe-written').getByText('Uskrevet').click()
    await expect(row(page, reference.text)).toContainText('uskrevet')

    await row(page, reference.title).click()
    await page.getByTestId('keyframe-align').getByLabel('Høyre').click()
    await expect(row(page, reference.title)).toContainText('justert')

    // Egen bevegelse er tydelig merket, og kan fjernes igjen.
    const state = page.getByTestId('keyframe-motion-state')
    await expect(state).toHaveText('Som nøkkelbildet')
    await page.getByTestId('theme-group-keyframe-motion').getByLabel('Sprett').click()
    await expect(state).toHaveText('Egen')
    await page.getByTestId('keyframe-later').click()
    await page.getByTestId('keyframe-delay').fill('0,5')
    await page.getByTestId('keyframe-delay').press('Enter')
    await expect(row(page, reference.title)).toContainText('egen tid')
    await page.getByTestId('theme-group-keyframe-motion-reset').click()
    await expect(state).toHaveText('Som nøkkelbildet')

    // Uten valg stilles overgangen til nøkkelbildet.
    await page.getByTestId('keyframe-path-keyframe').click()
    await page.getByTestId('keyframe-start').getByText('Automatisk').click()
    await page.getByTestId('keyframe-wait').fill('1,5')
    await page.getByTestId('keyframe-wait').press('Enter')
    await expect(page.getByTestId('keyframe-wait')).toHaveValue('1,5')
    await page.getByTestId('theme-group-keyframe-entry').getByText('Med en gang').click()
    await expect(page.getByTestId('keyframe-duration')).toHaveValue('0')
  })

  test('forhåndsvisningen blar som i en presentasjon, uten markeringer', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
    const { opacity } = await openKeyframes(page, 'opacity')
    const badge = page.getByTestId('keyframe-stage-badge')
    await clickSlide(page, 1200, 600)
    await page.getByTestId('keyframe-play-from-start').click()
    await expect(badge).toContainText('Nøkkelbilde 1 av 5 – spilles av')
    await expect(page.getByTestId('keyframe-marks')).toHaveCount(0)

    // Mellomrom går videre, også rett etter at knappen er trykket.
    await page.keyboard.press(' ')
    await expect(badge).toContainText('Nøkkelbilde 2 av 5')
    await playTo(page, 3)
    await page.keyboard.press('ArrowLeft')
    await expect(badge).toContainText('Nøkkelbilde 2 av 5')
    // Et trykk på sliden er også «neste», og velger ingenting.
    await playTo(page, 3, () => clickSlide(page, 300, 700))

    // Stopp blir stående der man var, og valget består.
    await page.keyboard.press('Escape')
    await expect(badge).toHaveText('Nøkkelbilde 3 av 5')
    await expect(viewport(page)).toHaveAttribute('data-keyframe-preview', '3')
    await expect(selected(page)).toHaveAttribute('data-target', opacity.beside)

    // «Vis overgang» går av seg selv og ender i nøkkelbildet man redigerer.
    await page.getByTestId('keyframe-play-transition').click()
    await expect(badge).toContainText('spilles av')
    await expect(badge).toHaveText('Nøkkelbilde 3 av 5')
    await expect(selected(page)).toHaveCount(1)
  })

  test('hele sekvensen spilles uten trykk, og scenen viser det publikum ser', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const { edges } = await openKeyframes(page, 'edges')
    await expect(page.getByTestId('keyframe-outside')).toHaveCount(4)
    await page.getByTestId('keyframe-audience').click()
    await expect(page.getByTestId('keyframe-stage-badge')).toContainText('som publikum ser det')
    await expect(page.getByTestId('keyframe-outside')).toHaveCount(0)
    await expect(page.getByTestId('keyframe-ghost')).toHaveCount(0)
    await page.getByTestId('keyframe-audience-off').click()
    await expect(page.getByTestId('keyframe-outside')).toHaveCount(4)

    // Fra første til siste uten et trykk, og tilbake til det man redigerte.
    await page.getByTestId('keyframe-play-unattended').click()
    await expect(viewport(page)).toHaveAttribute('data-keyframe-preview', '6', { timeout: 15_000 })
    await expect(page.getByTestId('keyframe-stage-badge')).toHaveText('Nøkkelbilde 1 av 6')

    // Scenen og presentasjonen setter elementene på samme sted.
    await selectLast(page)
    const edited = await placeOf(page, edges.left)
    await page.getByTestId('present').click()
    await expect(presentView(page)).toHaveAttribute('data-step', '0')
    for (let step = 1; step <= 5; step += 1) {
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowRight')
      await expect(presentView(page)).toHaveAttribute('data-step', String(step))
    }
    const canvas = (await presentView(page).locator('.deck-page').first().boundingBox())!
    const shown = (await presentView(page).locator(`[data-element-id="${edges.left}"]`).boundingBox())!
    const unit = canvas.width / 1600
    expect(Math.round((shown.x - canvas.x) / unit)).toBe(edited.x)
    expect(Math.round((shown.y - canvas.y) / unit)).toBe(edited.y)
  })

  test('en slide uten nøkkelbilder får det første av det man gjør', { tag: '@omr-presentasjon' }, async ({ page }) => {
    const watcher = watchForErrors(page)
    await openKeyframes(page, 'plain')
    const badge = page.getByTestId('keyframe-stage-badge')
    await expect(badge).toHaveText('Sliden slik den er, uten nøkkelbilder')
    // Et drag som slippes der det begynte, endrer ingenting.
    await drag(page, [800, 600], [900, 600], [800, 600])
    await page.mouse.up()
    await expect(page.getByTestId('undo')).toBeDisabled()
    await clickSlide(page, 800, 600)
    await page.getByTestId('keyframe-visibility').getByText('Skjul').click()
    await expect(badge).toHaveText('Nøkkelbilde 1 av 1')
    await page.getByTestId('undo').click()
    await expect(badge).toHaveText('Sliden slik den er, uten nøkkelbilder')

    await page.getByTestId('keyframe-path-keyframe').click()
    await page.getByTestId('keyframes-reveal').click()
    await expect(badge).toHaveText('Nøkkelbilde 1 av 2')

    // Inndelinger har nøkkelbilder også, og linjene kan velges.
    await page.getByTestId('filmstrip-item').nth(KEYFRAMES_DECK_PAGES.section - 1).getByTestId('filmstrip-thumb').click()
    await expect(badge).toHaveText('Nøkkelbilde 1 av 3')
    await page.getByTestId('keyframe-outside').click()
    await expect(path(page)).toContainText('Undertittel')
    expect(watcher.errors).toEqual([])
  })
})

/** Gå videre til nøkkelbilde `number`. Et trykk midt i en overgang fullfører bare den. */
async function playTo(page: Page, number: number, next = () => page.keyboard.press('ArrowRight')): Promise<void> {
  const badge = page.getByTestId('keyframe-stage-badge')
  const there = `Nøkkelbilde ${number} av`
  await expect(async () => {
    if (!(await badge.textContent())!.includes(there)) await next()
    await expect(badge).toContainText(there, { timeout: 100 })
  }).toPass()
}

/** Velg det siste nøkkelbildet ved å spille dit og stoppe. */
async function selectLast(page: Page): Promise<void> {
  const badge = page.getByTestId('keyframe-stage-badge')
  const [, count] = /av (\d+)/.exec((await badge.textContent())!)!
  await page.getByTestId('keyframe-play-from-start').click()
  await expect(badge).toContainText('spilles av')
  for (let number = 2; number <= Number(count); number += 1) await playTo(page, number)
  await page.keyboard.press('Escape')
  await expect(badge).toHaveText(`Nøkkelbilde ${count} av ${count}`)
}
