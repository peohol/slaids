/**
 * Stillbildene av mesh-gradientene tegnet med GPU-en (§ 14.2).
 *
 * Hele appen deler én WebGL 2-kontekst på ett lerret utenfor dokumentet: hver
 * ulik definisjon tegnes én gang, leses ut og hurtiglagres som bilde
 * (`domain/meshRaster.ts`), så antallet fyll på skjermen aldri gir flere
 * kontekster eller tegninger. Uten WebGL 2, eller når konteksten går tapt for
 * ofte, tegner motorens programvaretegner i lavere oppløsning.
 */

import {
  MESH_RASTER_SIDE,
  MESH_SOFTWARE_SIDE,
  softwareRasterBackend,
  type MeshRasterBackend,
} from '../../domain/meshRaster'
import type { MeshFrame } from '../../domain/mesh/animation'
import { WebGLMeshRenderer } from './webgl'

/** Hvor mange ganger en tapt kontekst lages på nytt før programvaretegneren tar over for godt. */
const MAX_CONTEXT_LOSSES = 3

export function webglRasterBackend(): MeshRasterBackend {
  let renderer: WebGLMeshRenderer | null = null
  let canvas: HTMLCanvasElement | null = null
  let losses = 0
  let unavailable = typeof document === 'undefined'
  const software = softwareRasterBackend(MESH_SOFTWARE_SIDE)

  const ensure = (): WebGLMeshRenderer | null => {
    if (unavailable) return null
    if (renderer && !renderer.isContextLost) return renderer
    if (renderer) {
      // Konteksten er tapt (GPU-en ble nullstilt, eller nettleseren tok den).
      renderer = null
      losses += 1
      if (losses > MAX_CONTEXT_LOSSES) unavailable = true
      if (unavailable) return null
    }
    try {
      canvas = document.createElement('canvas')
      renderer = new WebGLMeshRenderer(canvas, { gamut: 'srgb', preserveDrawingBuffer: true })
      return renderer
    } catch (error) {
      console.warn('Mesh-gradientene tegnes med programvaretegneren:', error)
      unavailable = true
      return null
    }
  }

  return {
    get maxSide() {
      return ensure() ? MESH_RASTER_SIDE : software.maxSide
    },
    render(frame: MeshFrame, width: number, height: number) {
      const gpu = ensure()
      if (!gpu || !canvas) return software.render(frame, width, height)
      canvas.width = width
      canvas.height = height
      gpu.takeErrors()
      gpu.render(frame, { dither: true })
      const pixels = gpu.readPixels()
      if (gpu.isContextLost || pixels.length !== width * height * 4) throw new Error('WebGL-konteksten gikk tapt.')
      // En feil underveis betyr at pikslene ikke kan stoles på; programvaretegneren tar over.
      const errors = gpu.takeErrors()
      if (errors.length > 0) throw new Error(`WebGL-feil under tegningen: ${errors.join(', ')}.`)
      return pixels
    },
  }
}

/** Stilene i dokumentet som nevner en `blob:`-adresse, lest én gang per opprydding. */
let shownStyles: string | null = null

/**
 * Om en `blob:`-adresse vises et sted i dokumentet: i en stil eller en
 * CSS-variabel på et element (slik `fillCss` brukes overalt – sliden,
 * filmstripen, velgerne, PDF-eksportens sider). Brukes av hurtiglageret for
 * stillbildene, så en adresse aldri frigis mens noe viser den.
 */
export function shownInDocument(url: string): boolean {
  if (shownStyles === null) {
    shownStyles = [...document.querySelectorAll('[style*="blob:"]')]
      .map((element) => element.getAttribute('style') ?? '')
      .join('\n')
    // Gjelder resten av denne oppryddingen; neste leser dokumentet på nytt.
    queueMicrotask(() => (shownStyles = null))
  }
  return shownStyles.includes(url)
}
