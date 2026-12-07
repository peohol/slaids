/**
 * Å lese og spille testpresentasjonen for overganger og presentasjonstrinn i
 * `PresentationPlayer`, med testkrokene i `IMPLEMENTATION_PLAN.md` § 24.1 K.
 * Delt av den lokale og den offentlige visningen, så de prøves med nøyaktig
 * samme forventninger.
 */

import { expect, type Locator, type Page } from './fixtures'
import { motionSettled } from './helpers'
import type { ElementShown, StepsDeck, StepsPosition } from './stepsDeck'

export const presentView = (page: Page): Locator => page.getByTestId('present-view')

/** Vent til ingen overgang eller trinnanimasjon pågår, og alt har landet. */
export async function playerSettled(page: Page): Promise<void> {
  const view = presentView(page)
  await expect(view).not.toHaveAttribute('data-animating', /.*/)
  await expect(view.locator('.present__page[data-role="leaving"]')).toHaveCount(0)
  await motionSettled(view)
}

/** En sones trinntilstand og effektive opasitet, slik siden selv måler dem. */
interface ZoneSeen {
  node: string
  state: string
  opacity: number
}

type ZoneReader = (root: Element, top: Element | null) => ZoneSeen[]

/**
 * Legg målingen inn i siden, én gang, så spilleren, editorens scene og
 * opptaket av den utgående siden måles med nøyaktig samme regel:
 * tilstanden fra `data-step-state`, og opasiteten som produktet fra teksten
 * eller bildet og opp til, men ikke med, `top` (`null`: hele dokumentet).
 * Skjult (`visibility: hidden`) er 0. Avrundet til to desimaler.
 */
async function installZoneReader(page: Page): Promise<void> {
  await page.evaluate(() => {
    const host = window as unknown as { stepZones?: ZoneReader }
    if (host.stepZones) return
    host.stepZones = (root, top) =>
      [...root.querySelectorAll<HTMLElement>('.slide-zone[data-step-state]')]
        .filter((zone) => top !== null || !zone.closest('[data-role="leaving"]'))
        .map((zone) => {
          // Teksten eller bildet: det som har en farge publikum ser, under alle lagene.
          const ink = zone.querySelector('img.image-panel__img, .tiptap p, p') ?? zone
          let opacity = getComputedStyle(ink).visibility === 'hidden' ? 0 : 1
          for (let at: Element | null = ink; at && at !== top; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity)
          return { node: zone.dataset.nodeId!, state: zone.dataset.stepState!, opacity: Math.round(opacity * 100) / 100 }
        })
  })
}

/**
 * Hvert elements trinntilstand og effektive opasitet under `root`: spilleren
 * eller editorens scene. Sonene på en utgående side i en overgang telles ikke.
 */
export async function readStepStates(
  root: Locator,
  built: StepsDeck,
): Promise<Pick<StepsPosition, 'shown' | 'opacity'>> {
  await installZoneReader(root.page())
  const zones = await root.evaluate((element) => (window as unknown as { stepZones: ZoneReader }).stepZones(element, null))
  const contentOf = Object.fromEntries(Object.entries(built.zoneOf).map(([content, node]) => [node, content]))
  const shown: Record<string, ElementShown> = {}
  const opacity: Record<string, number> = {}
  for (const zone of zones) {
    const id = contentOf[zone.node] ?? `ukjent sone ${zone.node}`
    shown[id] = zone.state as ElementShown
    opacity[id] = zone.opacity
  }
  return { shown, opacity }
}

/** Det som faktisk vises: side, trinn og hvert elements tilstand og effektive opasitet. */
export async function readPosition(page: Page, built: StepsDeck): Promise<StepsPosition> {
  const view = presentView(page)
  const attribute = async (name: string) => Number(await view.getAttribute(name))
  return {
    page: await attribute('data-page'),
    step: await attribute('data-step'),
    stepCount: await attribute('data-step-count'),
    ...(await readStepStates(view, built)),
  }
}

/** Sammenlign det som vises med forventningen, med en melding som sier hvor. */
export async function expectPosition(page: Page, built: StepsDeck, expected: StepsPosition, where: string): Promise<void> {
  await playerSettled(page)
  const actual = await readPosition(page, built)
  expect(actual, `${where}: side ${expected.page}, trinn ${expected.step}`).toEqual(expected)
}

