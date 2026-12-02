/**
 * Tegning i nettleseren: WebGL 2 når det finnes, ellers programvaretegneren
 * (lavere oppløsning, skalert opp – gradienter tåler det godt). Og PNG-eksport
 * i valgfri oppløsning.
 */

import type { MeshFrame } from '../../domain/mesh/animation'
import type { TargetGamut } from '../../domain/mesh/color'
import { RENDER_SEGMENTS, tessellate } from '../../domain/mesh/geometry'
import { renderSoftware, tileRegions } from '../../domain/mesh/software'
import { WebGLMeshRenderer } from './webgl'

export interface CanvasRenderer {
  readonly kind: 'webgl' | 'software'
  readonly gamut: TargetGamut
  render(frame: MeshFrame): void
  /** `releaseContext: false` når lerretets tapte kontekst nettopp er gjenopprettet. */
  dispose(releaseContext?: boolean): void
}

/** Display P3 når skjermen kan vise det; ellers sRGB. */
export function preferredGamut(): TargetGamut {
  return typeof matchMedia === 'function' && matchMedia('(color-gamut: p3)').matches ? 'display-p3' : 'srgb'
}

/** Største side programvaretegneren tegner i; bildet skaleres opp derfra. */
const SOFTWARE_MAX_SIDE = 480

class SoftwareCanvasRenderer implements CanvasRenderer {
  readonly kind = 'software'
  readonly gamut = 'srgb'
  private readonly buffer = document.createElement('canvas')
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ctx: CanvasRenderingContext2D,
  ) {}

  render(frame: MeshFrame): void {
    const { width, height } = this.canvas
    if (width === 0 || height === 0) return
    const scale = Math.min(1, SOFTWARE_MAX_SIDE / Math.max(width, height))
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    this.buffer.width = w
    this.buffer.height = h
    // Samme oppdeling som gyldighetskontrollen, så garantien mot folder gjelder også her.
    const { pixels } = renderSoftware(frame, w, h, { dither: true })
    this.buffer.getContext('2d')?.putImageData(new ImageData(pixels, w, h), 0, 0)
    const ctx = this.ctx
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(this.buffer, 0, 0, width, height)
  }

  dispose(): void {}
}

class WebGLCanvasRenderer implements CanvasRenderer {
  readonly kind = 'webgl'
  constructor(private readonly inner: WebGLMeshRenderer) {}
  get gamut() {
    return this.inner.gamut
  }
  render(frame: MeshFrame): void {
    this.inner.render(frame)
  }
  dispose(releaseContext = true): void {
    this.inner.dispose(releaseContext)
  }
}

/**
 * WebGL 2 når det går, ellers programvaretegning. Gir `null` når lerretet ikke
 * kan brukes til reserven: har det først fått en WebGL-kontekst (og noe feilet
 * etterpå), kan det ikke få en 2D-kontekst. Da trengs et nytt lerret med
 * `software: true`.
 */
export function createCanvasRenderer(
  canvas: HTMLCanvasElement,
  options: { gamut?: TargetGamut; software?: boolean } = {},
): CanvasRenderer | null {
  if (!options.software) {
    try {
      return new WebGLCanvasRenderer(new WebGLMeshRenderer(canvas, { gamut: options.gamut ?? preferredGamut() }))
    } catch (error) {
      console.warn('Bruker programvaretegning:', error)
    }
  }
  const ctx = canvas.getContext('2d')
  return ctx ? new SoftwareCanvasRenderer(canvas, ctx) : null
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Kunne ikke lage PNG.'))), 'image/png'))
}

/** Største PNG-bilde i piksler (8192 × 8192). Større bilder får ikke plass i nettleserens minne. */
export const MAX_PNG_PIXELS = 8192 * 8192
/** Flisstørrelse ved eksport: holder minnebruken lav uansett bildestørrelse. */
const EXPORT_TILE = 2048

/**
 * Bildet som PNG i sRGB (som alle programmer forstår), i valgfri oppløsning.
 * Bildet tegnes flis for flis, med GPU-en når den finnes, ellers med
 * programvaretegneren, og settes sammen i ett lerret.
 */
export async function exportPng(frame: MeshFrame, width: number, height: number): Promise<Blob> {
  if (width * height > MAX_PNG_PIXELS) throw new Error('Bildet er for stort.')
  const output = document.createElement('canvas')
  output.width = width
  output.height = height
  const ctx = output.getContext('2d')
  if (!ctx) throw new Error('Kunne ikke lage bildet.')
  const tileCanvas = document.createElement('canvas')
  let gpu: WebGLMeshRenderer | null = null
  try {
    gpu = new WebGLMeshRenderer(tileCanvas, { gamut: 'srgb', preserveDrawingBuffer: true })
  } catch (error) {
    console.warn('PNG via programvaretegning:', error)
  }
  try {
    const tess = tessellate(frame, frame.positions, frame.handles, RENDER_SEGMENTS)
    const image = { width, height }
    for (const area of tileRegions(width, height, Math.min(EXPORT_TILE, gpu?.maxSize ?? EXPORT_TILE))) {
      if (gpu && !gpu.isContextLost) {
        tileCanvas.width = area.width
        tileCanvas.height = area.height
        gpu.render(frame, { tessellation: tess, region: { image, area } })
        ctx.drawImage(tileCanvas, area.x, area.y)
      } else {
        const { pixels } = renderSoftware(frame, width, height, { dither: true, region: area })
        ctx.putImageData(new ImageData(pixels, area.width, area.height), area.x, area.y)
      }
    }
  } finally {
    gpu?.dispose()
  }
  return canvasToBlob(output)
}
