/** Redigeringsflaten «Nøkkelbilder» i nettlesertestene: åpne den, og finne det den viser. */

import type { SlideTitleStyle } from '../src/domain/constants'
import { expect, type Page } from './fixtures'
import { openImportedDeck } from './deckArchive'
import { IMAGE_FILES } from './deckParts'
import { motionSettled, stage, themeWorkspace } from './helpers'
import { KEYFRAMES_DECK_PAGES, buildKeyframesDeck, type AuthoredPage } from './keyframesDeck'

/**
 * Åpne testpresentasjonen på `name`, med flaten foldet ut. `bare` tar bort
 * nøkkelbildene på siden først, og `titleStyle` bytter utformingen av slidetitlene.
 * `built` er testpresentasjonen slik den er skrevet, med nøkkelbildene.
 */
export async function openKeyframes(
  page: Page,
  name: AuthoredPage,
  { bare = false, titleStyle }: { bare?: boolean; titleStyle?: SlideTitleStyle } = {},
) {
  const built = buildKeyframesDeck()
  const deck = structuredClone(built.deck)
  const slide = deck.slides.find(({ id }) => id === built.slideIds[name])
  if (bare && slide && 'keyframes' in slide) delete slide.keyframes
  if (titleStyle) deck.theme.slideTitleStyle = titleStyle
  await openImportedDeck(page, deck, 'nokkelbilder.slaids', IMAGE_FILES, '/?nokkelbilder')
  await page.getByTestId('filmstrip-item').nth(KEYFRAMES_DECK_PAGES[name] - 1).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('bottom-surface-keyframes').click()
  await motionSettled(themeWorkspace(page))
  await expect(viewport(page)).toHaveAttribute('data-keyframe-preview', bare || name === 'plain' ? '0' : '1')
  return { ...built.elements, built }
}

export const viewport = (page: Page) => page.getByTestId('stage-viewport')
export const badge = (page: Page) => page.getByTestId('keyframe-stage-badge')
export const path = (page: Page) => page.getByTestId('keyframe-path')
export const selected = (page: Page) => page.getByTestId('keyframe-selected')
export const row = (page: Page, id: string) => page.locator(`[data-testid="keyframe-element"][data-target="${id}"]`)
export const element = (page: Page, id: string) => stage(page).locator(`[data-element-id="${id}"]`)

/**
 * Gå videre til nøkkelbilde `number`. Et trykk midt i en overgang fullfører bare
 * den, og det trykkes aldri når målet er nådd. Målet må bli stående til neste
 * trykk: et som går videre av seg selv, kan være passert før det leses.
 */
export async function playTo(page: Page, number: number, next = () => page.keyboard.press('ArrowRight')): Promise<void> {
  await expect(async () => {
    const [, current] = /Nøkkelbilde (\d+) av/.exec((await badge(page).textContent())!) ?? []
    if (Number(current ?? 0) < number) await next()
    await expect(badge(page)).toContainText(`Nøkkelbilde ${number} av`, { timeout: 100 })
  }).toPass()
}

/** Velg det siste nøkkelbildet i filmstripen. */
export async function selectLast(page: Page): Promise<void> {
  const [, count] = /av (\d+)/.exec((await badge(page).textContent())!)!
  await page.getByTestId('keyframe-thumb').last().click()
  await expect(badge(page)).toHaveText(`Nøkkelbilde ${count} av ${count}`)
}
