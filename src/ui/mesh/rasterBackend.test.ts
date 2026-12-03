// @vitest-environment jsdom
/**
 * Tegningen på editorens lerreter (`paintMeshFrame`): bare utsnittet av
 * flaten tegnes, i lerretets størrelse, og programvaretegneren tar over når
 * GPU-en ikke kan gi lerretet den størrelsen det ber om.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { staticFrame } from '../../domain/mesh/animation'
import { createMesh } from '../../domain/mesh/model'
import type * as softwareModule from '../../domain/mesh/software'
import { renderSoftware } from '../../domain/mesh/software'
import { canvasPixels } from '../components/mesh/meshCanvas'
import { paintMeshFrame, paintMeshFrameOnGpu, surfaceRegion, type MeshGpu } from './rasterBackend'
import type { WebGLMeshRenderer } from './webgl'

vi.mock('../../domain/mesh/software', async (importOriginal) => {
  const original = await importOriginal<typeof softwareModule>()
  return { ...original, renderSoftware: vi.fn(original.renderSoftware) }
})
const paint = vi.mocked(renderSoftware)

const frame = staticFrame(createMesh(3, 3, () => ({ l: 0.6, c: 0.1, h: 200 })))

/** Et lerret som husker hva som ble tegnet på det. */
function fakeCanvas(width: number, height: number) {
  const context = { clearRect: vi.fn(), drawImage: vi.fn(), putImageData: vi.fn(), imageSmoothingEnabled: false, imageSmoothingQuality: 'low' }
  return { width, height, getContext: () => context, context } as unknown as HTMLCanvasElement & { context: typeof context }
}

/** En GPU som tegner, men kan gi en mindre tegnebuffer enn lerretet ber om. */
function fakeGpu(options: { maxSize?: number; buffer?: (requested: { width: number; height: number }) => { width: number; height: number } } = {}) {
  const canvas = fakeCanvas(1, 1)
  const gpu = {
    maxSize: options.maxSize ?? 8192,
    isContextLost: false,
    get drawingBufferSize() {
      const requested = { width: canvas.width, height: canvas.height }
      return options.buffer ? options.buffer(requested) : requested
    },
    takeErrors: () => [],
    render: vi.fn(),
  }
  const shared: MeshGpu = { acquire: () => ({ gpu: gpu as unknown as WebGLMeshRenderer, canvas }) }
  return { gpu, shared }
}

const noGpu: MeshGpu = { acquire: () => null }

beforeEach(() => {
  paint.mockClear()
  vi.spyOn(document, 'createElement').mockImplementation(() => fakeCanvas(1, 1))
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('surfaceRegion', () => {
  it('gir utsnittet av hele flaten i lerretets størrelse, innenfor bildet', () => {
    for (const view of [
      { x: 0, y: 0, width: 1, height: 1 },
      { x: 0, y: 0.49, width: 1, height: 0.0178 },
      { x: 0.4911, y: 0, width: 0.0178, height: 1 },
      { x: 0.25, y: 0.1, width: 0.5, height: 0.8 },
    ]) {
      const { image, area } = surfaceRegion(852, 480, view)
      expect(area.width).toBe(852)
      expect(area.height).toBe(480)
      expect(area.x).toBeGreaterThanOrEqual(0)
      expect(area.y).toBeGreaterThanOrEqual(0)
      expect(area.x + area.width).toBeLessThanOrEqual(image.width)
      expect(area.y + area.height).toBeLessThanOrEqual(image.height)
      expect(area.x / image.width).toBeCloseTo(view.x, 2)
      expect(area.y / image.height).toBeCloseTo(view.y, 2)
      expect(area.width / image.width).toBeCloseTo(view.width, 2)
      expect(area.height / image.height).toBeCloseTo(view.height, 2)
    }
  })
})

describe('canvasPixels', () => {
  it('følger pikseltettheten, men holder både arealet og den lengste siden innenfor grensene', () => {
    expect(canvasPixels(284, 160, 3)).toEqual({ width: 852, height: 480 })
    for (const [width, height] of [
      [284, 28_400],
      [28_400, 284],
      [2000, 1500],
      [1, 5000],
    ]) {
      const size = canvasPixels(width, height, 3)
      expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(2400)
      expect(size.width * size.height).toBeLessThanOrEqual(2400 * 1600)
      expect(size.width / size.height).toBeCloseTo(width / height, 1)
    }
  })
})

describe('paintMeshFrame', () => {
  const view = { x: 0, y: 0.49, width: 1, height: 0.0178 }

  it('lar GPU-en tegne bare utsnittet, i lerretets størrelse', () => {
    const { gpu, shared } = fakeGpu()
    const target = fakeCanvas(852, 480)
    paintMeshFrame(target, frame, view, shared)
    expect(gpu.render).toHaveBeenCalledWith(frame, { dither: true, region: surfaceRegion(852, 480, view) })
    expect(target.context.drawImage).toHaveBeenCalledTimes(1)
  })

  it('tegner med programvaretegneren når tegnebufferen blir mindre enn lerretet, eller lerretet er for stort for GPU-en', () => {
    for (const { gpu, shared } of [
      fakeGpu({ buffer: ({ width, height }) => ({ width: Math.floor(width / 2), height }) }),
      fakeGpu({ maxSize: 512 }),
    ]) {
      paint.mockClear()
      paintMeshFrame(fakeCanvas(852, 480), frame, view, shared)
      expect(gpu.render).not.toHaveBeenCalled()
      expect(paint).toHaveBeenCalledTimes(1)
    }
  })

  it('uten GPU tegnes bare utsnittet, i begrenset oppløsning', () => {
    const target = fakeCanvas(852, 480)
    paintMeshFrame(target, frame, view, noGpu)
    expect(paint).toHaveBeenCalledTimes(1)
    const [, imageWidth, imageHeight, options] = paint.mock.calls[0]
    const region = options!.region!
    // Utsnittet er lerretet skalert ned til programvaretegnerens lengste side …
    expect(Math.max(region.width, region.height)).toBe(480)
    expect(region.width / region.height).toBeCloseTo(852 / 480, 1)
    // … i et bilde av hele flaten, der bare utsnittet tegnes.
    expect(imageHeight).toBeGreaterThan(region.height * 50)
    expect(region.height / imageHeight).toBeCloseTo(view.height, 3)
    expect(imageWidth).toBe(region.width)
    // Det som tegnes, skaleres opp til hele lerretet.
    expect(target.context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 852, 480)
  })
})

describe('paintMeshFrameOnGpu', () => {
  it('draws once and copies to every canvas that has a 2D context, and says which ones got the picture', () => {
    const { gpu, shared } = fakeGpu()
    const big = fakeCanvas(600, 300)
    const small = fakeCanvas(60, 30)
    const broken = { ...fakeCanvas(60, 30), getContext: () => null } as unknown as HTMLCanvasElement
    const painted = paintMeshFrameOnGpu([big, broken, small], { width: 600, height: 300 }, frame, shared)
    expect(painted).toEqual([big, small])
    expect(gpu.render).toHaveBeenCalledTimes(1)
    expect(big.context.drawImage).toHaveBeenCalledTimes(1)
    expect(small.context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 60, 30)
    // Uten GPU: ingenting, og stillbildet står.
    expect(paintMeshFrameOnGpu([big], { width: 600, height: 300 }, frame, noGpu)).toBeNull()
  })
})
