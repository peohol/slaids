/**
 * Felles for nettlesertestene av nøkkelbilder: å starte visningen av et dekk,
 * stoppe bevegelsen på et bestemt tidspunkt, og måle det som tegnes da. Tiden
 * står under målingene, så de ikke avhenger av hvor rask maskinen er.
 */

import { expect, type Page } from './fixtures'
import { openImportedDeck } from './deckArchive'
import { presentView } from './stepsPlayer'
import type { Fill } from '../src/domain/fill'
import { createPresentation } from '../src/domain/presentation'
import type { ElementMotion, ElementState, Keyframe } from '../src/domain/keyframes/types'
import type { Presentation, PresentationTheme, Slide } from '../src/domain/types'

/** Et dekk der `slide` er side 2, i temaet med skygger. */
export function deckOf(slide: Slide, theme: Partial<PresentationTheme> = {}): Presentation {
  const base = createPresentation({ title: 'Nøkkelbilder' })
  return { ...base, theme: { ...base.theme, boxShadows: true, ...theme }, slides: [base.slides[0], slide] }
}

/**
 * En bakgrunn med smale striper. En ensfarget bakgrunn er den samme uskarp som
 * skarp, og da tegnes ikke noe filterlag.
 */
export const STRIPES: Fill = {
  type: 'linear',
  angle: 90,
  stops: Array.from({ length: 8 }, (_, i) => ({ color: i % 2 ? '#0b1f3a' : '#f3c969', start: i * 12.5, end: (i + 1) * 12.5 })),
  midpoints: Array.from({ length: 7 }, () => 50),
  aspectRatio: null,
}

export function onStripes(deck: Presentation): Presentation {
  const [cover, ...rest] = deck.slides
  if (cover.kind !== 'section') throw new Error('Dekket begynner ikke med en forside')
  return { ...deck, slides: [{ ...cover, backgroundColor: STRIPES }, ...rest] }
}

export const frame = (id: string, elements?: Record<string, ElementState>): Keyframe => ({ id, ...(elements ? { elements } : {}) })
export const linear = (durationMs: number, delayMs?: number): ElementMotion => ({ durationMs, easing: 'linear', ...(delayMs ? { delayMs } : {}) })

/** Start visningen på dekkets andre slide. */
export async function present(page: Page, deck: Presentation) {
  await openImportedDeck(page, deck, 'nokkelbilder.slaids')
  await page.getByTestId('filmstrip-item').nth(1).getByTestId('filmstrip-thumb').click()
  await page.getByTestId('present').click()
  const view = presentView(page)
  await expect(view).toHaveAttribute('data-step', '0')
  await page.evaluate(() => document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))))
  return view
}

/**
 * Trykk en tast og stopp bevegelsen før den er kommet noe sted.
 *
 * Tidtakeren spilleren avslutter bevegelsen med, holdes også igjen. Ellers
 * ville målingene vært et kappløp med den. `finish` lar den gå av.
 */
export async function pressAndFreeze(page: Page, key: string): Promise<void> {
  await page.evaluate((pressed) => {
    const poseAnimations = () =>
      document.getAnimations().filter((animation) => (animation.effect as KeyframeEffect).target?.closest('.pose-box'))
    const earlier = new Set(poseAnimations())
    const host = window as unknown as { heldTimers?: (() => void)[] }
    const held: (() => void)[] = (host.heldTimers = [])
    const { setTimeout } = window
    window.setTimeout = ((run: () => void, ms?: number) =>
      ms !== undefined && ms > 50 ? -held.push(run) : setTimeout(run, ms)) as typeof window.setTimeout
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: pressed, bubbles: true, cancelable: true }))
    return new Promise<void>((done) => {
      const freeze = (): void => {
        // Bevegelsen trykket avbryter, står til den nye er tegnet.
        const animations = poseAnimations()
        if (animations.length === 0 || animations.some((animation) => earlier.has(animation))) return void requestAnimationFrame(freeze)
        animations.forEach((animation) => animation.pause())
        window.setTimeout = setTimeout
        done()
      }
      freeze()
    })
  }, key)
}

