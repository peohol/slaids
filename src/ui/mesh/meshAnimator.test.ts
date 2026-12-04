// @vitest-environment jsdom
/**
 * Animatoren (§ 14.2, etappe 3): lag bare på flater som viser et animert fylls
 * stillbilde, tegnet før de vises og fjernet når de ikke trengs; ingen lag
 * med «redusert bevegelse» eller når GPU-en svikter; én tegning per ulik
 * definisjon per bilde, innenfor pikselbudsjettet.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMesh, defaultAnimation } from '../../domain/mesh/model'
import type * as meshRasterModule from '../../domain/meshRaster'
import type { AnimatedMeshStill } from '../../domain/meshRaster'
import {
  ANIMATION_MAX_SIDE,
  ANIMATION_PIXEL_BUDGET,
  DRAWN_ATTRIBUTE,
  HOST_ATTRIBUTE,
  LAYER_CLASS,
  MeshAnimator,
  blobUrlIn,
  frameInterval,
  layerPlan,
  type GroupPlan,
} from './meshAnimator'
import { paintMeshFrameOnGpu, type MeshGpu } from './rasterBackend'

const stills = new Map<string, AnimatedMeshStill>()

vi.mock('../../domain/meshRaster', async (importOriginal) => {
  const original = await importOriginal<typeof meshRasterModule>()
  return { ...original, animatedMeshStill: (url: string) => stills.get(url) ?? null, hasAnimatedMeshStills: () => stills.size > 0 }
})
vi.mock('./rasterBackend', () => ({ appMeshGpu: { acquire: () => null }, paintMeshFrameOnGpu: vi.fn((targets: readonly HTMLCanvasElement[]) => [...targets]) }))
const paint = vi.mocked(paintMeshFrameOnGpu)

/** Et animert stillbilde, som `meshImageUrl` registrerer det. */
function still(seed: number, raster = { width: 1024, height: 1024 }, opacity = 1): AnimatedMeshStill {
  return {
    mesh: createMesh(3, 3, (r, c) => ({ l: 0.4 + 0.1 * r, c: 0.1, h: (seed * 40 + c * 60) % 360 })),
    animation: defaultAnimation(seed),
    opacity,
    ...raster,
  }
}

/** Synlighetsobservatørene animatoren lager, så testene kan si hva som er på skjermen. */
const observers: { callback: IntersectionObserverCallback }[] = []

/** Et vindu med en egen bildeløkke og en bryter for «redusert bevegelse». */
function fakeWindow(reduced = false, painted = new Map<Element, string>()) {
  const frames: FrameRequestCallback[] = []
  const listeners = new Set<() => void>()
  const motion = {
    matches: reduced,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
  }
  const win = {
    document,
    devicePixelRatio: 2,
    // Bakgrunnen stilarket gir (jsdom løser ikke opp CSS-variabler eller `background`).
    getComputedStyle: (element: HTMLElement) => {
      const style = window.getComputedStyle(element)
      return {
        display: style.display,
        position: style.position,
        // Som stilarket: under et tegnet lag er stillbildet skjult.
        backgroundImage: element.hasAttribute(DRAWN_ATTRIBUTE) ? 'none' : (painted.get(element) ?? element.style.backgroundImage),
        backgroundSize: element.style.backgroundSize || 'auto',
      }
    },
    matchMedia: () => motion,
    requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback),
    cancelAnimationFrame: () => frames.splice(0),
  } as unknown as Window
  return {
    win,
    /** Kjør bildet som venter. */
    frame: () => frames.splice(0).forEach((callback) => callback(performance.now())),
    pending: () => frames.length,
    setReduced: (value: boolean) => {
      motion.matches = value
      listeners.forEach((listener) => listener())
    },
    /** Endre innstillingen uten at `change` kommer fram, slik Chromium av og til gjør. */
    setReducedSilently: (value: boolean) => {
      motion.matches = value
    },
  }
}

