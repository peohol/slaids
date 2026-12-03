// @vitest-environment jsdom
/**
 * Animatoren (§ 14.2, etappe 3): lag bare på flater som viser et animert fylls
 * stillbilde, tegnet før de vises og fjernet når de ikke trengs; ingen lag
 * med «redusert bevegelse» eller når GPU-en svikter; én tegning per ulik
 * definisjon per bilde, innenfor pikselbudsjettet.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMesh, defaultAnimation } from '../../domain/mesh/model'
import { normalizeMeshFill, type MeshFill } from '../../domain/meshFill'
import type * as meshRasterModule from '../../domain/meshRaster'
import type { AnimatedMeshStill } from '../../domain/meshRaster'
import { ANIMATION_MAX_SIDE, ANIMATION_PIXEL_BUDGET, HOST_ATTRIBUTE, LAYER_CLASS, MeshAnimator, blobUrlIn, frameInterval, layerSizes } from './meshAnimator'
import { paintMeshFrameOnGpu, type MeshGpu } from './rasterBackend'

const stills = new Map<string, AnimatedMeshStill>()

vi.mock('../../domain/meshRaster', async (importOriginal) => {
  const original = await importOriginal<typeof meshRasterModule>()
  return { ...original, animatedMeshStill: (url: string) => stills.get(url) ?? null }
})
vi.mock('./rasterBackend', () => ({ appMeshGpu: { acquire: () => null }, paintMeshFrameOnGpu: vi.fn(() => true) }))
const paint = vi.mocked(paintMeshFrameOnGpu)

function animatedFill(seed: number, aspectRatio: number | null = null): MeshFill {
  const result = normalizeMeshFill({
    type: 'mesh',
    mesh: createMesh(3, 3, (r, c) => ({ l: 0.4 + 0.1 * r, c: 0.1, h: (seed * 40 + c * 60) % 360 })),
    animation: defaultAnimation(seed),
    aspectRatio,
  })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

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
    // Bakgrunnen stilarket gir (jsdom løser ikke opp CSS-variabler).
    getComputedStyle: (element: Element) => {
      const style = window.getComputedStyle(element)
      return { display: style.display, position: style.position, backgroundImage: painted.get(element) ?? style.backgroundImage }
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
  }
}

/** Et element med et stillbilde som bakgrunn. */
function surface(url: string | null, parent: HTMLElement): HTMLElement {
  const element = document.createElement('div')
  if (url) element.style.backgroundImage = `url("${url}")`
  parent.append(element)
  return element
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const layersIn = (element: HTMLElement) => element.querySelectorAll(`:scope > .${LAYER_CLASS}`).length
const noGpu: MeshGpu = { acquire: () => null }

let scope: HTMLElement

beforeEach(() => {
  stills.clear()
  paint.mockClear()
  paint.mockImplementation(() => true)
  scope = document.createElement('div')
  document.body.append(scope)
})

afterEach(() => {
  scope.remove()
})

describe('helpers', () => {
  it('finds the blob address in a background', () => {
    expect(blobUrlIn('url("blob:http://x/1")')).toBe('blob:http://x/1')
    expect(blobUrlIn("linear-gradient(red, blue), url('blob:abc')")).toBe('blob:abc')
    expect(blobUrlIn('url(data:image/png;base64,AAAA)')).toBeNull()
    expect(blobUrlIn('')).toBeNull()
  })

  it('draws at screen size, but within the side limit and the shared pixel budget', () => {
    expect(layerSizes([{ aspectRatio: 2, longestCssSide: 300 }], 2)).toEqual([{ width: 600, height: 300 }])
    expect(layerSizes([{ aspectRatio: null, longestCssSide: 4000 }], 2)).toEqual([{ width: ANIMATION_MAX_SIDE, height: ANIMATION_MAX_SIDE }])
    const many = layerSizes(Array.from({ length: 8 }, () => ({ aspectRatio: 16 / 9, longestCssSide: 2000 })), 2)
    expect(many.reduce((sum, size) => sum + size.width * size.height, 0)).toBeLessThanOrEqual(ANIMATION_PIXEL_BUDGET)
    for (const size of many) expect(size.width / size.height).toBeCloseTo(16 / 9, 1)
  })

  it('lowers the frame rate when drawing takes too long', () => {
    expect(frameInterval(4)).toBe(1)
    expect(frameInterval(16)).toBe(2)
    expect(frameInterval(40)).toBe(3)
  })
})

describe('MeshAnimator', () => {
  it('adds a drawn layer only behind an animated fill’s still, and removes it when the fill changes', async () => {
    stills.set('blob:a', { fill: animatedFill(1), opacity: 1 })
    const { win, frame, pending } = fakeWindow()
    const animator = new MeshAnimator(noGpu, win)
    const animated = surface('blob:a', scope)
    const still = surface('blob:static', scope)
    const editing = surface('blob:a', scope)
    editing.setAttribute('contenteditable', 'true')
    animator.watch(scope)

    expect(layersIn(animated)).toBe(1)
    expect(layersIn(still) + layersIn(editing)).toBe(0)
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
    stills.set('blob:a', { fill: animatedFill(1), opacity: 1 })
    stills.set('blob:b', { fill: animatedFill(2, 2), opacity: 0.5 })
    const { win, frame } = fakeWindow()
    const animator = new MeshAnimator(noGpu, win)
    for (const url of ['blob:a', 'blob:a', 'blob:a', 'blob:b']) surface(url, scope)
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

  it('finds a fill that reaches an element through a CSS variable set above it', async () => {
    stills.set('blob:a', { fill: animatedFill(1), opacity: 1 })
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

  it('stops when the scope is no longer watched', () => {
    stills.set('blob:a', { fill: animatedFill(1), opacity: 1 })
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
    stills.set('blob:a', { fill: animatedFill(1), opacity: 1 })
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

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    paint.mockImplementation(() => false)
    const broken = fakeWindow()
    const failing = new MeshAnimator(noGpu, broken.win)
    failing.watch(scope)
    expect(layersIn(host)).toBe(0)
    expect(failing.enabled).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
