/**
 * Et nøkkelbilde på den tegnede sliden (§ 24.2 H): hva som settes på hver boks,
 * hvilke animasjoner bevegelsen er, og den direkte flyttingen under et drag.
 *
 * jsdom har ingen animasjoner, så `animate` er her en liste over det som blir
 * bedt om. Hvordan det ser ut, prøves i `e2e/keyframes-rendering.spec.ts`.
 */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Presentation } from '../../domain/types'
import { TITLE_NODE_ID } from '../../domain/geometry'
import { slidePoseAt } from '../../domain/keyframes/pose'
import { keyframeTestDeck, testSlideOf } from '../../domain/keyframes/testSlide'
import type { ElementState, Keyframe, MotionPlan, SlidePose } from '../../domain/keyframes/types'
import { setLiveOffset } from './poseMotion'
import { PagePoseProvider, SlideRenderProvider, type PagePose } from './SlideRenderContext'
import { SlideView } from './SlideView'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Asked {
  target: HTMLElement
  keyframes: Frame[]
  options: KeyframeEffectOptions
  currentTime: number
  cancelled: boolean
}
type Frame = Record<string, unknown>

let asked: Asked[] = []
const running = () => asked.filter((animation) => !animation.cancelled)
let mounted: { root: Root; container: HTMLElement } | null = null

beforeEach(() => {
  asked = []
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value(this: HTMLElement, keyframes: Frame[] | Frame, options: KeyframeEffectOptions) {
      const animation: Asked & Record<string, unknown> = {
        target: this,
        keyframes: Array.isArray(keyframes) ? keyframes : [keyframes],
        options,
        currentTime: 0,
        cancelled: false,
        cancel: () => void (animation.cancelled = true),
        pause: () => undefined,
        effect: { setKeyframes: (next: Frame[]) => void (animation.keyframes = next) },
      }
      asked.push(animation)
      return animation
    },
  })
})

afterEach(() => {
  if (mounted) {
    act(() => mounted!.root.unmount())
    mounted.container.remove()
    mounted = null
  }
  delete (HTMLElement.prototype as { animate?: unknown }).animate
  vi.unstubAllGlobals()
})

const at = (id: string, elements: Record<string, ElementState>): Keyframe => ({ id, elements })

/** Dekket med nøkkelbilder som peker på elementene i det. */
function build(keyframes: (ids: { a: string; b: string; c: string; group: string }) => Keyframe[]) {
  const { deck, a, b, c, group } = keyframeTestDeck()
  const ids = { a: a.id, b: b.id, c: c.id, group: group.id }
  const slide = { ...testSlideOf(deck), keyframes: keyframes(ids) }
  return { deck: { ...deck, slides: [deck.slides[0], slide] } satisfies Presentation, ids }
}

function page(deck: Presentation, pose: PagePose | null | undefined) {
  const slide = testSlideOf(deck)
  const view = <SlideView slide={slide} />
  return (
    <SlideRenderProvider
      value={{ theme: deck.theme, numbering: new Map(), sectionColors: new Map(), progress: new Map(), logo: null, isStatic: true }}
    >
      {pose === undefined ? view : <PagePoseProvider value={pose}>{view}</PagePoseProvider>}
    </SlideRenderProvider>
  )
}

function show(deck: Presentation, pose: PagePose): HTMLElement {
  if (!mounted) {
    const container = document.createElement('div')
    document.body.append(container)
    mounted = { container, root: createRoot(container) }
  }
  act(() => mounted!.root.render(page(deck, pose)))
  return mounted.container
}

