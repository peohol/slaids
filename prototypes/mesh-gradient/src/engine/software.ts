/**
 * Programvaretegner: gradienten som RGBA-piksler uten GPU.
 *
 * Brukes når WebGL 2 mangler (også ved PNG-eksport, flis for flis), og i
 * testene, som kan kontrollere at hver piksel blir dekket. Den gjør det samme
 * som skyggeleggeren: trekantnettet rastreres, (U, V) interpoleres i hver
 * trekant, og fargen beregnes per piksel fra rutenettet.
 */

import type { TargetGamut } from './color'
import type { MeshFrame } from './animation'
import { RENDER_SEGMENTS, tessellate } from './geometry'
import { buildColorGrid, sampleColor, shadeOklab } from './shading'

/** Et rektangulært utsnitt av bildet, i piksler. */
export interface ImageRegion {
  x: number
  y: number
  width: number
  height: number
}

/** Deler et bilde i fliser på høyst `tile × tile` piksler, rad for rad. */
export function tileRegions(width: number, height: number, tile: number): ImageRegion[] {
  const size = Math.max(1, Math.floor(tile))
  const tiles: ImageRegion[] = []
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      tiles.push({ x, y, width: Math.min(size, width - x), height: Math.min(size, height - y) })
    }
  }
  return tiles
}

export interface SoftwareRenderOptions {
  gamut?: TargetGamut
  /** Triangulær dithering mot synlige trappetrinn i 8 bit. Av i testene. */
  dither?: boolean
  segments?: number
  /** Tegn bare dette utsnittet av bildet (standard: hele). Minnebruken følger utsnittet. */
  region?: ImageRegion
}

/** Deterministisk «støy» i [0, 1) per piksel, samme mønster hver gang. */
function pixelHash(x: number, y: number, k: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(k, 0x9e3779b9)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

/**
 * Tegner bildet (`width × height`) til RGBA-piksler, eventuelt bare et utsnitt
 * av det. Returnerer også hvor mange piksler ingen trekant dekket (skal alltid
 * være 0 for en gyldig gradient).
 */
export function renderSoftware(frame: MeshFrame, width: number, height: number, options: SoftwareRenderOptions = {}) {
  const gamut = options.gamut ?? 'srgb'
  const tess = tessellate(frame, frame.positions, frame.handles, options.segments ?? RENDER_SEGMENTS)
  const colors = buildColorGrid(frame.rows, frame.cols, frame.colors)
  const region = options.region ?? { x: 0, y: 0, width, height }
  const rw = region.width
  const rh = region.height
  const U = new Float32Array(rw * rh).fill(Number.NaN)
  const V = new Float32Array(rw * rh)
  const { positions: p, params: q, indices } = tess
  for (let k = 0; k < indices.length; k += 3) {
    const a = indices[k]
    const b = indices[k + 1]
    const c = indices[k + 2]
    const ax = p[a * 2] * width
    const ay = p[a * 2 + 1] * height
    const bx = p[b * 2] * width
    const by = p[b * 2 + 1] * height
    const cx = p[c * 2] * width
    const cy = p[c * 2 + 1] * height
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (area === 0) continue
    const minX = Math.max(region.x, Math.floor(Math.min(ax, bx, cx)))
    const maxX = Math.min(region.x + rw - 1, Math.ceil(Math.max(ax, bx, cx)))
    const minY = Math.max(region.y, Math.floor(Math.min(ay, by, cy)))
    const maxY = Math.min(region.y + rh - 1, Math.ceil(Math.max(ay, by, cy)))
    // Toleranse så en pikselsentrum nøyaktig på en felles kant ikke faller mellom.
    const eps = -1e-7 * Math.abs(area)
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * Math.sign(area)
        const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * Math.sign(area)
        const w2 = ((ax - px) * (by - py) - (ay - py) * (bx - px)) * Math.sign(area)
        if (w0 < eps || w1 < eps || w2 < eps) continue
        const s = Math.abs(area)
        const i = (y - region.y) * rw + (x - region.x)
        U[i] = (w0 * q[a * 2] + w1 * q[b * 2] + w2 * q[c * 2]) / s
        V[i] = (w0 * q[a * 2 + 1] + w1 * q[b * 2 + 1] + w2 * q[c * 2 + 1]) / s
      }
    }
  }
  const pixels = new Uint8ClampedArray(rw * rh * 4)
  let uncovered = 0
  for (let i = 0; i < rw * rh; i++) {
    if (Number.isNaN(U[i])) {
      uncovered++
      continue
    }
    const rgb = shadeOklab(sampleColor(colors, U[i], V[i], frame.interpolation), gamut)
    // Absolutte koordinater, så ditheringen ikke får skjøter mellom utsnitt.
    const x = region.x + (i % rw)
    const y = region.y + Math.floor(i / rw)
    for (let ch = 0; ch < 3; ch++) {
      const noise = options.dither ? pixelHash(x, y, ch) + pixelHash(x, y, ch + 3) - 1 : 0
      pixels[i * 4 + ch] = Math.round(rgb[ch] * 255 + noise)
    }
    pixels[i * 4 + 3] = 255
  }
  return { pixels, uncovered }
}
