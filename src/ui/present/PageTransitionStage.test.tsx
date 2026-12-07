/**
 * Scenen under et sidebytte: hva som tegnes, og at ingenting kan bli stående.
 *
 * Sidene her er bare navnet sitt og trinnet sitt; hvordan en ekte side tegnes,
 * er `DeckPageView`s sak. Det som prøves, er regelen: den levende siden står i
 * det samme laget hele tiden, en overgang legger en inert kopi av siden som
 * forlates over den, og et nytt bytte midt i en overgang avbryter den.
 */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeckPage } from '../../domain/pages'
import { NO_TRANSITION, type PlayedTransition } from '../../domain/transitions'
import { PageTransitionStage } from './PageTransitionStage'

const PAGES: DeckPage[] = ['a', 'b', 'c', 'd'].map((id) => ({ kind: 'qr', id, shareUrl: `https://x/${id}` }))

let host: HTMLDivElement
let root: Root
let reducedMotion = false

beforeEach(() => {
  vi.useFakeTimers()
  reducedMotion = false
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduce') && reducedMotion,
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

function render(index: number, step = 0, transition: PlayedTransition = { kind: 'crossfade', durationMs: 250 }) {
  act(() =>
    root.render(
      <PageTransitionStage
        page={PAGES[index]}
        index={index}
        step={step}
        renderPage={(page, shownStep) => (
          <span data-testid="page" data-page={page.id} data-step={shownStep}>
            {page.id}
          </span>
        )}
        transitionBetween={(from, to) => (Math.abs(to - from) === 1 ? transition : NO_TRANSITION)}
      />,
    ),
  )
}

function layers() {
  return [...host.querySelectorAll<HTMLElement>('.present__page')].map((layer) => ({
    role: layer.dataset.role,
    page: layer.querySelector<HTMLElement>('[data-testid="page"]')?.dataset.page,
    step: layer.querySelector<HTMLElement>('[data-testid="page"]')?.dataset.step,
    inert: layer.hasAttribute('inert'),
    hidden: layer.getAttribute('aria-hidden') === 'true',
  }))
}

function stage(): HTMLElement {
  return host.querySelector<HTMLElement>('[data-testid="present-pages"]')!
}

describe('PageTransitionStage', () => {
  it('tegner bare den levende siden når ingen overgang spilles', () => {
    render(0, 0, NO_TRANSITION)
    render(1, 0, NO_TRANSITION)
    expect(layers()).toEqual([{ role: 'current', page: 'b', step: '0', inert: false, hidden: false }])
    expect(stage().hasAttribute('data-animating')).toBe(false)
  })

  it('legger en inert kopi av siden som forlates, med trinnet den hadde, over den nye', () => {
    render(0, 3)
    render(1, 0)
    expect(layers()).toEqual([
      { role: 'entering', page: 'b', step: '0', inert: false, hidden: false },
      { role: 'leaving', page: 'a', step: '3', inert: true, hidden: true },
    ])
    expect(stage().dataset.transition).toBe('crossfade')
    expect(stage().hasAttribute('data-animating')).toBe(true)
    expect(stage().style.getPropertyValue('--present-transition-ms')).toBe('250ms')
  })

  it('avslutter overgangen etter sin egen varighet, uten å vente på en animasjonshendelse', () => {
    render(0)
    render(1)
    act(() => vi.advanceTimersByTime(249))
    expect(layers()).toHaveLength(2)
    act(() => vi.advanceTimersByTime(1))
    expect(layers()).toEqual([{ role: 'current', page: 'b', step: '0', inert: false, hidden: false }])
    expect(stage().hasAttribute('data-animating')).toBe(false)
  })

  it('legger et slør over ved ton via svart', () => {
    render(0, 0, { kind: 'fade-through', durationMs: 400 })
    render(1, 0, { kind: 'fade-through', durationMs: 400 })
    expect(host.querySelector('[data-testid="present-veil"]')).not.toBeNull()
    act(() => vi.advanceTimersByTime(400))
    expect(host.querySelector('[data-testid="present-veil"]')).toBeNull()
  })

  it('avbryter en overgang ved et nytt bytte og viser målet med en gang', () => {
    render(0)
    render(1)
    render(2)
    expect(layers()).toEqual([{ role: 'current', page: 'c', step: '0', inert: false, hidden: false }])
    // Og en senere, rolig navigasjon får sin overgang igjen.
    render(3)
    expect(layers().map((layer) => layer.role)).toEqual(['entering', 'leaving'])
    act(() => vi.advanceTimersByTime(250))
    expect(layers().map((layer) => layer.page)).toEqual(['d'])
  })

  it('lar trinnbytter på samme side gå uten overgang', () => {
    render(1, 0)
    render(1, 1)
    render(1, 2)
    expect(layers()).toEqual([{ role: 'current', page: 'b', step: '2', inert: false, hidden: false }])
  })

  it('skifter momentant med redusert bevegelse', () => {
    reducedMotion = true
    render(0)
    render(1)
    expect(layers()).toEqual([{ role: 'current', page: 'b', step: '0', inert: false, hidden: false }])
  })
})
