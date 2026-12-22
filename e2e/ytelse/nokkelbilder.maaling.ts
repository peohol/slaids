/**
 * Målingene av ytelse før og etter nøkkelbilder (`docs/KEYFRAMES_QA.md`,
 * «Ytelse»). Hver runde er en ny nettleserkontekst med det samme dekket, og
 * hver handling gjentas i runden; tallene er medianen av rundene, med laveste
 * og høyeste runde ved siden av.
 *
 *   npx playwright test -c e2e/ytelse
 *   SLAIDS_MAALING_RUNDER=9 npx playwright test -c e2e/ytelse
 *
 * Resultatet skrives som en tabell og til `test-results/ytelse.json`.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import type { CDPSession, Page } from '@playwright/test'
import { openImportedDeck } from '../deckArchive'
import { expect, test } from '../fixtures'
import { caretInto, enterContentMode, enterZoneMode, stage, waitForSaved } from '../helpers'
import { FIRST_LONG_STATE, PERF_FILES, PERF_PAGES, PERF_STATES_PAGE, buildPerfDeck } from './perfDeck'
import { installDrawCounter, readDraws, type Draws } from './drawCounter'

const ROUNDS = Number(process.env.SLAIDS_MAALING_RUNDER ?? 5)
/** Ganger hver handling gjentas i en runde. */
const REPEATS = 6
/** Pekerbevegelser i ett drag. */
const MOVES = 60

/** Det én handling kostet. */
interface Cost extends Draws {
  /** Tid hovedtråden arbeidet, ms. */
  taskMs: number
  /** Tid i JavaScript, ms. */
  scriptMs: number
  /** Ganger nettleseren la ut siden på nytt. */
  layouts: number
}

const COST_KEYS = ['taskMs', 'scriptMs', 'layouts', 'commits', 'components', 'stage', 'filmstrip', 'present'] as const

/** Handling → én kostnad per runde. */
const results = new Map<string, Cost[]>()

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Om noe med en slutt beveger seg. Et drag holder elementet med en animasjon som står, og den teller ikke. */
const moving = (page: Page): Promise<boolean> =>
  page.evaluate(() =>
    document.getAnimations().some(({ playState, effect }) => playState === 'running' && effect?.getComputedTiming().endTime !== Infinity),
  )

/** Vent til siden er i ro: ingen endelig animasjon, og ingen oppdatering på 200 ms. */
async function quiet(page: Page): Promise<void> {
  let last = -1
  await expect
    .poll(
      async () => {
        const { commits } = await readDraws(page)
        const still = commits === last && !(await moving(page))
        last = commits
        return still
      },
      { intervals: [200] },
    )
    .toBe(true)
}

async function reading(page: Page, session: CDPSession): Promise<Cost> {
  const { metrics } = await session.send('Performance.getMetrics')
  const value = (name: string): number => metrics.find((metric) => metric.name === name)?.value ?? 0
  return {
    taskMs: value('TaskDuration') * 1000,
    scriptMs: value('ScriptDuration') * 1000,
    layouts: value('LayoutCount'),
    ...(await readDraws(page)),
  }
}

/** Mål `act` og alt den setter i gang, delt på `per`. */
async function cost(page: Page, session: CDPSession, act: () => Promise<void>, per = 1): Promise<Cost> {
  const before = await reading(page, session)
  await act()
  await quiet(page)
  const after = await reading(page, session)
  return Object.fromEntries(COST_KEYS.map((key) => [key, (after[key] - before[key]) / per])) as unknown as Cost
}

/** Gjenta handlingen og ta vare på rundens median. */
async function repeated(page: Page, session: CDPSession, name: string, act: (index: number) => Promise<void>, times = REPEATS): Promise<void> {
  const costs: Cost[] = []
  for (let index = 0; index < times; index += 1) costs.push(await cost(page, session, () => act(index)))
  keep(name, Object.fromEntries(COST_KEYS.map((key) => [key, median(costs.map((one) => one[key]))])) as unknown as Cost)
}

function keep(name: string, one: Cost): void {
  results.set(name, [...(results.get(name) ?? []), one])
}

/** Neste bilde på skjermen, så hver pekerbevegelse behandles for seg. */
const nextFrame = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))

/** Dra pekeren ut fra `from` og tilbake, én bevegelse per bilde på skjermen. */
async function sweep(page: Page, from: { x: number; y: number }): Promise<void> {
  for (let move = 1; move <= MOVES; move += 1) {
    const away = 2 * (move <= MOVES / 2 ? move : MOVES - move)
    await page.mouse.move(from.x + away, from.y + away)
    await nextFrame(page)
  }
}

async function openPage(page: Page, number: number): Promise<void> {
  await page.getByTestId('filmstrip-thumb').nth(number - 1).click()
  await expect(page.getByTestId('filmstrip-item').nth(number - 1).getByTestId('filmstrip-thumb')).toHaveAttribute('aria-current', 'true')
  await quiet(page)
}

