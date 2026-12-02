/**
 * Tegning i nettleseren: WebGL 2 når det finnes, ellers programvaretegneren
 * (lavere oppløsning, skalert opp – gradienter tåler det godt). Og PNG-eksport
 * i valgfri oppløsning.
 */

import type { MeshFrame } from '../engine/animation'
import type { TargetGamut } from '../engine/color'
import { renderSoftware } from '../engine/software'
import { WebGLMeshRenderer } from './webgl'

export interface CanvasRenderer {
  readonly kind: 'webgl' | 'software'
  readonly gamut: TargetGamut
  render(frame: MeshFrame): void
  dispose(): void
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
  constructor(private readonly canvas: HTMLCanvasElement) {}

  render(frame: MeshFrame): void {
    const { width, height } = this.canvas
    if (width === 0 || height === 0) return
    const scale = Math.min(1, SOFTWARE_MAX_SIDE / Math.max(width, height))
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    this.buffer.width = w
    this.buffer.height = h
    const { pixels } = renderSoftware(frame, w, h, { dither: true, segments: 16 })
    this.buffer.getContext('2d')!.putImageData(new ImageData(pixels, w, h), 0, 0)
    const ctx = this.canvas.getContext('2d')!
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
  dispose(): void {
    this.inner.dispose()
  }
}

export function createCanvasRenderer(canvas: HTMLCanvasElement, gamut: TargetGamut = preferredGamut()): CanvasRenderer {
  try {
    return new WebGLCanvasRenderer(new WebGLMeshRenderer(canvas, { gamut }))
  } catch (error) {
    console.warn('Bruker programvaretegning:', error)
    return new SoftwareCanvasRenderer(canvas)
  }
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Kunne ikke lage PNG.'))), 'image/png'))
}

/**
 * Bildet som PNG i sRGB (som alle programmer forstår), i valgfri oppløsning.
 * Bruker GPU-en når størrelsen tillater det, ellers programvaretegneren i full
 * oppløsning.
 */
export async function exportPng(frame: MeshFrame, width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  let renderer: WebGLMeshRenderer | null = null
  try {
    renderer = new WebGLMeshRenderer(canvas, { gamut: 'srgb', preserveDrawingBuffer: true })
    if (width <= renderer.maxSize && height <= renderer.maxSize) {
      renderer.render(frame)
      return await canvasToBlob(canvas)
    }
  } catch (error) {
    console.warn('PNG via programvaretegning:', error)
  } finally {
    renderer?.dispose()
  }
  const fallback = document.createElement('canvas')
  fallback.width = width
  fallback.height = height
  const { pixels } = renderSoftware(frame, width, height, { dither: true })
  fallback.getContext('2d')!.putImageData(new ImageData(pixels, width, height), 0, 0)
  return canvasToBlob(fallback)
}
