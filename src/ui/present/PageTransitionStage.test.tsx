/**
 * Scenen under et sidebytte: hva som tegnes, og at ingenting kan bli stående
 * (§ 24.1 B).
 *
 * Sidene her er bare navnet og nøkkelbildet sitt; hvordan en ekte side tegnes, er
 * `renderPlayerPage`s sak. Det som prøves, er regelen: den levende siden står
 * først hele tiden, bare en ny navigasjon til en naboside beholder siden som
 * forlates – i nøkkelbildet den ble forlatt i – over den, og et nytt bytte midt
 * i en overgang avbryter den.
 */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeckPage } from '../../domain/pages'
import { NO_TRANSITION, type PlayedTransition } from '../../domain/transitions'
import { useInteractiveRuntime } from '../../state/interactiveRuntime'
import { PageTransitionStage } from './PageTransitionStage'
import type { CursorMotion } from './presentationCursor'

const PAGES: DeckPage[] = ['a', 'b', 'c', 'd'].map((id) => ({ kind: 'qr', id, shareUrl: `https://x/${id}` }))
const CROSSFADE: PlayedTransition = { kind: 'crossfade', durationMs: 250 }

let host: HTMLDivElement
let root: Root
let reducedMotion = false
let reported: (string | null)[] = []
let settled: CursorMotion[] = []
/** Sider med et bilde som venter på adressen sin. */
let pending: string[] = []
let skipped: number[] = []
let at = { page: 0, step: 0, motion: { kind: 'none' } as CursorMotion }

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
  reducedMotion = false
  reported = []
  settled = []
  pending = []
  skipped = []
  at = { page: 0, step: 0, motion: { kind: 'none' } }
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') && reducedMotion, media: query }))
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

const report = (kind: string | null) => reported.push(kind)
const settle = (motion: CursorMotion, skippedMs: number) => {
  settled.push(motion)
  skipped.push(skippedMs)
}

function draw(transition: PlayedTransition = CROSSFADE) {
  act(() =>
    root.render(
      <PageTransitionStage
        page={PAGES[at.page]}
        step={at.step}
        motion={at.motion}
        renderPage={(page, step, role) => (
          <div className="present__page" data-role={role} data-page={page.id} data-step={step}>
            {pending.includes(page.id) && <span data-asset-pending="" />}
          </div>
        )}
        transitionBetween={() => transition}
        onTransitionChange={report}
        onPageSettled={settle}
      />,
    ),
  )
}

/**
 * En navigasjon, slik markøren melder den. `adjacent` er sann for «neste» og
 * «forrige» mellom nabosider, usann for Home, End og hopp.
 */
function goTo(page: number, step = 0, transition?: PlayedTransition, adjacent = Math.abs(page - at.page) === 1) {
  const from = at.page
  at = {
    page,
    step,
    motion:
      page === from
        ? { kind: 'step', page, from: at.step, to: step }
        : { kind: 'page', from, to: page, direction: page > from ? 1 : -1, adjacent },
  }
  draw(transition)
}

function layers() {
  return [...host.querySelectorAll<HTMLElement>('.present__page')].map(
    (layer) => `${layer.dataset.role}:${layer.dataset.page}:${layer.dataset.step}`,
  )
}

const stage = () => host.querySelector<HTMLElement>('.present__pages')!