/** Et element med et stillbilde som bakgrunn, strukket (`fillCss` uten egne proporsjoner) eller dekkende. */
function surface(url: string | null, parent: HTMLElement, size: 'stretch' | 'cover' = 'stretch'): HTMLElement {
  const element = document.createElement('div')
  if (url) {
    element.style.backgroundImage = `url("${url}")`
    element.style.backgroundSize = size === 'cover' ? 'cover' : '100% 100%'
  }
  parent.append(element)
  return element
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const layerOf = (element: HTMLElement) => element.querySelector<HTMLCanvasElement>(`:scope > .${LAYER_CLASS}`)
const layersIn = (element: HTMLElement) => element.querySelectorAll(`:scope > .${LAYER_CLASS}`).length
const noGpu: MeshGpu = { acquire: () => null }
const cost = (plan: GroupPlan[]) =>
  plan.reduce((sum, group) => sum + group.source.width * group.source.height + group.canvases.reduce((all, size) => all + size.width * size.height, 0), 0)

let scope: HTMLElement

beforeEach(() => {
  stills.clear()
  observers.length = 0
  paint.mockClear()
  paint.mockImplementation((targets) => [...targets])
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        observers.push({ callback })
      }
      observe() {}
      unobserve() {}
    },
  )
  scope = document.createElement('div')
  document.body.append(scope)
})

afterEach(() => {
  scope.remove()
  vi.unstubAllGlobals()
})

describe('helpers', () => {
  it('finds the blob address in a background', () => {
    expect(blobUrlIn('url("blob:http://x/1")')).toBe('blob:http://x/1')
    expect(blobUrlIn("linear-gradient(red, blue), url('blob:abc')")).toBe('blob:abc')
    expect(blobUrlIn('url(data:image/png;base64,AAAA)')).toBeNull()
    expect(blobUrlIn('')).toBeNull()
  })

  it('gives each layer its own surface’s size, and draws each definition once, as large as its largest layer', () => {
    const square = { width: 1024, height: 1024 }
    const [stretched] = layerPlan([{ raster: square, cover: false, hosts: [{ width: 300, height: 150 }, { width: 40, height: 40 }] }], 2)
    expect(stretched.canvases).toEqual([{ width: 600, height: 300 }, { width: 80, height: 80 }])
    expect(stretched.source).toEqual({ width: 600, height: 300 })
    // Dekkende: bildet i sine egne proporsjoner, stort nok til å dekke flaten.
    const [covering] = layerPlan([{ raster: { width: 1024, height: 512 }, cover: true, hosts: [{ width: 100, height: 100 }] }], 2)
    expect(covering.canvases).toEqual([{ width: 400, height: 200 }])
    // Aldri over grensen per side.
    const [huge] = layerPlan([{ raster: square, cover: false, hosts: [{ width: 4000, height: 1000 }] }], 2)
    expect(huge.canvases).toEqual([{ width: ANIMATION_MAX_SIDE, height: ANIMATION_MAX_SIDE / 4 }])
  })

  it('keeps everything drawn and copied in one frame within the budget, with many identical and many different fills', () => {
    const square = { width: 1024, height: 1024 }
    const small = Array.from({ length: 40 }, () => ({ width: 120, height: 60 }))
    for (const groups of [
      // Én stor flate og 40 små med samme fyll.
      [{ raster: square, cover: false, hosts: [{ width: 1920, height: 1080 }, ...small] }],
      // 40 ulike fyll.
      Array.from({ length: 40 }, () => ({ raster: { width: 1024, height: 576 }, cover: true, hosts: [{ width: 900, height: 500 }] })),
    ]) {
      const plan = layerPlan(groups, 2)
      expect(cost(plan)).toBeLessThanOrEqual(ANIMATION_PIXEL_BUDGET)
      plan.forEach((group, i) =>
        group.canvases.forEach((size, k) => {
          const host = groups[i].hosts[k]
          if (!groups[i].cover) expect(size.width / size.height).toBeCloseTo(host.width / host.height, 0)
        }),
      )
    }
    // Det store laget får det meste; de små blir små, ikke kopier i full størrelse.
    const [shared] = layerPlan([{ raster: square, cover: false, hosts: [{ width: 1920, height: 1080 }, ...small] }], 2)
    expect(shared.canvases[0]).toEqual({ width: ANIMATION_MAX_SIDE, height: 576 })
    expect(shared.canvases[1]).toEqual({ width: 240, height: 120 })
  })

  it('lowers the frame rate when drawing takes too long', () => {
    expect(frameInterval(4)).toBe(1)
    expect(frameInterval(16)).toBe(2)
    expect(frameInterval(40)).toBe(3)
  })
})

