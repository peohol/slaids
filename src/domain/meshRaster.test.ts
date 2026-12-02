import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodePng } from '../render/png'
import { builtInMeshGradients } from './gradientLibrary'
import { createMesh } from './mesh/model'
import { encodePng } from './mesh/png'
import { renderSoftware } from './mesh/software'
import { meshStillFrame, normalizeMeshFill, type MeshFill } from './meshFill'
import {
  MESH_RASTER_SIDE,
  configureMeshRaster,
  meshImageUrl,
  meshRasterCacheStats,
  meshRasterSize,
  softwareRasterBackend,
  type MeshRasterBackend,
} from './meshRaster'

afterEach(() => {
  configureMeshRaster({ backend: softwareRasterBackend(MESH_RASTER_SIDE), url: 'data', level: 6 })
  vi.restoreAllMocks()
})

function bytesOf(url: string): Uint8Array {
  return new Uint8Array(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
}

function fillWith(seed: number, aspectRatio: number | null = null): MeshFill {
  const result = normalizeMeshFill({
    type: 'mesh',
    mesh: createMesh(2, 3, (r, c) => ({ l: 0.3 + 0.1 * r + 0.05 * c, c: 0.1, h: (seed * 37 + c * 50) % 360 })),
    aspectRatio,
  })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

describe('encodePng', () => {
  it('writes the pixels exactly, with or without a constant alpha', () => {
    const width = 37
    const height = 23
    const rgba = new Uint8Array(width * height * 4)
    for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 7919) % 256
    for (const alpha of [255, 128]) {
      for (const level of [0, 6]) {
        const image = decodePng(encodePng(rgba, width, height, { alpha, level }))
        expect([image.width, image.height]).toEqual([width, height])
        for (const [x, y] of [[0, 0], [36, 0], [5, 7], [36, 22]]) {
          const i = (y * width + x) * 4
          expect(image.at(x, y)).toEqual([rgba[i], rgba[i + 1], rgba[i + 2], alpha])
        }
      }
    }
  })
})

describe('meshImageUrl', () => {
  it('is the software rendering of the still image, in the surface’s proportions', () => {
    configureMeshRaster({ backend: softwareRasterBackend(64) })
    const fill = fillWith(1, 2)
    const image = decodePng(bytesOf(meshImageUrl(fill)!))
    expect([image.width, image.height]).toEqual([64, 32])
    const { pixels } = renderSoftware(meshStillFrame(fill), 64, 32, { dither: true })
    for (const [x, y] of [[0, 0], [63, 31], [20, 10]]) {
      const i = (y * 64 + x) * 4
      expect(image.at(x, y)).toEqual([pixels[i], pixels[i + 1], pixels[i + 2], 255])
    }
  })

  it('sizes the image for the object’s own proportions, a square and anything between the limits', () => {
    expect(meshRasterSize(null, 1024)).toEqual({ width: 1024, height: 1024 })
    expect(meshRasterSize(1, 512)).toEqual({ width: 512, height: 512 })
    expect(meshRasterSize(16 / 9, 1024)).toEqual({ width: 1024, height: 576 })
    expect(meshRasterSize(0.25, 1024)).toEqual({ width: 256, height: 1024 })
    expect(meshRasterSize(100, 1024)).toEqual({ width: 1024, height: 10 })
    expect(meshRasterSize(0.01, 64)).toEqual({ width: 1, height: 64 })
  })

  it('draws each definition once, and keeps memory bounded', () => {
    const render = vi.fn<MeshRasterBackend['render']>((frame, width, height) =>
      renderSoftware(frame, width, height).pixels,
    )
    configureMeshRaster({ backend: { maxSide: 16, render } })
    const fill = fillWith(2)
    const first = meshImageUrl(fill)
    expect(meshImageUrl(structuredClone(fill))).toBe(first)
    expect(render).toHaveBeenCalledTimes(1)
    // En annen dekkevne er et annet bilde.
    expect(meshImageUrl(fill, 0.5)).not.toBe(first)
    expect(render).toHaveBeenCalledTimes(2)
    for (let seed = 0; seed < 120; seed++) meshImageUrl(fillWith(seed + 10))
    expect(meshRasterCacheStats().entries).toBeLessThanOrEqual(48)
  })

  it('gives every evicted blob address back to the browser', () => {
    const created: string[] = []
    const revoked: string[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      created.push(`blob:test/${created.length}`)
      return created[created.length - 1]
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url))
    configureMeshRaster({ backend: softwareRasterBackend(8), url: 'blob', level: 0 })
    for (let seed = 0; seed < 60; seed++) meshImageUrl(fillWith(seed))
    expect(created).toHaveLength(60)
    expect(revoked).toEqual(created.slice(0, 60 - meshRasterCacheStats().entries))
    configureMeshRaster({ url: 'data' })
    expect(revoked).toHaveLength(60)
  })

  it('falls back to the software renderer when the GPU fails', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    configureMeshRaster({
      backend: {
        maxSide: 16,
        render: () => {
          throw new Error('Konteksten gikk tapt')
        },
      },
    })
    const fill = builtInMeshGradients()[1].gradient as MeshFill
    const url = meshImageUrl(fill)
    expect(url).toMatch(/^data:image\/png;base64,/)
    expect(decodePng(bytesOf(url!)).width).toBe(16)
    expect(warn).toHaveBeenCalled()
  })
})
