import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodePng } from '../render/png'
import { builtInMeshGradients } from './gradientLibrary'
import { createMesh, defaultAnimation } from './mesh/model'
import { encodePng } from './mesh/png'
import { renderSoftware } from './mesh/software'
import { meshStillFrame, normalizeMeshFill, type MeshFill } from './meshFill'
import {
  MESH_RASTER_SIDE,
  animatedMeshStill,
  configureMeshRaster,
  meshImageUrl,
  meshRasterCacheStats,
  meshRasterSize,
  softwareRasterBackend,
  tallyMeshImages,
  type MeshRasterBackend,
} from './meshRaster'

afterEach(() => {
  configureMeshRaster({
    backend: softwareRasterBackend(MESH_RASTER_SIDE),
    url: 'data',
    level: 1,
    retain: () => false,
    schedule: (task) => void setTimeout(task, 0),
  })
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
    expect(meshImageUrl(fill, { opacity: 0.5 })).not.toBe(first)
    expect(render).toHaveBeenCalledTimes(2)
    for (let seed = 0; seed < 120; seed++) meshImageUrl(fillWith(seed + 10))
    expect(meshRasterCacheStats().entries).toBeLessThanOrEqual(48)
  })

  it('keeps every address that is still shown, and gives the rest back to the browser', () => {
    const created: string[] = []
    const revoked: string[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      created.push(`blob:test/${created.length}`)
      return created[created.length - 1]
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url))
    const shown = new Set<string>()
    const tasks: Array<() => void> = []
    configureMeshRaster({
      backend: softwareRasterBackend(8),
      url: 'blob',
      level: 0,
      retain: (url) => shown.has(url),
      schedule: (task) => void tasks.push(task),
    })
    const fills = Array.from({ length: 60 }, (_, seed) => fillWith(seed))
    // Alle tegnes i én omgang, og ingen adresse frigis før oppryddingen.
    const urls = fills.map((fill) => meshImageUrl(fill)!)
    expect(created).toHaveLength(60)
    expect(revoked).toEqual([])
    expect(tasks).toHaveLength(1)
    const { entries } = meshRasterCacheStats()
    expect(entries).toBeLessThanOrEqual(48)

    // De ti første vises fortsatt; resten av dem som falt ut, frigis.
    urls.slice(0, 10).forEach((url) => shown.add(url))
    tasks.splice(0).forEach((task) => task())
    expect(revoked).toEqual(urls.slice(10, 60 - entries))
    expect(meshRasterCacheStats().retired).toBe(10)
    // Et fyll som vises, gir den samme adressen igjen, uten ny tegning.
    expect(meshImageUrl(fills[3])).toBe(urls[3])
    expect(created).toHaveLength(60)

    // Så lenge noe som er lagt til side vises, planlegges en ny opprydding;
    // når ingenting vises lenger, frigir den resten – uten flere oppslag.
    expect(tasks).toHaveLength(1)
    shown.clear()
    tasks.splice(0).forEach((task) => task())
    expect(meshRasterCacheStats().retired).toBe(0)
    expect(tasks).toHaveLength(0)
    expect(new Set(revoked).size).toBe(revoked.length)
    // En ny innstilling gir tilbake alt.
    configureMeshRaster({ url: 'data' })
    expect(new Set(revoked)).toEqual(new Set(created))
  })

  it('counts each image a render asked for once, opaque and translucent separately', () => {
    configureMeshRaster({ backend: softwareRasterBackend(16) })
    const square = fillWith(1)
    const wide = fillWith(2, 2)
    const { value, pixels } = tallyMeshImages(() => {
      meshImageUrl(square)
      meshImageUrl(structuredClone(square))
      meshImageUrl(square, { opacity: 0.3 })
      meshImageUrl(wide)
      return 'ferdig'
    })
    expect(value).toBe('ferdig')
    expect(pixels).toBe(16 * 16 * 2 + 16 * 8)
    // Også det som allerede lå i hurtiglageret, telles.
    expect(tallyMeshImages(() => meshImageUrl(square)).pixels).toBe(16 * 16)
    expect(tallyMeshImages(() => null).pixels).toBe(0)
  })

  it('leaves an image only set in a CSS variable out of the count, until something uses it directly', () => {
    configureMeshRaster({ backend: softwareRasterBackend(16) })
    const accent = fillWith(3)
    expect(tallyMeshImages(() => meshImageUrl(accent, { variable: true })).pixels).toBe(0)
    // Ikke tegnet for ingenting: variabelen har et ekte bilde.
    expect(meshImageUrl(accent, { variable: true })).toMatch(/^data:image\/png;base64,/)
    expect(
      tallyMeshImages(() => {
        meshImageUrl(accent, { variable: true })
        meshImageUrl(accent)
      }).pixels,
    ).toBe(16 * 16)
    // En tørr gjennomgang teller likt, uten å tegne.
    expect(tallyMeshImages(() => meshImageUrl(fillWith(4), { variable: true }), { draw: false })).toMatchObject({ value: null, pixels: 0 })
  })

  it('serves each image once, as a file of its own under a short address', () => {
    configureMeshRaster({ backend: softwareRasterBackend(16) })
    const [a, b] = [fillWith(5), fillWith(6, 2)]
    const { value, pixels, files } = tallyMeshImages(
      () => [meshImageUrl(a), meshImageUrl(structuredClone(a), { variable: true }), meshImageUrl(b, { variable: true }), meshImageUrl(a)],
      { serve: true },
    )
    expect(value).toEqual(['/mesh/1.png', '/mesh/1.png', '/mesh/2.png', '/mesh/1.png'])
    expect(pixels).toBe(16 * 16)
    expect([...files.keys()]).toEqual(['/mesh/1.png', '/mesh/2.png'])
    const image = decodePng(files.get('/mesh/2.png')!.bytes)
    expect([image.width, image.height]).toEqual([16, 8])
    expect(files.get('/mesh/2.png')).toMatchObject({ mimeType: 'image/png', pixels: 16 * 8 })
    // Det samme bildet som en `data:`-adresse ville hatt.
    expect(files.get('/mesh/1.png')!.bytes).toEqual(bytesOf(meshImageUrl(a)!))
    // Utenfor gjennomgangen skrives adressen inn igjen.
    expect(meshImageUrl(b)).toMatch(/^data:image\/png;base64,/)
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

describe('animatedMeshStill', () => {
  it('finds the animated fill behind a still’s address, as long as the address works', () => {
    let next = 0
    const revoked: string[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test/${next++}`)
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url))
    const tasks: Array<() => void> = []
    configureMeshRaster({ backend: softwareRasterBackend(8), url: 'blob', level: 0, retain: () => false, schedule: (task) => void tasks.push(task) })
    const still = fillWith(1)
    const result = normalizeMeshFill({ ...fillWith(2), animation: defaultAnimation(3) })
    if (!result.ok) throw new Error(result.message)
    const animated = result.value

    expect(animatedMeshStill(meshImageUrl(still)!)).toBeNull()
    const url = meshImageUrl(animated, { opacity: 0.5 })!
    expect(animatedMeshStill(url)).toEqual({ mesh: animated.mesh, animation: animated.animation, opacity: 128 / 255, width: 8, height: 8 })
    // Like definisjoner med andre proporsjoner som gir det samme bildet, deler adressen;
    // derfor sier oppslaget ingenting om proporsjonene, bare om bildet.
    const square = normalizeMeshFill({ ...animated, aspectRatio: 1 })
    if (!square.ok) throw new Error(square.message)
    expect(meshImageUrl(square.value, { opacity: 0.5 })).toBe(url)
    expect(animatedMeshStill('blob:unknown')).toBeNull()

    // Når adressen frigis, finnes fyllet ikke lenger bak den.
    for (let seed = 0; seed < 60; seed++) meshImageUrl(fillWith(seed + 10))
    tasks.splice(0).forEach((task) => task())
    expect(revoked).toContain(url)
    expect(animatedMeshStill(url)).toBeNull()
  })
})
