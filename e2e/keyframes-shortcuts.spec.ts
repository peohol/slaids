/**
 * Hurtigvalgene i redigeringsflaten «Nøkkelbilder» (IMPLEMENTATION_PLAN.md
 * § 24.2 K): hurtigkommandoene som lager nøkkelbilder, og hurtiginnstillingene
 * som setter verdier.
 */

import { expect, test, type Page } from './fixtures'
import { clickSlide, watchForErrors } from './helpers'
import { badge, element, openKeyframes, path, playTo, row, selectLast, selected } from './keyframesHelpers'

const command = (page: Page, id: 'reveal' | 'hide' | 'highlight' | 'clear') => page.getByTestId(`keyframe-command-${id}`)
const preset = (page: Page, name: string) => page.getByTestId('keyframe-preset').getByText(name, { exact: true })
const opacityValue = (page: Page) => page.getByTestId('keyframe-opacity-value')

test('tre kort avdekkes med tre valg og tre trykk', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
  const watcher = watchForErrors(page)
  const { automatic } = await openKeyframes(page, 'automatic', { bare: true })
  const cards = [automatic.first, automatic.second, automatic.third]
  for (const [index, x] of [280, 800, 1320].entries()) {
    await clickSlide(page, x, 700)
    await expect(selected(page)).toHaveAttribute('data-target', cards[index])
    await command(page, 'reveal').click()
    // Det nye nøkkelbildet er valgt, så det neste kortet kan tas med en gang.
    await expect(badge(page)).toHaveText(`Nøkkelbilde ${index + 2} av ${index + 2}`)
  }

  // Spilt av kommer kortene ett for ett.
  await page.getByTestId('keyframe-play-from-start').click()
  for (let shown = 0; shown <= 3; shown += 1) {
    await playTo(page, shown + 1)
    for (const [index, card] of cards.entries()) {
      await expect(element(page, card)).toHaveAttribute('data-element-state', index < shown ? 'visible' : 'hidden')
    }
  }
  await page.keyboard.press('Escape')

  // Hvert trykk er ett angresteg, og det første tok også det første nøkkelbildet.
  for (const text of ['Nøkkelbilde 3 av 3', 'Nøkkelbilde 2 av 2', 'Sliden slik den er, uten nøkkelbilder']) {
    await page.getByTestId('undo').click()
    await expect(badge(page)).toHaveText(text)
  }
  await expect(page.getByTestId('undo')).toBeDisabled()
  expect(watcher.errors).toEqual([])
})

test('fremheving, oppheving og skjuling, i et nytt nøkkelbilde eller i dette', { tag: '@omr-presentasjon' }, async ({ page }) => {
  const { automatic } = await openKeyframes(page, 'automatic', { bare: true })
  await clickSlide(page, 800, 700)
  await expect(command(page, 'clear')).toBeDisabled()
  await command(page, 'highlight').click()
  await expect(badge(page)).toHaveText('Nøkkelbilde 2 av 2')
  await expect(row(page, automatic.first)).toContainText('30 %')
  await expect(row(page, automatic.second)).not.toContainText('%')

  // Et annet kort kan overta uten noe imellom.
  await clickSlide(page, 280, 700)
  await command(page, 'highlight').click()
  await expect(badge(page)).toHaveText('Nøkkelbilde 3 av 3')
  await expect(row(page, automatic.first)).not.toContainText('%')
  await expect(row(page, automatic.second)).toContainText('30 %')

  await command(page, 'clear').click()
  await expect(badge(page)).toHaveText('Nøkkelbilde 4 av 4')
  await expect(row(page, automatic.second)).not.toContainText('%')
  await expect(command(page, 'clear')).toBeDisabled()

  // «Dette» endrer det valgte nøkkelbildet, og valget huskes til neste element.
  await page.getByTestId('keyframe-command-into').getByText('Dette').click()
  await clickSlide(page, 1320, 700)
  await command(page, 'hide').click()
  await expect(badge(page)).toHaveText('Nøkkelbilde 4 av 4')
  await expect(row(page, automatic.third)).toContainText('skjult')
})

