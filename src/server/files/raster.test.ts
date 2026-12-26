// @vitest-environment node
/** Pikslene ut av serverens bildebehandling, lest tilbake med en uavhengig dekoding. */

import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { planIncoming } from '../../domain/imageOptimization'
import { optimizeRaster, UnreadableImageError, type RasterFile, type RasterJob } from '../../domain/rasterOptimization'
import { jpegWithExifOrientation } from '../../domain/testImages'
import { readRasterImage } from '../../domain/imageFile'
import { sharpRasterProcess } from './raster'

type Rgba = [number, number, number, number]

/** Et bilde der hver piksel kommer fra en regel. */
async function drawn(
  width: number,
  height: number,
  colour: (x: number, y: number) => Rgba,
  format: 'png' | 'jpeg' | 'webp' = 'png',
): Promise<Uint8Array> {
  const data = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set(colour(x, y), (y * width + x) * 4)
  }
  return new Uint8Array(await sharp(data, { raw: { width, height, channels: 4 } }).toFormat(format).toBuffer())
}

/** Myke overganger med korn, som et fotografi. */
const photo = (x: number, y: number): Rgba => {
  const grain = ((x * 7919 + y * 104729) % 23) - 11
  return [
    Math.max(0, Math.min(255, 128 + 90 * Math.sin(x / 41) + grain)),
    Math.max(0, Math.min(255, 128 + 90 * Math.cos(y / 37) + grain)),
    Math.max(0, Math.min(255, 128 + 60 * Math.sin((x + y) / 53) + grain)),
    255,
  ]
}
const diagram = (x: number, y: number): Rgba => (Math.floor(x / 40) + Math.floor(y / 40)) % 2 ? [200, 30, 30, 255] : [255, 255, 255, 255]

function fileOf(bytes: Uint8Array): RasterFile {
  const read = readRasterImage(bytes)
  if (!read.ok) throw new Error(read.error.message)
  return { bytes, ...read.value }
}

async function optimized(bytes: Uint8Array) {
  const file = fileOf(bytes)
  const outcome = await optimizeRaster(file, planIncoming(file), sharpRasterProcess)
  return { file, outcome, result: outcome.kind === 'unchanged' ? file : outcome.file }
}

async function pixelAt(bytes: Uint8Array, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]
}

function whole(bytes: Uint8Array, changes: Partial<RasterJob> = {}): RasterJob {
  const { width, height, mimeType } = fileOf(bytes)
  return {
    bytes,
    mimeType,
    natural: { width, height },
    source: { x: 0, y: 0, width, height },
    target: { width, height },
    lossySource: false,
    ...changes,
  }
}

describe('bildebehandlingen på serveren', () => {
  it('gjør et fotografi i ChatGPTs format mye mindre uten å endre størrelsen', async () => {
    const { file, result } = await optimized(await drawn(1536, 1024, photo))
    expect(result).toMatchObject({ mimeType: 'image/webp', width: 1536, height: 1024 })
    expect(result.bytes.byteLength).toBeLessThan(file.bytes.byteLength / 2)
  })

  it('lagrer flate illustrasjoner tapsfritt', async () => {
    const { result } = await optimized(await drawn(800, 600, diagram))
    expect(await pixelAt(result.bytes, 41, 1)).toEqual([200, 30, 30, 255])
    expect(await pixelAt(result.bytes, 39, 1)).toEqual([255, 255, 255, 255])
  })

  it('beholder gjennomsiktighet', async () => {
    const { result } = await optimized(await drawn(400, 300, (x, y) => (x < 200 ? [0, 0, 0, 0] : photo(x, y))))
    expect((await pixelAt(result.bytes, 20, 150))[3]).toBe(0)
    expect((await pixelAt(result.bytes, 380, 150))[3]).toBe(255)
  })

  it('forminsker bare det som er større enn en hel slide trenger, og aldri oppover', async () => {
    const big = await optimized(await drawn(4800, 2700, diagram))
    expect(big.result).toMatchObject({ width: 3200, height: 1800 })
    const small = await optimized(await drawn(300, 200, photo))
    expect(small.result).toMatchObject({ width: 300, height: 200 })
  })

  it('komprimerer ikke et bilde som alt er komprimert med tap, på nytt', async () => {
    const { result, file } = await optimized(await drawn(600, 400, photo, 'jpeg'))
    expect(result.mimeType).toBe('image/jpeg')
    expect(await pixelAt(result.bytes, 100, 100)).toEqual(await pixelAt(file.bytes, 100, 100))
  })

  it('snur bildet slik filen sier det skal vises', async () => {
    const bytes = jpegWithExifOrientation(6)
    const { width, height } = fileOf(bytes)
    const result = await sharpRasterProcess(whole(bytes, { lossySource: true }))
    expect(result).toMatchObject({ width, height })
    expect(await sharp(result.bytes).metadata()).toMatchObject({ width, height })
    expect((await sharp(result.bytes).metadata()).orientation).toBeUndefined()
  })

  it('regner en annen fargeprofil om til den skjermen bruker', async () => {
    const plain = await drawn(40, 40, () => [200, 60, 60, 255])
    const wide = new Uint8Array(await sharp(plain).withIccProfile('p3').png().toBuffer())
    const result = await sharpRasterProcess(whole(wide))
    const [red, green, blue] = await pixelAt(result.bytes, 10, 10)
    expect(Math.abs(red - 200)).toBeLessThanOrEqual(2)
    expect(Math.abs(green - 60)).toBeLessThanOrEqual(3)
    expect(Math.abs(blue - 60)).toBeLessThanOrEqual(3)
    expect((await sharp(result.bytes).metadata()).icc).toBeUndefined()
  })

  it('tegner gråtoner og utsnitt riktig', async () => {
    const grey = new Uint8Array(
      await sharp(Buffer.from([10, 200, 10, 200]), { raw: { width: 2, height: 2, channels: 1 } }).png().toBuffer(),
    )
    const result = await sharpRasterProcess(
      whole(grey, { source: { x: 1, y: 0, width: 1, height: 2 }, target: { width: 1, height: 2 } }),
    )
    expect(await pixelAt(result.bytes, 0, 1)).toEqual([200, 200, 200, 255])
  })

  it('sier fra om en fil som ikke lar seg lese', async () => {
    const job = whole(await drawn(400, 400, photo))
    await expect(sharpRasterProcess({ ...job, bytes: job.bytes.slice(0, 20_000) })).rejects.toThrow(UnreadableImageError)
  })

  it('pakker ikke ut et bilde som er større enn serveren tåler', async () => {
    const job = whole(await drawn(10, 10, diagram))
    await expect(sharpRasterProcess({ ...job, natural: { width: 20_000, height: 20_000 } })).rejects.toThrow(/for stort/)
  })
})
