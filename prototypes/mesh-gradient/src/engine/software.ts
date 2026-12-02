/**
 * Programvaretegner: gradienten som RGBA-piksler uten GPU.
 *
 * Brukes når WebGL 2 mangler, ved PNG-eksport større enn GPU-en tillater, og i
 * testene, som kan kontrollere at hver piksel blir dekket. Den gjør det samme
 * som skyggeleggeren: trekantnettet rastreres, (U, V) interpoleres i hver
 * trekant, og fargen beregnes per piksel fra rutenettet.
 */

import type { TargetGamut } from './color'
import type { MeshFrame } from './animation'
import { RENDER_SEGMENTS, tessellate } from './geometry'
import { buildColorGrid, sampleColor, shadeOklab } from './shading'

export interface SoftwareRenderOptions {
  gamut?: TargetGamut
  /** Triangulær dithering mot synlige trappetrinn i 8 bit. Av i testene. */
  dither?: boolean
  segments?: number
}

/** Deterministisk «støy» i [0, 1) per piksel, samme mønster hver gang. */
function pixelHash(x: number, y: number, k: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(k, 0x9e3779b9)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

/**
 * Tegner bildet til `width × height` RGBA-piksler. Returnerer også hvor mange
 * piksler ingen trekant dekket (skal alltid være 0 for en gyldig gradient).
 */
export function renderSoftware(frame: MeshFrame, width: number, height: number, options: SoftwareRenderOptions = {}) {
  const gamut = options.gamut ?? 'srgb'
  const tess = tessellate(frame, frame.positions, frame.handles, options.segments ?? RENDER_SEGMENTS)
  const colors = buildColorGrid(frame.rows, frame.cols, frame.colors)
  const U = new Float32Array(width * height).fill(Number.NaN)
  const V = new Float32Array(width * height)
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
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
    const maxX = Math.min(width - 1, Math.ceil(Math.max(ax, bx, cx)))
    const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)))
    const maxY = Math.min(height - 1, Math.ceil(Math.max(ay, by, cy)))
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
        const i = y * width + x
        U[i] = (w0 * q[a * 2] + w1 * q[b * 2] + w2 * q[c * 2]) / s
        V[i] = (w0 * q[a * 2 + 1] + w1 * q[b * 2 + 1] + w2 * q[c * 2 + 1]) / s
      }
    }
  }
  const pixels = new Uint8ClampedArray(width * height * 4)
  let uncovered = 0
  for (let i = 0; i < width * height; i++) {
    if (Number.isNaN(U[i])) {
      uncovered++
      continue
    }
    const rgb = shadeOklab(sampleColor(colors, U[i], V[i], frame.interpolation), gamut)
    const x = i % width
    const y = (i - x) / width
    for (let ch = 0; ch < 3; ch++) {
      const noise = options.dither ? pixelHash(x, y, ch) + pixelHash(x, y, ch + 3) - 1 : 0
      pixels[i * 4 + ch] = Math.round(rgb[ch] * 255 + noise)
    }
    pixels[i * 4 + 3] = 255
  }
  return { pixels, uncovered }
}
