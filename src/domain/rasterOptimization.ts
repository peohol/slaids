/**
 * Én rasterfil gjennom optimaliseringen, uansett hvor pikslene behandles.
 *
 * `imageOptimization.ts` sier hvor stor en fil må være og hvilke formater som
 * er lov. Denne modulen setter det sammen for én fil: når den kan tegnes på
 * nytt, når den bare kan få fjernet metadata, og når den skal stå som den er.
 * Selve dekodingen og kodingen er en `RasterProcess` den får utenfra – lerretet
 * i nettleseren (`state/imagePipeline.ts`) og sharp på serveren
 * (`server/files/raster.ts`) – så de to veiene inn i lageret følger de samme
 * reglene.
 */

import { acceptAsset } from './assetIngress'
import type { Size } from './geometry'
import { rasterFacts, stripRasterMetadata } from './imageMetadata'
import {
  isPhotographic,
  isWorthKeeping,
  type PictureTraits,
  type PixelSample,
  type RasterPlan,
} from './imageOptimization'
import type { Rect } from './types'

/** One file, and what to draw of it. */
export interface RasterJob {
  bytes: Uint8Array
  mimeType: string
  /** The size the document believes the file is — the plan's coordinate space. */
  natural: Size
  /** The part to keep, in `natural` pixels. Fractional where the frame is. */
  source: Rect
  /** The size to draw it at. Never larger than `source`. */
  target: Size
  /** The pixels came through a lossy codec; see `PictureTraits`. */
  lossySource: boolean
}

export interface RasterResult {
  bytes: Uint8Array
  mimeType: string
  width: number
  height: number
  /** What was read off the pixels before the container was chosen. */
  traits: PictureTraits
}

/** Dekod, tegn og kod én fil. Kaster når det ikke lar seg gjøre. */
export type RasterProcess = (job: RasterJob) => Promise<RasterResult>

/** Pikslene i filen lar seg ikke lese: filen er ødelagt, ikke bare vanskelig å gjøre mindre. */
export class UnreadableImageError extends Error {
  constructor() {
    super('Bildefilen er ødelagt og kan ikke leses.')
    this.name = 'UnreadableImageError'
  }
}

export interface RasterFile {
  bytes: Uint8Array
  mimeType: string
  width: number
  height: number
}

export type RasterOutcome =
  /** Pikslene er kodet på nytt. `recompressed`: formatet eller komprimeringen er en annen. */
  | { kind: 'redrawn'; file: RasterFile; recompressed: boolean }
  /** De samme pikslene, uten metadata. */
  | { kind: 'stripped'; file: RasterFile }
  | { kind: 'unchanged'; reason: 'animated' | 'no-gain' }

/** Filen etter `plan`, eller at den bør stå som den er. Kaster når `process` gjør det. */
export async function optimizeRaster(
  file: RasterFile,
  plan: RasterPlan,
  process: RasterProcess,
): Promise<RasterOutcome> {
  const { bytes, mimeType } = file
  const facts = rasterFacts(bytes, mimeType)
  if (facts.animated) return { kind: 'unchanged', reason: 'animated' }

  const pixelsChange = plan.crop || plan.downscale
  // A file that came through a lossy codec is only redrawn when its pixels
  // change anyway: re-encoding the same pixels lossily would cost a
  // generation of artefacts for bytes, and losslessly would gain none.
  if (pixelsChange || !facts.lossy) {
    const result = await process({
      // A copy: the processor may transfer the buffer away, and the original
      // bytes are still needed for the metadata fallback.
      bytes: bytes.slice(),
      mimeType,
      natural: { width: file.width, height: file.height },
      source: plan.source,
      target: plan.target,
      lossySource: facts.lossy,
    })
    const redrawn = validated(result.bytes)
    if (redrawn && isWorthKeeping(bytes.byteLength, redrawn.bytes.byteLength, pixelsChange)) {
      // «Compressed differently» is when the container changed, when lossy
      // pixels went through a lossy codec again, or when the same pixels were
      // re-encoded for the bytes alone.
      const recompressed = redrawn.mimeType !== mimeType || facts.lossy || !pixelsChange
      return { kind: 'redrawn', file: redrawn, recompressed }
    }
    // A crop or a downscale that came back no smaller is a result nobody
    // asked for; the metadata alone may still be worth dropping.
  }

  const clean = withoutRasterMetadata(file)
  return clean ? { kind: 'stripped', file: clean } : { kind: 'unchanged', reason: 'no-gain' }
}

/** De samme pikslene uten metadata, eller `null` når det ikke er noe å fjerne. Pakker ikke ut bildet. */
export function withoutRasterMetadata({ bytes, mimeType }: RasterFile): RasterFile | null {
  const stripped = stripRasterMetadata(bytes, mimeType)
  return stripped ? validated(stripped) : null
}

/**
 * The result, taken in at the same door every stored file passes: a complete
 * bitstream, with its size read out of it rather than out of the plan. `null`
 * when the encoder produced nothing usable.
 */
function validated(bytes: Uint8Array): RasterFile | null {
  const accepted = acceptAsset(bytes, { raster: 'bitstream' })
  if (!accepted.ok) return null
  return { bytes: accepted.value.bytes, mimeType: accepted.value.mimeType, ...accepted.value.size }
}

/* ------------------------------------------------------------------ *
 * Looking at the pixels
 * ------------------------------------------------------------------ */

/** Dekodede piksler, fire byte (RGBA) per piksel. `ImageData` er en slik. */
export interface RgbaPixels {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

/**
 * How many pixels a sample reads to decide whether a picture is a photograph.
 * Spread evenly over the picture; enough to be stable, few enough to be free.
 */
const SAMPLE_BUDGET = 50_000

/** Hva pikslene er, slik formatvalget trenger å vite det. */
export function readTraits(pixels: RgbaPixels, lossySource: boolean): PictureTraits {
  return {
    hasAlpha: hasTransparentPixel(pixels),
    photographic: isPhotographic(samplePixels(pixels)),
    lossySource,
  }
}

function hasTransparentPixel({ data }: RgbaPixels): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true
  return false
}

/**
 * The two numbers `isPhotographic` judges: how flat the picture is, and how
 * many colours it uses. Read on a grid so a large picture costs the same as a
 * small one.
 *
 * A pixel is flat when it is identical to the pixel on its right *and* the one
 * below it — the signature of a fill, a background, a run of the same colour.
 * Both neighbours, because a gradient is identical along one axis and not the
 * other, and a gradient is not flat: it is exactly the kind of area a lossy
 * codec handles well and a lossless one does not.
 */
export function samplePixels(pixels: RgbaPixels): PixelSample {
  const { width, height, data } = pixels
  const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / SAMPLE_BUDGET)))
  const colours = new Set<number>()
  let samples = 0
  let flat = 0
  const same = (a: number, b: number): boolean =>
    data[a] === data[b] &&
    data[a + 1] === data[b + 1] &&
    data[a + 2] === data[b + 2] &&
    data[a + 3] === data[b + 3]
  for (let y = 0; y + 1 < height; y += stride) {
    for (let x = 0; x + 1 < width; x += stride) {
      const at = (y * width + x) * 4
      colours.add((data[at] << 16) | (data[at + 1] << 8) | data[at + 2])
      samples += 1
      if (same(at, at + 4) && same(at, at + width * 4)) flat += 1
    }
  }
  const counted = Math.max(1, samples)
  return { flatFraction: flat / counted, distinctFraction: colours.size / counted }
}