const poseOf = (deck: Presentation, index: number): SlidePose => slidePoseAt(testSlideOf(deck), index)!
const box = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-element-id="${id}"]`)!

describe('boksene i et nøkkelbilde', () => {
  it('uten nøkkelbilde er sliden den samme, tegn for tegn', () => {
    const { deck } = build(({ a }) => [at('1', { [a]: { opacity: 0.5, x: 20 } })])
    const plain = renderToStaticMarkup(page(deck, undefined))
    expect(renderToStaticMarkup(page(deck, null))).toBe(plain)
    expect(plain).not.toContain('data-element-')
    expect(plain).not.toContain('pose-box')
    expect(plain).not.toContain('--slaids-level')
  })

  it('hvert nivå har sin egen opasitet på boksen, delene likeså, og forskyvningen er summen', () => {
    const { deck, ids } = build(({ b, group }) => [
      at('1', { [group]: { opacity: 0.5, x: 30 }, [b]: { opacity: 0.4, x: 12, y: -7 }, [`${b}#body`]: { opacity: 0.8 }, [`${b}#title-text`]: { opacity: 0 } }),
    ])
    const root = show(deck, { pose: poseOf(deck, 0), motion: null })
    const b = box(root, ids.b)
    // Nivåene fra den ytterste delingen: hele sliden, gruppen til høyre, kortet.
    expect(b.style.getPropertyValue('--slaids-level-0') || '1').toBe('1')
    const levels = ['0', '1', '2'].map((level) => b.style.getPropertyValue(`--slaids-level-${level}`)).filter(Boolean)
    expect(levels).toEqual(['0.5', '0.4'])
    expect(b.style.getPropertyValue('--slaids-part-body')).toBe('0.8')
    expect(b.style.getPropertyValue('--slaids-part-text')).toBe('0')
    expect(b.style.getPropertyValue('--slaids-part-title')).toBe('')
    expect(b.style.getPropertyValue('translate')).toBe('42px -7px')
    expect(box(root, ids.c).style.getPropertyValue('translate')).toBe('30px 0px')
    expect(box(root, ids.a).style.getPropertyValue('translate')).toBe('')

    expect(b.dataset.elementState).toBe('partial')
    const text = box(root, `${ids.b}#title-text`)
    expect(text.dataset.elementState).toBe('hidden')
    expect(text.getAttribute('aria-hidden')).toBe('true')
    expect(text.hasAttribute('inert')).toBe(true)
    // Ingenting er skrevet på delene inni: forminskingen ville målt på nytt.
    expect(box(root, `${ids.b}#body`).getAttribute('style')).not.toContain('--slaids-part')
  })
})

describe('bevegelsen', () => {
  const scene = () =>
    build(({ a, c, group }) => [
      at('1', { [c]: { x: 'right' }, [a]: { opacity: 0 } }),
      at('2', { [group]: { x: 200 }, [c]: { x: 'right' }, [a]: { opacity: 0.6 } }),
    ])
  const plan = (ids: { a: string; group: string }): MotionPlan => ({
    totalMs: 500,
    tracks: [
      { elementId: ids.group, property: 'x', from: 0, to: 200, delayMs: 100, durationMs: 400, easing: 'linear' },
      { elementId: ids.a, property: 'opacity', from: 0, to: 0.6, delayMs: 0, durationMs: 300, easing: 'linear' },
    ],
  })

  it('er én animasjon per spor og boks, og et forankret kort følger ikke gruppen', () => {
    const { deck, ids } = scene()
    const root = show(deck, { pose: poseOf(deck, 1), motion: plan(ids) })
    const moved = running().filter(({ keyframes }) => 'translate' in keyframes[0])
    expect(moved.map(({ target }) => target)).toEqual([box(root, ids.b)])
    expect(moved[0].keyframes).toEqual([{ translate: '-200px 0px' }, { translate: '0px 0px' }])
    expect(moved[0].options).toMatchObject({ delay: 100, duration: 400, easing: 'linear', composite: 'add', fill: 'backwards' })
    const faded = running().filter(({ target, keyframes }) => target === box(root, ids.a) && !('visibility' in keyframes[0]))
    expect(faded).toHaveLength(1)
    expect(Object.values(faded[0].keyframes[0])).toEqual([0])
    expect(Object.values(faded[0].keyframes[1])).toEqual([0.6])
  })

  it('den samme planen tegnet på nytt fortsetter der den var, og uten plan er alt fjernet', () => {
    const { deck, ids } = scene()
    const motion = plan(ids)
    show(deck, { pose: poseOf(deck, 1), motion })
    for (const animation of running()) animation.currentTime = 240
    // En ny tilstand med samme innhold, som når en tittel er målt på nytt.
    show(deck, { pose: new Map(poseOf(deck, 1)), motion })
    expect(running().length).toBeGreaterThan(0)
    for (const animation of running()) expect(animation.currentTime).toBe(240)
    show(deck, { pose: poseOf(deck, 1), motion: null })
    expect(running()).toEqual([])
  })

  it('spilles ikke når seeren har bedt om redusert bevegelse', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }))
    const { deck, ids } = scene()
    const root = show(deck, { pose: poseOf(deck, 1), motion: plan(ids) })
    expect(asked).toEqual([])
    expect(box(root, ids.a).dataset.elementState).toBe('partial')
  })
})

