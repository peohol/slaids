/**
 * The player with an interactive slide in it — which is the shared view too.
 *
 * The shared view mounts `PresentationPlayer` with no `onExit`, and that is
 * the only difference from the owner's own presentation mode. So what is
 * proven here on the player holds on `/s/<token>` as well: the cover's button
 * is real, a running app owns every key and click the player would otherwise
 * turn a page on, and closing hands the page back exactly where it was.
 *
 * In jsdom, so the keys are dispatched rather than pressed and the frame is
 * drawn rather than run. The Playwright flow spec presses real keys in a
 * real browser; this one is about the player's own handlers.
 */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInteractiveSlide, createPresentation } from '../../domain/presentation'
import { buildSharedSnapshot } from '../../domain/sharing'
import { sectionAt } from '../../domain/testDecks'
import type { Presentation, SlideStart } from '../../domain/types'
import { resetInlinedFontCache } from '../../fonts/inlineFaces'
import { isInteractiveRuntimeActive } from '../../state/interactiveRuntime'
import { EXIT_LABEL } from '../interactive/InteractiveRuntime'
import { INTERACTIVE_SANDBOX_FLAGS } from '../interactive/sandboxDocument'
import { PresentationPlayer } from './PresentationPlayer'

const APP = '<!doctype html><html><body><p>Teller</p></body></html>'

/**
 * No real network from a unit test.
 *
 * Mounting the surface asks for the theme's faces so they are ready before
 * anybody presses play (see `interactiveFontCss`). That is a fetch, and a test
 * that made it would be a test that depends on Google being reachable. Refusing
 * it here is the same thing an offline browser does, and the same thing the
 * code is written to survive: the app is drawn in the fallback stack.
 */
beforeEach(() => {
  resetInlinedFontCache()
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ingen nettverk i test'))
})

afterEach(() => {
  vi.restoreAllMocks()
  resetInlinedFontCache()
})

function deck(): Presentation {
  const presentation = createPresentation({ title: 'Delt dekk' })
  return {
    ...presentation,
    slides: [
      sectionAt(presentation, 0),
      createInteractiveSlide({ name: 'Teller', fileName: 'teller.html', html: APP }),
      presentation.slides[1],
    ],
  }
}

let container: HTMLDivElement | null = null
let root: Root | null = null

beforeAll(() => {
  // The player fits itself to its host with a ResizeObserver, which jsdom
  // does not have; a silent one keeps the scale at its initial value.
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
  }
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
  expect(isInteractiveRuntimeActive()).toBe(false)
})

/**
 * A turn of the event loop inside `act`, which is longer than any promise
 * chain: the font request is refused above, but refusal is still asynchronous.
 */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

/**
 * A page that has finished arriving.
 *
 * A cover asks for the theme's faces as soon as it is drawn, so that a press
 * on play does not have to wait for them. A turn of the event loop inside
 * `act` is that whole wait here — the request above is refused, but refusal is
 * still asynchronous, and the press below is a press by somebody who has had
 * time to aim.
 */
async function mount(onExit: ((slideId: string) => void) | null, slideStart?: SlideStart): Promise<HTMLElement> {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  // The shared view's deck is a snapshot, not the private document.
  const shared = buildSharedSnapshot({ ...deck(), ...(slideStart ? { slideStart } : {}) })
  act(() => root!.render(<PresentationPlayer deck={shared} shareUrl={null} onExit={onExit} />))
  await settle()
  return container!
}

/**
 * Turn to the interactive page and let its cover finish arriving.
 *
 * The cover asks for the theme's faces when it is drawn — here, when the deck
 * is turned to it — so that a press on play does not have to wait for them.
 */
async function toInteractivePage(): Promise<void> {
  press('ArrowRight')
  await settle()
}

function pageOf(host: HTMLElement): number {
  return Number(host.querySelector('[data-testid="present-view"]')?.getAttribute('data-page'))
}

function press(key: string): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}

function click(host: HTMLElement, testId: string): void {
  const element = host.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
  expect(element, testId).not.toBeNull()
  act(() => element!.click())
}

