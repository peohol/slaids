/**
 * Nøkkelbilder i spilleren på en klokke testen styrer (§ 24.2 G), i jsdom.
 *
 * Reglene prøves i `keyframePlayback.test.ts`. Her prøves koblingen: at
 * tidtakeren settes og kastes, at slideovergangen melder fra, og at det
 * spilleren sier om seg selv (`data-playback`, `data-held`), stemmer.
 */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTitledCard } from '../../domain/content'
import type { Keyframe } from '../../domain/keyframes/types'
import { createLeaf } from '../../domain/layout'
import { createPresentation, createSlide } from '../../domain/presentation'
import { buildSharedSnapshot } from '../../domain/sharing'
import { sectionAt } from '../../domain/testDecks'
import type { ContentSlide, Presentation, SlideStart } from '../../domain/types'
import { WorkspaceProvider } from '../workspace/WorkspaceContext'
import { useSlideRender } from '../slide/SlideRenderContext'
import type * as SlideViewModule from '../slide/SlideView'
import { PresentationPlayer } from './PresentationPlayer'

/** Id-en til hver slide som tegnes, i rekkefølge. */
let drawn: string[] = []

// Den ekte sliden, med en teller som leser det samme som innholdet i den.
vi.mock('../slide/SlideView', async (original) => {
  const actual = await original<typeof SlideViewModule>()
  return {
    ...actual,
    SlideView: (props: SlideViewModule.SlideViewProps) => {
      useSlideRender()
      drawn.push(props.slide.id)
      return <actual.SlideView {...props} />
    },
  }
})

const card = createTitledCard('Svar')
const hidden: Keyframe['elements'] = { [card.id]: { opacity: 0 } }

/** Skjult; vises automatisk etter 200 ms, på 300 ms; skjules ved klikk på 1000 ms; vises automatisk. */
const keyframes: Keyframe[] = [
  { id: 'kf-1', elements: hidden },
  { id: 'kf-2', entry: { start: 'auto', waitMs: 200 } },
  { id: 'kf-3', entry: { durationMs: 1000 }, elements: hidden },
  { id: 'kf-4', entry: { start: 'auto' } },
]
const slide: ContentSlide = {
  ...createSlide({ root: createLeaf(card) }),
  keyframes,
  transition: { kind: 'crossfade', durationMs: 500 },
}

let host: HTMLDivElement
let root: Root
let reducedMotion = false
let touch = false

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  vi.useFakeTimers()
  reducedMotion = false
  touch = false
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: (query.includes('prefers-reduced-motion') && reducedMotion) || (query.includes('pointer: coarse') && touch),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function mount(startIndex: number, after: ContentSlide[] = [createSlide()], slideStart?: SlideStart): void {
  const presentation = createPresentation({ title: 'Nøkkelbilder' })
  const deck: Presentation = { ...presentation, shareQrPage: false, slides: [sectionAt(presentation, 0), slide, ...after], ...(slideStart ? { slideStart } : {}) }
  act(() =>
    root.render(
      <WorkspaceProvider>
        <PresentationPlayer deck={buildSharedSnapshot(deck)} startIndex={startIndex} onExit={null} />
      </WorkspaceProvider>,
    ),
  )
}

function press(key: string): string {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
  return at()
}

function wait(ms: number): string {
  act(() => vi.advanceTimersByTime(ms))
  return at()
}

/** Side:nøkkelbilde, fase, og om videreføringen er stanset. */
function at(): string {
  const { dataset } = host.querySelector<HTMLElement>('[data-testid="present-view"]')!
  // Flagget testene venter på, følger alltid fasen.
  expect(dataset.animating !== undefined).toBe(dataset.playback === 'moving')
  return `${dataset.page}:${dataset.step} ${dataset.playback}${dataset.held === undefined ? '' : ' held'}`
}