describe('titlene', () => {
  it('justering og tittelpanel settes på elementene de gjelder, og bevegelsen er ett spor til panelet', () => {
    const { deck, ids } = build(({ b }) => [
      at('1', { [`${b}#title`]: { panel: 'down' } }),
      at('2', { [TITLE_NODE_ID]: { align: 'right' }, [`${b}#title`]: { align: 'left' } }),
    ])
    const down = show(deck, { pose: poseOf(deck, 0), motion: null })
    expect(box(down, ids.b).style.getPropertyValue('--slaids-panel-up')).toBe('0')
    expect(box(down, `${ids.b}#title`).dataset.elementState).toBe('hidden')

    const motion: MotionPlan = {
      totalMs: 400,
      tracks: [{ elementId: `${ids.b}#title`, property: 'panel', from: 'down', to: 'up', delayMs: 0, durationMs: 400, easing: 'linear' }],
    }
    const up = show(deck, { pose: poseOf(deck, 1), motion })
    expect(box(up, ids.b).style.getPropertyValue('--slaids-panel-up')).toBe('')
    expect(box(up, `${ids.b}#title`).dataset).toMatchObject({ elementState: 'visible', poseAlign: 'left' })
    expect(up.querySelector<HTMLElement>('.slide-title')!.closest('[data-pose-align]')).toMatchObject({ dataset: { poseAlign: 'right' } })
    const panel = running().filter(({ keyframes }) => '--slaids-panel-up' in keyframes[0])
    expect(panel.map(({ target, keyframes }) => [target, keyframes])).toEqual([
      [box(up, ids.b), [{ '--slaids-panel-up': 0 }, { '--slaids-panel-up': 1 }]],
    ])
  })
})

describe('uskrevet tekst', () => {
  it('kan verken leses opp eller få fokus, men er der når skrivingen begynner', () => {
    const { deck, ids } = build(({ b }) => [at('1', { [`${b}#title-text`]: { written: false } }), at('2', {})])
    const text = (index: number) => box(show(deck, { pose: poseOf(deck, index), motion: null }), `${ids.b}#title-text`)
    expect(text(0).dataset).toMatchObject({ elementState: 'visible', elementWritten: 'false' })
    expect(text(0).hasAttribute('inert')).toBe(true)
    expect(text(0).textContent).not.toBe('')
    expect(text(1).dataset.elementWritten).toBeUndefined()
    expect(text(1).hasAttribute('inert')).toBe(false)
  })
})