for (let round = 1; round <= ROUNDS; round += 1) {
  test(`runde ${round}`, async ({ page }) => {
    await installDrawCounter(page)
    const session = await page.context().newCDPSession(page)
    await session.send('Performance.enable')

    // Importen og den første åpningen er oppsett; det som måles, er å åpne dekket fra biblioteket.
    await openImportedDeck(page, buildPerfDeck(), 'ytelse.slaids', PERF_FILES)
    await expect(page.getByTestId('filmstrip-item')).toHaveCount(PERF_PAGES)
    await quiet(page)
    await page.getByTestId('back-to-library').click()
    await expect(page.getByTestId('presentation-card')).toHaveCount(1)
    await quiet(page)
    keep(
      'Åpne dekket i editoren',
      await cost(page, session, async () => {
        await page.getByTestId('open-presentation').first().click()
        await expect(page.getByTestId('filmstrip-item')).toHaveCount(PERF_PAGES)
        await expect(stage(page)).toBeVisible()
      }),
    )

    // Redigering på en slide uten tilstander.
    await openPage(page, 2)
    await repeated(page, session, 'Bytte slide i editoren', async (index) => {
      await page.getByTestId('filmstrip-thumb').nth(2 + index).click()
    })
    await openPage(page, 4)
    await enterContentMode(page)
    await caretInto(stage(page).locator('.slide-zone .tiptap').first())
    await repeated(page, session, 'Skrive ett tegn', async () => {
      await page.keyboard.type('a')
    })
    await waitForSaved(page)
    await enterZoneMode(page)
    const handle = (await stage(page).getByTestId('ratio-handle').first().boundingBox())!
    const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await quiet(page)
    keep(
      'Dra en sonekant, per bevegelse',
      await cost(
        page,
        session,
        () => sweep(page, from),
        MOVES,
      ),
    )
    await page.mouse.up()
    await enterContentMode(page)

    // Arbeidsflaten på sliden med mange tilstander.
    await openPage(page, PERF_STATES_PAGE)
    keep(
      'Åpne arbeidsflaten',
      await cost(page, session, async () => {
        await page.getByTestId('bottom-surface-keyframes').click()
        await expect(page.getByTestId('keyframe-thumb').first()).toBeVisible()
      }),
    )
    await page.getByTestId('keyframe-thumb').first().click()
    await repeated(page, session, 'Velge neste tilstand i arbeidsflaten', async () => {
      await page.keyboard.press('ArrowDown')
    })
    // Et kort dras på scenen, og så endres opasiteten i ett nøkkelbilde.
    const card = (await stage(page).locator('.slide-zone').first().boundingBox())!
    const grip = { x: card.x + card.width / 2, y: card.y + card.height / 2 }
    await page.mouse.click(grip.x, grip.y)
    await expect(page.getByTestId('keyframe-selected')).toBeVisible()
    await page.mouse.down()
    await page.mouse.move(grip.x + 40, grip.y + 40)
    await quiet(page)
    keep(
      'Dra et element, per bevegelse',
      await cost(page, session, () => sweep(page, { x: grip.x + 40, y: grip.y + 40 }), MOVES),
    )
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await page.getByTestId('keyframe-opacity').focus()
    await repeated(page, session, 'Endre ett nøkkelbilde', async () => {
      await page.keyboard.press('ArrowLeft')
    })
    await waitForSaved(page)
    await page.getByTestId('bottom-surface-theme').click()
    await page.getByTestId('theme-workspace-collapse').click()

    // Presentasjon: først uten tilstander, så gjennom dem.
    await openPage(page, 2)
    const view = page.getByTestId('present-view')
    keep(
      'Starte presentasjonen',
      await cost(page, session, async () => {
        await page.getByTestId('present').click()
        await expect(view).toBeVisible()
      }),
    )
    await repeated(page, session, 'Bla til neste slide', async () => {
      await page.keyboard.press('ArrowRight')
    })
    while (Number(await view.getAttribute('data-page')) < PERF_STATES_PAGE) await page.keyboard.press('ArrowRight')
    await expect(view).toHaveAttribute('data-step', '0')
    await quiet(page)
    await repeated(page, session, 'Bla til neste tilstand, med animasjon', async (index) => {
      await page.keyboard.press('ArrowRight')
      await expect(view).toHaveAttribute('data-step', String(index + 1))
    })
    // De siste overgangene varer mye lenger, og skal ikke gi flere tegninger.
    while (Number(await view.getAttribute('data-step')) < FIRST_LONG_STATE - 1) await page.keyboard.press('ArrowRight')
    await quiet(page)
    await repeated(page, session, 'Bla til neste tilstand, med 2 s animasjon', async (index) => {
      await page.keyboard.press('ArrowRight')
      await expect(view).toHaveAttribute('data-step', String(FIRST_LONG_STATE + index))
    }, 2)
  })
}

test.afterAll(() => {
  if (results.size === 0) return
  const show = (value: number): string => (value >= 100 ? value.toFixed(0) : Number(value.toFixed(1)).toString())
  const rows = [...results].map(([name, rounds]) => {
    const middle = (key: keyof Cost): string => show(median(rounds.map((one) => one[key])))
    const tasks = rounds.map((one) => one.taskMs)
    return `| ${name} | ${middle('taskMs')} (${show(Math.min(...tasks))}–${show(Math.max(...tasks))}) | ${middle('scriptMs')} | ${middle('layouts')} | ${middle('components')} | ${middle('stage')} | ${middle('filmstrip')} | ${middle('present')} |`
  })
  console.log(
    [
      '',
      '| Handling | Arbeid, ms (lavest–høyest) | JavaScript, ms | Utlegginger | Komponenter | Scenen og bunnflaten | Filmstripen | Presentasjonen |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      ...rows,
      '',
    ].join('\n'),
  )
  mkdirSync('test-results', { recursive: true })
  writeFileSync('test-results/ytelse.json', `${JSON.stringify(Object.fromEntries(results), null, 2)}\n`)
})