describe('nøkkelbilder i spilleren', () => {
  it('spiller automatiske nøkkelbilder av seg selv og stopper ved et klikk', () => {
    mount(1)
    expect(at()).toBe('2:0 waiting')
    expect(wait(199)).toBe('2:0 waiting')
    expect(wait(1)).toBe('2:1 moving')
    expect(wait(300)).toBe('2:1 rest')
    expect(wait(60_000)).toBe('2:1 rest')
    expect(press('ArrowRight')).toBe('2:2 moving')
    // Fullfører, og neste nøkkelbilde er automatisk uten ventetid.
    expect(press('ArrowRight')).toBe('2:2 waiting')
    expect(wait(0)).toBe('2:3 moving')
    expect(wait(300)).toBe('2:3 rest')
    expect(wait(60_000)).toBe('2:3 rest')
  })

  it('går til neste slide av seg selv når presentasjonen er satt til det (§ 24.3)', () => {
    mount(0, [createSlide(), { ...createSlide(), start: { kind: 'click' } }], { kind: 'auto', waitMs: 1500 })
    expect(at()).toBe('1:0 waiting')
    expect(wait(1500)).toBe('2:0 moving')
    // Slideovergangen på 500 ms, så nøkkelbildene i sin egen takt til det som venter på et klikk.
    expect(wait(500)).toBe('2:0 waiting')
    expect(wait(200)).toBe('2:1 moving')
    expect(wait(300)).toBe('2:1 rest')
    expect(press('ArrowRight')).toBe('2:2 moving')
    expect(wait(1000)).toBe('2:2 waiting')
    expect(wait(0)).toBe('2:3 moving')
    expect(wait(300)).toBe('2:3 waiting')
    expect(wait(1499)).toBe('2:3 waiting')
    // Uten overgang inn står sliden straks. Den neste har valgt å vente på et klikk.
    expect(wait(1)).toBe('3:0 rest')
    expect(wait(60_000)).toBe('3:0 rest')
  })

  it('venter til slideovergangen er ferdig før ventetiden begynner', () => {
    mount(0)
    expect(press('ArrowRight')).toBe('2:0 moving')
    expect(host.querySelector('[data-role="leaving"]')).not.toBeNull()
    expect(wait(499)).toBe('2:0 moving')
    expect(wait(1)).toBe('2:0 waiting')
    expect(host.querySelector('[data-role="leaving"]')).toBeNull()
    expect(wait(200)).toBe('2:1 moving')
  })

  it('går rett til hvile på en side uten overgang og nøkkelbilder', () => {
    mount(1)
    press('End')
    expect(at()).toBe('3:0 rest held')
    press('ArrowLeft')
    // Den tredje sliden har ingen overgang inn, så veien tilbake har heller ingen.
    expect(at()).toBe('2:3 rest held')
  })

  it('blir stående etter forrige, og går videre igjen ved neste', () => {
    mount(1)
    wait(500)
    expect(press('ArrowLeft')).toBe('2:0 moving held')
    expect(wait(60_000)).toBe('2:0 rest held')
    expect(press('ArrowRight')).toBe('2:1 moving')
  })

  it('kan fullføre overgangen til det aller siste nøkkelbildet med knappen', () => {
    touch = true
    mount(1, [])
    const next = host.querySelector<HTMLButtonElement>('[data-testid="present-next"]')!
    press('End')
    press('ArrowLeft')
    wait(300)
    expect(press('ArrowRight')).toBe('2:3 moving')
    expect(next.disabled).toBe(false)
    act(() => next.click())
    expect(at()).toBe('2:3 rest')
    expect(next.disabled).toBe(true)
  })

  it('tegner ikke sliden på nytt når bare avspillingen skifter fase', () => {
    const plain = createSlide()
    mount(1, [plain])
    press('End')
    press('ArrowLeft')
    wait(300)
    drawn = []
    // Uten overgang inn: én tegning, også når spilleren går fra bevegelse til hvile.
    press('ArrowRight')
    expect(at()).toBe('3:0 rest')
    expect(drawn).toEqual([plain.id])
  })

  it('tegner kortet i tilstanden til nøkkelbildet begge veier, også når bare nøkkelbildet skifter', () => {
    // Uten bevegelse er nøkkelbildet det eneste sliden får som er nytt.
    reducedMotion = true
    const state = () => host.querySelector<HTMLElement>(`[data-role="current"] [data-element-id="${card.id}"]`)!.dataset.elementState
    mount(1)
    expect([at(), state()]).toEqual(['2:0 waiting', 'hidden'])
    expect([wait(200), state()]).toEqual(['2:1 rest', 'visible'])
    expect([press('ArrowRight'), state()]).toEqual(['2:2 waiting', 'hidden'])
    expect([press('ArrowLeft'), state()]).toEqual(['2:1 rest held', 'visible'])
    expect([press('ArrowLeft'), state()]).toEqual(['2:0 rest held', 'hidden'])
  })

  it('tar bort bevegelsen når et trykk fullfører overgangen, selv om nøkkelbildet er det samme', () => {
    const running = new Set<object>()
    // jsdom har ingen animasjoner; her telles de som er i gang.
    HTMLElement.prototype.animate = () => {
      const animation = { currentTime: 0, pause() {}, cancel: () => running.delete(animation) }
      running.add(animation)
      return animation as unknown as Animation
    }
    try {
      mount(1)
      wait(200)
      wait(300)
      expect([press('ArrowRight'), running.size > 0]).toEqual(['2:2 moving', true])
      // Det neste er automatisk, og klokken har ikke gått, så sliden står i dette.
      expect([press('ArrowRight'), running.size]).toEqual(['2:2 waiting', 0])
    } finally {
      act(() => root.render(null))
      delete (HTMLElement.prototype as { animate?: unknown }).animate
    }
  })

  it('etterlater ingen tidtakere når presentasjonen avsluttes midt i en serie', () => {
    mount(1)
    wait(300)
    expect(at()).toBe('2:1 moving')
    act(() => root.render(null))
    expect(vi.getTimerCount()).toBe(0)
  })

  it('skifter straks ved redusert bevegelse, i samme rytme', () => {
    reducedMotion = true
    mount(1)
    expect(wait(200)).toBe('2:1 rest')
    expect(press('ArrowRight')).toBe('2:2 waiting')
    expect(wait(999)).toBe('2:2 waiting')
    expect(wait(1)).toBe('2:3 rest')
  })

  it('regner med en utelatt slideovergang i ventetiden ved redusert bevegelse', () => {
    reducedMotion = true
    mount(0, [createSlide()], { kind: 'auto', waitMs: 1500 })
    // Overgangen på 500 ms vises ikke, men nøkkelbildet kommer når det ellers ville ha kommet.
    expect(wait(1500)).toBe('2:0 waiting')
    expect(host.querySelector('[data-role="leaving"]')).toBeNull()
    expect(wait(500 + 199)).toBe('2:0 waiting')
    expect(wait(1)).toBe('2:1 rest')
  })
})