describe('sprett for et tittelpanel og en justering', () => {
  const easings = (linearStops: boolean) => {
    vi.stubGlobal('CSS', { supports: (_: string, value: string) => linearStops || !value.startsWith('linear('), registerProperty: () => {} })
    const { deck, ids } = build(({ b }) => [
      at('1', { [`${b}#title`]: { panel: 'down', align: 'left' } }),
      at('2', { [`${b}#title`]: { align: 'right' } }),
    ])
    const track = { elementId: `${ids.b}#title`, delayMs: 0, durationMs: 400, easing: 'spring' } as const
    const motion: MotionPlan = {
      totalMs: 400,
      tracks: [{ ...track, property: 'panel', from: 'down', to: 'up' }],
    }
    show(deck, { pose: poseOf(deck, 1), motion })
    return running().flatMap(({ options }) => (options.easing ? [options.easing] : []))
  }

  it('er rette stykker der nettleseren kan dem', () => {
    const found = easings(true)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatch(/^linear\(0, /)
  })

  it('sender aldri linear() til en nettleser som ville avvist den', () => {
    expect(easings(false)).toEqual(['cubic-bezier(0, 0, 0.58, 1)'])
  })
})

describe('en avbrutt bevegelse', () => {
  // `spring` halvveis: 1,0874 speilet om 1, eller `ease-out` i en nettleser uten linear().
  it.each([
    [true, 0.9126],
    [false, 0.6845],
  ])('begynner der tittelpanelet er tegnet (linear() støttes: %s)', (linearStops, shown) => {
    vi.stubGlobal('CSS', { supports: () => linearStops, registerProperty: () => {} })
    const { deck, ids } = build(({ b }) => [at('1', { [`${b}#title`]: { panel: 'down' } }), at('2', {})])
    const track = { elementId: `${ids.b}#title`, property: 'panel', delayMs: 0, durationMs: 400, easing: 'spring' } as const
    show(deck, { pose: poseOf(deck, 1), motion: { totalMs: 400, tracks: [{ ...track, from: 'down', to: 'up' }] } })
    for (const animation of running()) animation.currentTime = 200
    show(deck, { pose: poseOf(deck, 0), motion: { totalMs: 400, tracks: [{ ...track, from: 'up', to: 'down' }] } })
    const [panel] = running().filter(({ keyframes }) => '--slaids-panel-up' in keyframes[0])
    expect(panel.keyframes[0]['--slaids-panel-up']).toBeCloseTo(shown, 3)
    expect(panel.keyframes[1]['--slaids-panel-up']).toBe(0)
  })
})

describe('direkte flytting', () => {
  it('flytter alt i gruppen utenom det som er forankret, uten å tegne noe på nytt', () => {
    const { deck, ids } = build(({ c }) => [at('1', { [c]: { x: 'right' } })])
    const pose = poseOf(deck, 0)
    const root = show(deck, { pose, motion: null })
    const html = root.innerHTML
    const move = (id: string, offset: { x: number; y: number } | null) => setLiveOffset(root, testSlideOf(deck), pose, id, offset)

    move(ids.group, { x: 40, y: 10 })
    move(ids.group, { x: 55, y: 12 })
    const moves = () => running().filter(({ keyframes }) => 'translate' in keyframes[0])
    expect(moves().map(({ target }) => target)).toEqual([box(root, ids.b), box(root, ids.c)])
    expect(moves().map(({ keyframes }) => keyframes[0].translate)).toEqual(['55px 12px', '0px 12px'])
    for (const { options } of moves()) expect(options.composite).toBe('add')
    expect(root.innerHTML).toBe(html)
    move(ids.group, null)
    expect(running()).toEqual([])

    // Det forankrede kortet selv kan dras inn igjen.
    move(ids.c, { x: -80, y: 0 })
    expect(moves().map(({ target, keyframes }) => [target, keyframes[0].translate])).toEqual([[box(root, ids.c), '-80px 0px']])
    // Det som bare er skjult fordi det står utenfor sliden, tegnes imens.
    const shown = running().filter(({ keyframes }) => keyframes[0].visibility === 'visible').map(({ target }) => target)
    expect(shown).toContain(box(root, ids.c))
  })
})