describe('PageTransitionStage', () => {
  it('tegner bare den levende siden når overgangen er «ingen»', () => {
    draw(NO_TRANSITION)
    goTo(1, 0, NO_TRANSITION)
    expect(layers()).toEqual(['current:b:0'])
    expect(stage().dataset.transition).toBeUndefined()
    expect(reported).toEqual([])
  })

  it('legger siden som forlates, i nøkkelbildet den ble forlatt i, over den nye', () => {
    draw()
    goTo(0, 2)
    goTo(1)
    expect(layers()).toEqual(['current:b:0', 'leaving:a:2'])
    expect(stage().dataset.transition).toBe('crossfade')
    expect(stage().style.getPropertyValue('--present-transition-ms')).toBe('250ms')
    expect(reported).toEqual(['crossfade'])
  })

  it('beholder siden bakover i nøkkelbildet den hadde, og den forrige siden i sitt siste', () => {
    at = { page: 2, step: 0, motion: { kind: 'none' } }
    draw()
    goTo(1, 3)
    expect(layers()).toEqual(['current:b:3', 'leaving:c:0'])
  })

  it('beholder elementet publikum ser på når siden forlates, og det nye når overgangen er ferdig', () => {
    draw()
    const page = (role: string) => host.querySelector(`[data-role="${role}"]`)
    const first = page('current')
    goTo(1)
    expect(page('leaving')).toBe(first)
    const second = page('current')
    act(() => vi.advanceTimersByTime(250))
    expect(page('current')).toBe(second)
    goTo(2)
    expect(page('leaving')).toBe(second)
    act(() => vi.advanceTimersByTime(250))
    // Uten overgang skjer byttet i det samme laget, så indikatoren kan gli.
    const third = page('current')
    goTo(3, 0, NO_TRANSITION)
    expect(page('current')).toBe(third)
  })

  it('begynner toningen først når den nye siden har bildene sine', async () => {
    draw()
    pending = ['b']
    goTo(1)
    expect(stage().dataset.waiting).toBe('')
    expect(reported).toEqual(['crossfade'])
    act(() => vi.advanceTimersByTime(300))
    expect(layers()).toEqual(['current:b:0', 'leaving:a:0'])
    pending = []
    draw()
    await act(async () => {})
    expect(stage().dataset.waiting).toBeUndefined()
    act(() => vi.advanceTimersByTime(249))
    expect(layers()).toHaveLength(2)
    expect(settled).toEqual([])
    act(() => vi.advanceTimersByTime(1))
    expect(layers()).toEqual(['current:b:0'])
    expect(settled).toEqual([at.motion])
  })

  it('venter høyst 400 ms på et bilde som ikke kommer, og et nytt bytte avbryter ventingen', () => {
    draw()
    pending = ['b', 'd']
    goTo(1)
    act(() => vi.advanceTimersByTime(399))
    expect(stage().dataset.waiting).toBe('')
    act(() => vi.advanceTimersByTime(1))
    expect(stage().dataset.waiting).toBeUndefined()
    act(() => vi.advanceTimersByTime(250))
    expect(layers()).toEqual(['current:b:0'])
    goTo(2)
    act(() => vi.advanceTimersByTime(250))
    goTo(3)
    expect(stage().dataset.waiting).toBe('')
    goTo(2)
    expect(stage().dataset.waiting).toBeUndefined()
    expect(layers()).toEqual(['current:c:0'])
    act(() => vi.advanceTimersByTime(5_000))
    expect(layers()).toEqual(['current:c:0'])
    expect(reported.at(-1)).toBeNull()
  })

  it('avslutter overgangen etter sin egen varighet, uten å vente på en animasjonshendelse', () => {
    draw()
    goTo(1)
    act(() => vi.advanceTimersByTime(249))
    expect(layers()).toHaveLength(2)
    act(() => vi.advanceTimersByTime(1))
    expect(layers()).toEqual(['current:b:0'])
    expect(reported).toEqual(['crossfade', null])
  })

  it('melder at siden står når overgangen er ferdig, og med en gang når ingen spilles', () => {
    draw()
    goTo(1)
    const first = at.motion
    act(() => vi.advanceTimersByTime(249))
    expect(settled).toEqual([])
    act(() => vi.advanceTimersByTime(1))
    expect(settled).toEqual([first])
    goTo(2, 0, NO_TRANSITION)
    expect(settled).toEqual([first, at.motion])
    // Et nytt nøkkelbilde på samme side er ikke et sidebytte.
    goTo(2, 1)
    expect(settled).toHaveLength(2)
  })

  it('melder bare det nye sidebyttet når det avbryter en overgang', () => {
    draw()
    goTo(1)
    goTo(2)
    expect(settled).toEqual([at.motion])
  })

  it('legger et slør over ved ton via svart, og tar det bort etterpå', () => {
    const through: PlayedTransition = { kind: 'fade-through', durationMs: 400 }
    draw(through)
    goTo(1, 0, through)
    expect(host.querySelector('[data-testid="present-veil"]')).not.toBeNull()
    act(() => vi.advanceTimersByTime(400))
    expect(host.querySelector('[data-testid="present-veil"]')).toBeNull()
  })

  it('avbryter en overgang ved et nytt bytte, viser målet med en gang og melder slutten', () => {
    draw()
    goTo(1)
    goTo(2)
    expect(layers()).toEqual(['current:c:0'])
    expect(reported).toEqual(['crossfade', null])
    // En senere, rolig navigasjon får sin overgang igjen.
    goTo(3)
    expect(layers()).toEqual(['current:d:0', 'leaving:c:0'])
  })

  it('lar nye nøkkelbilder, hopp og sidebytter uten navigasjon gå uten overgang', () => {
    draw()
    goTo(0, 1)
    goTo(0, 2)
    expect(layers()).toEqual(['current:a:2'])
    goTo(3)
    expect(layers()).toEqual(['current:d:0'])
    // Dekket endret seg under visningen: ny side, samme navigasjon.
    act(() =>
      root.render(
        <PageTransitionStage
          page={PAGES[2]}
          step={0}
          motion={at.motion}
          renderPage={(page, step, role) => (
            <div className="present__page" data-role={role} data-page={page.id} data-step={step} />
          )}
          transitionBetween={() => CROSSFADE}
        />,
      ),
    )
    expect(layers()).toEqual(['current:c:0'])
    expect(reported).toEqual([])
  })

  it('skifter momentant ved Home, End og hopp, også til nabosiden', () => {
    draw()
    goTo(1, 0, CROSSFADE, false)
    goTo(0, 0, { kind: 'fade-through', durationMs: 400 }, false)
    expect(layers()).toEqual(['current:a:0'])
    expect(stage().dataset.transition).toBeUndefined()
    expect(reported).toEqual([])
    // Det samme bytte med «neste» spilles.
    goTo(1, 0, CROSSFADE)
    expect(layers()).toEqual(['current:b:0', 'leaving:a:0'])
  })

  it('skifter momentant mens en miniapp kjører, og spiller overgangen igjen når den er avsluttet', () => {
    draw()
    const token = useInteractiveRuntime.getState().begin('slide-med-miniapp')
    try {
      goTo(1)
      expect(layers()).toEqual(['current:b:0'])
      expect(reported).toEqual([])
    } finally {
      useInteractiveRuntime.getState().end(token)
    }
    goTo(2)
    expect(layers()).toEqual(['current:c:0', 'leaving:b:0'])
    expect(reported).toEqual(['crossfade'])
  })

  it('skifter momentant med redusert bevegelse, og sier hvor lenge overgangen ville vart', () => {
    reducedMotion = true
    draw()
    const page = host.querySelector('[data-role="current"]')
    goTo(1, 0, { kind: 'crossfade', durationMs: 1000 })
    expect(layers()).toEqual(['current:b:0'])
    expect(host.querySelector('[data-role="current"]'), 'byttet skjer i det samme laget').toBe(page)
    expect(reported).toEqual([])
    // Et hopp ville ikke hatt noen overgang uansett.
    goTo(3)
    expect(skipped).toEqual([1000, 0])
  })
})