describe('MeshAnimator', () => {
  it('adds a drawn layer only behind an animated fill’s still, and removes it when the fill changes', async () => {
    stills.set('blob:a', still(1))
    const { win, frame, pending } = fakeWindow()
    const animator = new MeshAnimator(noGpu, win)
    const animated = surface('blob:a', scope)
    const plain = surface('blob:static', scope)
    const editing = surface('blob:a', scope)
    editing.setAttribute('contenteditable', 'true')
    animator.watch(scope)

    expect(layersIn(animated)).toBe(1)
    expect(layersIn(plain) + layersIn(editing)).toBe(0)
    expect(animated.getAttribute(HOST_ATTRIBUTE)).toBe('static')
    // Laget har fått sitt første bilde før det vises, og løkken går.
    expect(paint).toHaveBeenCalledTimes(1)
    const canvas = animated.querySelector('canvas')!
    expect(canvas.width).toBeGreaterThan(0)
    expect(canvas.getAttribute('aria-hidden')).toBe('true')
    expect(pending()).toBe(1)
    frame()
    expect(paint).toHaveBeenCalledTimes(2)

    // En ny flate får lag; en flate som får et annet fyll, mister sitt.
    const added = surface('blob:a', scope)
    await settle()
    expect(layersIn(added)).toBe(1)
    animated.style.backgroundImage = 'url("blob:static")'
    await settle()
    expect(layersIn(animated)).toBe(0)
    expect(animated.hasAttribute(HOST_ATTRIBUTE)).toBe(false)
    expect(animator.layerCount).toBe(1)
  })

  it('draws each definition once per frame and copies it to every surface that shows it', () => {
    stills.set('blob:a', still(1))
    stills.set('blob:b', still(2, { width: 1024, height: 512 }, 0.5))
    const { win, frame } = fakeWindow()
    const animator = new MeshAnimator(noGpu, win)
    for (const url of ['blob:a', 'blob:a', 'blob:a']) surface(url, scope)
    surface('blob:b', scope, 'cover')
    animator.watch(scope)
    paint.mockClear()
    frame()
    expect(paint).toHaveBeenCalledTimes(2)
    const counts = paint.mock.calls.map(([targets]) => targets.length).sort()
    expect(counts).toEqual([1, 3])
    const faded = scope.querySelectorAll<HTMLCanvasElement>(`.${LAYER_CLASS}`)[3]
    expect(faded.style.opacity).toBe('0.5')
    expect(faded.style.objectFit).toBe('cover')
  })

  it('lays the picture on each surface as that surface’s own background does, whichever was drawn first', async () => {
    // `null` og 1 deler det samme kvadratiske bildet; adressen sier ikke hvilken.
    stills.set('blob:a', still(1))
    for (const order of [['stretch', 'cover'], ['cover', 'stretch']] as const) {
      const { win } = fakeWindow()
      const animator = new MeshAnimator(noGpu, win)
      const hosts = order.map((size) => surface('blob:a', scope, size))
      const stop = animator.watch(scope)
      order.forEach((size, i) => expect(layerOf(hosts[i])!.style.objectFit).toBe(size === 'cover' ? 'cover' : 'fill'))
      // Hver måte å legge bildet på er sin egen tegning.
      expect(paint).toHaveBeenCalledTimes(2)
      // Fyllet får egne proporsjoner, men samme bilde: laget følger med.
      hosts[0].style.backgroundSize = order[0] === 'cover' ? '100% 100%' : 'cover'
      await settle()
      expect(layerOf(hosts[0])!.style.objectFit).toBe(order[0] === 'cover' ? 'fill' : 'cover')
      stop()
      hosts.forEach((host) => host.remove())
      paint.mockClear()
    }
  })

  it('hides the still only while the layer has a picture, and gives the pixels back off screen', () => {
    stills.set('blob:a', still(1, undefined, 0.6))
    const { win, frame } = fakeWindow()
    const animator = new MeshAnimator(noGpu, win)
    const host = surface('blob:a', scope)
    animator.watch(scope)
    const canvas = layerOf(host)!
    // Dekkevnen er lagets, og stillbildet under skjules, så den ikke legges dobbelt.
    expect(canvas.style.opacity).toBe('0.6')
    expect(host.hasAttribute(DRAWN_ATTRIBUTE)).toBe(true)

    const [visibility] = observers
    visibility.callback([{ target: host, isIntersecting: false } as unknown as IntersectionObserverEntry], {} as IntersectionObserver)
    expect([canvas.width, canvas.height]).toEqual([0, 0])
    expect(host.hasAttribute(DRAWN_ATTRIBUTE)).toBe(false)
    paint.mockClear()
    frame()
    expect(paint).not.toHaveBeenCalled()

    // Tilbake på skjermen: tegnet med en gang.
    visibility.callback([{ target: host, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver)
    expect(paint).toHaveBeenCalledTimes(1)
    expect(canvas.width).toBeGreaterThan(0)
    expect(host.hasAttribute(DRAWN_ATTRIBUTE)).toBe(true)

    // Uten GPU forsvinner laget, og stillbildet vises igjen.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    paint.mockImplementation(() => null)
    frame()
    expect(host.hasAttribute(DRAWN_ATTRIBUTE)).toBe(false)
    expect(layersIn(host)).toBe(0)
    warn.mockRestore()
  })

  it('finds a fill that reaches an element through a CSS variable set above it', async () => {
    stills.set('blob:a', still(1))
    const painted = new Map<Element, string>()
    const { win } = fakeWindow(false, painted)
    const animator = new MeshAnimator(noGpu, win)
    const holder = surface(null, scope)
    holder.style.setProperty('--pill', 'url("blob:a")')
    const heading = surface(null, holder)
    const plain = surface(null, holder)
    painted.set(heading, 'url("blob:a")')
    animator.watch(scope)
    expect(layersIn(heading)).toBe(1)
    expect(layersIn(plain) + layersIn(holder)).toBe(0)

    // Variabelen satt over det som animeres, gjelder også.
    const outer = document.createElement('div')
    outer.style.setProperty('--pill', 'url("blob:a")')
    document.body.append(outer)
    const inner = surface(null, outer)
    const caption = surface(null, inner)
    painted.set(caption, 'url("blob:a")')
    animator.watch(inner)
    expect(layersIn(caption)).toBe(1)
    outer.remove()

    // Variabelen tas bort: laget forsvinner.
    holder.style.removeProperty('--pill')
    painted.delete(heading)
    await settle()
    expect(layersIn(heading)).toBe(0)
  })

  it('keeps an inherited fill animated through later changes, and follows the variable when it changes', async () => {
    stills.set('blob:a', still(1))
    stills.set('blob:b', still(2))
    const painted = new Map<Element, string>()
    const { win } = fakeWindow(false, painted)
    const animator = new MeshAnimator(noGpu, win)
    const holder = surface(null, scope)
    holder.style.setProperty('--pill', 'url("blob:a")')
    const heading = surface(null, holder)
    painted.set(heading, 'url("blob:a")')
    animator.watch(scope)
    expect(heading.hasAttribute(DRAWN_ATTRIBUTE)).toBe(true)

    // En annen endring i scenen: overskriften er fortsatt animert, selv om stillbildet er skjult.
    surface(null, scope).style.color = 'red'
    await settle()
    expect(layersIn(heading)).toBe(1)
    expect(heading.hasAttribute(DRAWN_ATTRIBUTE)).toBe(true)

    // Et annet animert fyll i variabelen: et nytt lag for det nye bildet, tegnet med en gang.
    const before = layerOf(heading)
    holder.style.setProperty('--pill', 'url("blob:b")')
    painted.set(heading, 'url("blob:b")')
    await settle()
    expect(layersIn(heading)).toBe(1)
    expect(layerOf(heading)).not.toBe(before)
    expect(heading.hasAttribute(DRAWN_ATTRIBUTE)).toBe(true)
    expect(animator.layerCount).toBe(1)

    // En farge: laget forsvinner, og flaten viser fargen.
    holder.style.setProperty('--pill', 'red')
    painted.delete(heading)
    await settle()
    expect(layersIn(heading)).toBe(0)
    expect(heading.hasAttribute(DRAWN_ATTRIBUTE)).toBe(false)
  })

  it('keeps a live accent pill’s layer, with its phase, and gives it the pill’s opacity as the pill changes mode', async () => {
    stills.set('blob:a', still(1, undefined, 0.8))
    const painted = new Map<Element, string>()
    const { win } = fakeWindow(false, painted)
    const animator = new MeshAnimator(noGpu, win)
    const doc = document.createElement('div')
    doc.className = 'rich-doc'
    doc.style.setProperty('--slaids-heading-pill', 'url("blob:a")')
    scope.append(doc)
    // Arvet fyll (temaets aksentfarge) og eget fyll på overskriften.
    const inherited = document.createElement('h1')
    const explicit = document.createElement('h1')
    explicit.style.backgroundImage = 'url("blob:a")'
    doc.append(inherited, explicit)
    painted.set(inherited, 'url("blob:a")')
    animator.watch(scope)
    const canvases = [layerOf(inherited)!, layerOf(explicit)!]
    expect(canvases.map((canvas) => canvas.style.opacity)).toEqual(['0.8', '0.8'])

    const opacities = () => [inherited, explicit].map((heading) => layerOf(heading)!.style.opacity)
    const pill = /calc\(0\.8 \* var\(--slaids-accent-opacity, 1\)\)/
    // Heldekkende → 0,5 → 0 → heldekkende: samme lag hele veien, med pillens dekkevne i pillemodus.
    for (const [mode, value] of [['fill', '0.5'], ['fill', '0'], [null, null]] as const) {
      if (mode) scope.setAttribute('data-accent-surface', mode)
      else scope.removeAttribute('data-accent-surface')
      if (value) scope.style.setProperty('--slaids-accent-opacity', value)
      else scope.style.removeProperty('--slaids-accent-opacity')
      await settle()
      expect([layerOf(inherited), layerOf(explicit)]).toEqual(canvases)
      expect(animator.layerCount).toBe(2)
      for (const opacity of opacities()) {
        if (mode) expect(opacity).toMatch(pill)
        else expect(opacity).toBe('0.8')
      }
    }

    // Bare modusen skifter (fyll → filter): laget beholdes og har fortsatt pillens dekkevne.
    scope.setAttribute('data-accent-surface', 'fill')
    await settle()
    scope.setAttribute('data-accent-surface', 'filter')
    await settle()
    expect([layerOf(inherited), layerOf(explicit)]).toEqual(canvases)
    for (const opacity of opacities()) expect(opacity).toMatch(pill)
  })

  it('leaves the still visible on a layer that got no picture, and draws nothing in a hidden tab', async () => {
    stills.set('blob:a', still(1))
    const first = surface('blob:a', scope)
    const second = surface('blob:a', scope)
    // Det andre lerretet får ingen 2D-kontekst.
    paint.mockImplementation((targets) => targets.filter((canvas) => canvas.parentElement !== second))
    const { win, frame } = fakeWindow()
    const animator = new MeshAnimator(noGpu, win)
    animator.watch(scope)
    expect(first.hasAttribute(DRAWN_ATTRIBUTE)).toBe(true)
    expect(second.hasAttribute(DRAWN_ATTRIBUTE)).toBe(false)
    expect(layerOf(second)!.width).toBe(0)
    expect(animator.enabled).toBe(true)

    const visibility = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState')!
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    try {
      paint.mockClear()
      surface('blob:a', scope)
      await settle()
      frame()
      expect(paint).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(document, 'visibilityState', visibility)
    }
    // Synlig igjen: tegnet med en gang.
    document.dispatchEvent(new Event('visibilitychange'))
    expect(paint).toHaveBeenCalledTimes(1)
  })

  it('stops when the scope is no longer watched', () => {
    stills.set('blob:a', still(1))
    const { win, pending } = fakeWindow()
    const animator = new MeshAnimator(noGpu, win)
    const host = surface('blob:a', scope)
    const stop = animator.watch(scope)
    expect(layersIn(host)).toBe(1)
    stop()
    expect(layersIn(host)).toBe(0)
    expect(pending()).toBe(0)
  })

  it('shows the still with reduced motion, and when the GPU cannot draw', () => {
    stills.set('blob:a', still(1))
    const host = surface('blob:a', scope)

    const reduced = fakeWindow(true)
    const calm = new MeshAnimator(noGpu, reduced.win)
    calm.watch(scope)
    expect(layersIn(host)).toBe(0)
    expect(reduced.pending()).toBe(0)
    reduced.setReduced(false)
    expect(layersIn(host)).toBe(1)
    reduced.setReduced(true)
    expect(layersIn(host)).toBe(0)

    // Kommer ikke `change` fram, ser neste bilde i løkken det og gir stillbildet tilbake.
    reduced.setReduced(false)
    expect(layersIn(host)).toBe(1)
    reduced.setReducedSilently(true)
    expect(reduced.pending()).toBeGreaterThan(0)
    reduced.frame()
    expect(layersIn(host)).toBe(0)
    expect(reduced.pending()).toBe(0)

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    paint.mockImplementation(() => null)
    const broken = fakeWindow()
    const failing = new MeshAnimator(noGpu, broken.win)
    failing.watch(scope)
    expect(layersIn(host)).toBe(0)
    expect(failing.enabled).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