/** Det spilleren gjorde mens en handling pågikk, sett av en observatør i siden. */
export interface MotionRecord {
  transitions: string[]
  animating: boolean
  maxPages: number
  maxVideoFrames: number
  maxMiniapps: number
  leavingNotInert: boolean
  /** Trinntilstand og effektiv opasitet på den utgående siden, hver gang de så annerledes ut (`leavingSnapshot`). */
  leavingStates: string[]
}

/**
 * Trinntilstanden og den effektive opasiteten på en side som tekst,
 * `node=tilstand@opasitet` sortert, slik `recordMotion` skriver den.
 */
export function leavingSnapshot(built: StepsDeck, position: Pick<StepsPosition, 'shown' | 'opacity'>): string {
  return Object.entries(position.shown)
    .map(([content, state]) => `${built.zoneOf[content]}=${state}@${position.opacity[content]}`)
    .sort()
    .join(',')
}

/** Start opptak av spillerens tilstand. Returnerer en funksjon som stopper og leser opptaket. */
export async function recordMotion(page: Page): Promise<() => Promise<MotionRecord>> {
  await installZoneReader(page)
  await presentView(page).evaluate((root) => {
    const read = (window as unknown as { stepZones: ZoneReader }).stepZones
    const record: MotionRecord = { transitions: [], animating: false, maxPages: 0, maxVideoFrames: 0, maxMiniapps: 0, leavingNotInert: false, leavingStates: [] }
    const look = () => {
      const transition = root.getAttribute('data-transition')
      if (transition && record.transitions.at(-1) !== transition) record.transitions.push(transition)
      if (root.hasAttribute('data-animating')) record.animating = true
      record.maxPages = Math.max(record.maxPages, root.querySelectorAll('.present__page').length)
      record.maxVideoFrames = Math.max(record.maxVideoFrames, root.querySelectorAll('iframe[data-testid="video-player-frame"], .video-surface iframe').length)
      record.maxMiniapps = Math.max(record.maxMiniapps, root.querySelectorAll('.interactive-runtime').length)
      for (const leaving of root.querySelectorAll('.present__page[data-role="leaving"]')) {
        if (!leaving.hasAttribute('inert')) record.leavingNotInert = true
        // Opasiteten regnes opp til kopien selv, så overgangens egen toning ikke tas med.
        const snapshot = read(leaving, leaving)
          .map((zone) => `${zone.node}=${zone.state}@${zone.opacity}`)
          .sort()
          .join(',')
        if (record.leavingStates.at(-1) !== snapshot) record.leavingStates.push(snapshot)
      }
    }
    // Endringer i DOM-en fanges med en gang de skjer, og endringer som bare
    // skjer i CSS (en opasitet som tones), fanges i hvert bilde.
    const observer = new MutationObserver(look)
    observer.observe(root, { subtree: true, childList: true, attributes: true })
    let frame = 0
    const everyFrame = () => {
      look()
      frame = requestAnimationFrame(everyFrame)
    }
    everyFrame()
    const stop = () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
    ;(window as unknown as { stepsMotion: { record: MotionRecord; stop: () => void } }).stepsMotion = { record, stop }
  })
  return async () =>
    presentView(page).evaluate(() => {
      const motion = (window as unknown as { stepsMotion: { record: MotionRecord; stop: () => void } }).stepsMotion
      motion.stop()
      return motion.record
    })
}

/**
 * Sonenes rektangler i logiske slidepiksler, på siden som vises under `root`:
 * spillerens nåværende side eller editorens scene. Samme mål for begge, så
 * de kan sammenlignes med hverandre.
 */
export async function slideZoneRects(root: Locator): Promise<Record<string, number[]>> {
  return root.evaluate((element) => {
    const current = element.querySelector('.present__page[data-role="current"]') ?? element
    const slide = (current.matches('.slide') ? current : current.querySelector('.slide')) as HTMLElement
    const box = slide.getBoundingClientRect()
    const scale = box.width / 1600
    const round = (value: number) => Math.round(value * 100) / 100
    return Object.fromEntries(
      [...slide.querySelectorAll<HTMLElement>('.slide-zone[data-node-id]')].map((zone) => {
        const rect = zone.getBoundingClientRect()
        return [zone.dataset.nodeId!, [rect.left - box.left, rect.top - box.top, rect.width, rect.height].map((v) => round(v / scale))]
      }),
    )
  })
}