describe('en interaktiv slide i spilleren, uten vei ut (den delte visningen)', () => {
  it('kan startes fra forsidens knapp, og eier tastaturet og klikkene mens den kjører', async () => {
    const host = await mount(null)
    expect(pageOf(host)).toBe(1)
    await toInteractivePage()
    expect(pageOf(host)).toBe(2)

    // On the player the cover's button is real, and nothing runs before it.
    expect(host.querySelector('[data-testid="activate-interactive"]')?.tagName).toBe('BUTTON')
    expect(host.querySelector('[data-testid="interactive-frame"]')).toBeNull()

    click(host, 'activate-interactive')
    const frame = host.querySelector('[data-testid="interactive-frame"]')
    expect(frame?.getAttribute('sandbox')).toBe(INTERACTIVE_SANDBOX_FLAGS)
    expect(isInteractiveRuntimeActive()).toBe(true)

    // Every key the player turns pages on, and the one it leaves on.
    for (const key of ['ArrowRight', 'PageDown', ' ', 'ArrowLeft', 'PageUp', 'Home', 'End', 'Escape']) {
      press(key)
      expect(pageOf(host), key).toBe(2)
    }
    // A click on the page itself, which would otherwise advance the deck.
    act(() => host.querySelector<HTMLElement>('[data-testid="present-view"]')!.click())
    expect(pageOf(host)).toBe(2)
    expect(host.querySelector('[data-testid="interactive-frame"]')).toBe(frame)

    click(host, 'exit-interactive')
    expect(host.querySelector('[data-testid="interactive-frame"]')).toBeNull()
    expect(isInteractiveRuntimeActive()).toBe(false)
    // The same page, with the button focused, and the keys are the player's again.
    expect(pageOf(host)).toBe(2)
    expect(document.activeElement?.getAttribute('data-testid')).toBe('activate-interactive')
    press('ArrowRight')
    expect(pageOf(host)).toBe(3)
  })

  it('får kjøre ferdig før neste slide begynner av seg selv (§ 24.3)', async () => {
    const host = await mount(null, { kind: 'auto', waitMs: 80 })
    const elapse = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)))
    await toInteractivePage()
    click(host, 'activate-interactive')
    await elapse(200)
    expect(pageOf(host)).toBe(2)
    click(host, 'exit-interactive')
    expect(pageOf(host)).toBe(2)
    await elapse(200)
    expect(pageOf(host)).toBe(3)
  })

  /*
   * The exit control is the editor's, because there is only one of it: the
   * player mounts the same `InteractiveSlideSurface`, which mounts the same
   * runtime. So this says what the player draws, and `ui/slide/interactive`
   * says the same of the stage; that the two are one element, down to the
   * markup, is measured across both surfaces in `e2e/interactive.spec.ts`.
   */
  it('avsluttes med den samme lille ×-en som på scenen', async () => {
    const host = await mount(null)
    await toInteractivePage()
    click(host, 'activate-interactive')

    const exit = host.querySelector<HTMLButtonElement>('[data-testid="exit-interactive"]')!
    expect(exit.tagName).toBe('BUTTON')
    expect(exit.textContent?.trim()).toBe('')
    expect(exit.getAttribute('aria-label')).toBe(EXIT_LABEL)
    expect(
      exit.querySelector('[data-testid="exit-interactive-glyph"] svg'),
    ).not.toBeNull()

    click(host, 'exit-interactive')
    expect(host.querySelector('[data-testid="interactive-frame"]')).toBeNull()
  })

  it('kan startes på nytt etter avslutning, som en ny kjøring', async () => {
    const host = await mount(null)
    await toInteractivePage()
    click(host, 'activate-interactive')
    const first = host.querySelector('[data-testid="interactive-frame"]')
    click(host, 'exit-interactive')
    click(host, 'activate-interactive')
    const second = host.querySelector('[data-testid="interactive-frame"]')
    expect(second).not.toBeNull()
    expect(second).not.toBe(first)
    click(host, 'exit-interactive')
  })
})

describe('en interaktiv slide i spilleren, med vei ut (presentasjonsmodus)', () => {
  it('lar ikke Escape avslutte presentasjonen mens appen kjører', async () => {
    const exits: string[] = []
    const host = await mount((slideId) => exits.push(slideId))
    await toInteractivePage()
    click(host, 'activate-interactive')

    press('Escape')
    expect(exits).toEqual([])
    expect(host.querySelector('[data-testid="present-view"]')).not.toBeNull()

    click(host, 'exit-interactive')
    press('Escape')
    // Now it is the player's Escape again, handing back the slide on screen.
    expect(exits).toHaveLength(1)
  })
})