/** Sett hele bevegelsen på ett tidspunkt. */
export async function seek(page: Page, ms: number): Promise<void> {
  await page.evaluate((time) => {
    const moving = document.getAnimations().filter((animation) => (animation.effect as KeyframeEffect).target?.closest('.pose-box'))
    if (moving.length === 0) throw new Error('Ingen bevegelse å stille')
    for (const animation of moving) animation.currentTime = time
  }, ms)
}

export interface Drawn {
  /** Hva delen tegnes med, regnet opp gjennom alle forfedrene. */
  opacity: number
  /** Skyggens største alfa, ganget med det samme. 0 uten skygge. */
  shadow: number
}

/** Det hver velger tegnes med. `opacity` er produktet av opasitet og `filter: opacity()` fra delen til siden. */
export async function drawn(page: Page, selectors: Record<string, string>): Promise<Record<string, Drawn>> {
  return presentView(page).evaluate((root, wanted) => {
    const number = (match: RegExpExecArray | null) => (match ? Number(match[1]) : 1)
    return Object.fromEntries(
      Object.entries(wanted).map(([name, selector]) => {
        const found = root.querySelector(`.present__page[data-role="current"] ${selector}`)
        if (!found) throw new Error(`Fant ikke ${name}: ${selector}`)
        let opacity = getComputedStyle(found).visibility === 'hidden' ? 0 : 1
        for (let at: Element | null = found; at && at !== root; at = at.parentElement) {
          const s = getComputedStyle(at)
          opacity *= Number(s.opacity) * number(/opacity\(([\d.]+)\)/.exec(s.filter))
        }
        const alphas = [...getComputedStyle(found).boxShadow.matchAll(/rgba?\(([^)]*)\)/g)].map(([, parts]) => {
          const values = parts.split(/[,\s/]+/).filter(Boolean)
          return values.length > 3 ? Number(values[3]) : 1
        })
        return [name, { opacity, shadow: Math.max(0, ...alphas) * opacity }]
      }),
    )
  }, selectors)
}

/** Forfedre til et bakteppe som ville tatt uskarpheten fra det (§ 24.2 H). */
export async function blurKillers(page: Page): Promise<string[]> {
  return presentView(page).evaluate((root) => {
    const layers = [...root.querySelectorAll('.present__page[data-role="current"] .surface-layer--filter')]
    if (layers.length === 0) return ['fant ingen filterlag']
    return layers.flatMap((layer) => {
      const found: string[] = []
      if (getComputedStyle(layer).backdropFilter === 'none') found.push('laget har mistet filteret')
      for (let at = layer.parentElement; at && at !== root; at = at.parentElement) {
        const s = getComputedStyle(at)
        if (Number(s.opacity) < 1 || s.filter !== 'none' || s.clipPath !== 'none' || s.maskImage !== 'none' || /opacity|filter/.test(s.willChange)) {
          found.push(`${at.className} (opasitet ${s.opacity}, filter ${s.filter})`)
        }
      }
      return found
    })
  })
}

/** Hvor en boks tegnes, i logiske slidepiksler. */
export async function drawnAt(page: Page, selector: string): Promise<{ x: number; y: number; width: number; height: number }> {
  return presentView(page).evaluate((root, wanted) => {
    const slide = root.querySelector('.present__page[data-role="current"] .slide')!
    const [from, box] = [slide.getBoundingClientRect(), slide.querySelector(wanted)!.getBoundingClientRect()]
    const unit = from.width / 1600
    return { x: (box.left - from.left) / unit, y: (box.top - from.top) / unit, width: box.width / unit, height: box.height / unit }
  }, selector)
}

export const state = (page: Page, id: string) => presentView(page).locator(`.present__page[data-role="current"] [data-element-id="${id}"]`)

/** Fullfør bevegelsen. */
export async function finish(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))) animation.finish()
    }
    ;(window as unknown as { heldTimers?: (() => void)[] }).heldTimers?.splice(0).forEach((run) => run())
  })
  await expect(presentView(page)).not.toHaveAttribute('data-animating', /.*/)
}