test('en hurtiginnstilling brukes med ett trykk, og verdiene er en kopi', { tag: ['@pr', '@omr-presentasjon'] }, async ({ page }) => {
  const watcher = watchForErrors(page)
  const { automatic } = await openKeyframes(page, 'automatic', { bare: true })
  await clickSlide(page, 280, 700)
  await expect(preset(page, 'Normal')).toHaveAttribute('aria-pressed', 'true')
  await preset(page, 'Før landing').click()
  await expect(preset(page, 'Før landing')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('keyframe-y')).toHaveValue('-30')
  await expect(opacityValue(page)).toHaveText('0 %')

  // Tilpasset etterpå, og lagret som en ny som bare gjelder opasiteten.
  await page.getByTestId('keyframe-opacity').focus()
  for (let step = 0; step < 4; step += 1) await page.keyboard.press('ArrowRight')
  await expect(opacityValue(page)).toHaveText('40 %')
  await page.getByTestId('keyframe-preset-new').click()
  const name = page.getByTestId('keyframe-preset-name')
  await expect(name).toBeFocused()
  await expect(page.getByTestId('keyframe-preset-save')).toBeDisabled()
  await expect(page.getByTestId('keyframe-preset-save')).toBeInViewport({ ratio: 1 })
  await name.fill('Svak')
  await page.getByRole('checkbox', { name: 'Forskyvning' }).uncheck()
  await name.press('Enter')
  await expect(preset(page, 'Svak')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('keyframe-preset-new')).toBeFocused()

  // Brukt på et annet kort lar den forskyvningen der stå.
  await clickSlide(page, 800, 700)
  await page.getByTestId('keyframe-y').fill('50')
  await page.getByTestId('keyframe-y').press('Enter')
  await preset(page, 'Svak').click()
  await expect(opacityValue(page)).toHaveText('40 %')
  await expect(page.getByTestId('keyframe-y')).toHaveValue('50')

  // Endret, omdøpt og slettet: det som alt er satt, står.
  const menu = async (label: string) => {
    await page.getByTestId('keyframe-preset-menu').click()
    await page.getByRole('menuitem', { name: label }).click()
  }
  await page.getByTestId('keyframe-visibility').getByText('Skjul').click()
  await menu('Endre til slik det valgte ser ut nå …')
  await expect(page.getByRole('checkbox', { name: 'Forskyvning' })).not.toBeChecked()
  await page.getByTestId('keyframe-preset-save').click()
  await expect(preset(page, 'Svak')).toHaveAttribute('aria-pressed', 'true')
  await expect(row(page, automatic.first)).toContainText('40 %')

  await menu('Gi nytt navn …')
  await expect(name).toBeFocused()
  await name.fill('Borte')
  // Escape lukker bare skjemaet, både fra feltet og fra en knapp, og valget står.
  await name.press('Escape')
  await expect(preset(page, 'Svak')).toBeVisible()
  await expect(selected(page)).toHaveAttribute('data-target', automatic.second)
  await menu('Gi nytt navn …')
  await page.getByTestId('keyframe-preset-save').press('Escape')
  await expect(preset(page, 'Svak')).toBeVisible()
  await expect(selected(page)).toHaveAttribute('data-target', automatic.second)
  await menu('Gi nytt navn …')
  await name.fill('Borte')
  await name.press('Enter')
  await expect(preset(page, 'Borte')).toHaveAttribute('aria-pressed', 'true')

  await menu('Slett')
  await expect(preset(page, 'Borte')).toHaveCount(0)
  await expect(row(page, automatic.second)).toContainText('skjult')
  await page.getByTestId('undo').click()
  await expect(preset(page, 'Borte')).toBeVisible()
  expect(watcher.errors).toEqual([])
})

test('bare innstillingene som passer det valgte, vises', { tag: '@omr-presentasjon' }, async ({ page }) => {
  const { opacity } = await openKeyframes(page, 'opacity', { titleStyle: 'text' })
  const names = page.getByTestId('keyframe-preset')
  await row(page, opacity.panel).click()
  await expect(names).toHaveText(['Normal', 'Trukket ned', 'Skjult'])

  // Et kort og et tittelpanel har ingen felles, men kommandoene gjelder begge.
  await row(page, opacity.card).click({ modifiers: ['Shift'] })
  await expect(page.getByTestId('theme-group-keyframe-presets')).toHaveCount(0)
  await expect(command(page, 'reveal')).toBeVisible()

  // Slidetittelen har både forskyvning og skrevet tekst, men de lagres hver for seg.
  await selectLast(page)
  await row(page, opacity.title).click()
  await page.getByTestId('keyframe-preset-new').click()
  const [offset, written] = ['Forskyvning', 'Skrevet tekst'].map((label) => page.getByRole('checkbox', { name: label }))
  await expect(written).toBeDisabled()
  await offset.uncheck()
  await page.getByRole('checkbox', { name: 'Justering' }).uncheck()
  await written.check()
  await expect(offset).toBeDisabled()
  // Skjemaet er rullet frem til høyre, og stien står fortsatt der den sier hva som er valgt.
  await page.getByTestId('theme-group-keyframe-motion').scrollIntoViewIfNeeded()
  await expect(path(page).locator('[aria-current]')).toBeInViewport()
  await page.getByTestId('keyframe-preset-name').fill('Uskrevet tittel')
  await page.getByTestId('keyframe-preset-save').click()
  await expect(preset(page, 'Uskrevet tittel')).toHaveAttribute('aria-pressed', 'true')
})
