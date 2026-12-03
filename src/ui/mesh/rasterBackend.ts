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
import { renderSoftware, type ImageRegion } from '../../domain/mesh/software'
import { WebGLMeshRenderer } from './webgl'

/** Hvor mange ganger en tapt kontekst lages på nytt før programvaretegneren tar over for godt. */
const MAX_CONTEXT_LOSSES = 3

/** Én WebGL 2-kontekst på et lerret utenfor dokumentet, laget først når den trengs. */
export interface MeshGpu {
  /** Tegneren og lerretet, eller `null` når programvaretegneren skal brukes. */
  acquire(): { gpu: WebGLMeshRenderer; canvas: HTMLCanvasElement } | null
}

export function createMeshGpu(): MeshGpu {
  let renderer: WebGLMeshRenderer | null = null
  let canvas: HTMLCanvasElement | null = null
  let losses = 0
  let unavailable = typeof document === 'undefined'
  return {
    acquire() {
      if (unavailable) return null
      if (renderer && canvas && !renderer.isContextLost) return { gpu: renderer, canvas }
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
        return { gpu: renderer, canvas }
      } catch (error) {
        console.warn('Mesh-gradientene tegnes med programvaretegneren:', error)
        unavailable = true
        return null
      }
    },
  }
}

/**
 * Appens ene kontekst: stillbildene (`webglRasterBackend`) og editorens
 * lerret (`paintMeshFrame`) tegnes med den samme.
 */
export const appMeshGpu = createMeshGpu()

export function webglRasterBackend(shared: MeshGpu = createMeshGpu()): MeshRasterBackend {
  const software = softwareRasterBackend(MESH_SOFTWARE_SIDE)
  return {
    get maxSide() {
      return shared.acquire() ? MESH_RASTER_SIDE : software.maxSide
    },
    render(frame: MeshFrame, width: number, height: number) {
      const acquired = shared.acquire()
      if (!acquired) return software.render(frame, width, height)
      const { gpu, canvas } = acquired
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

/** Lengste side programvaretegneren tegner editorens lerret i; bildet skaleres opp derfra. */
const SOFTWARE_PAINT_SIDE = 480

/** Et utsnitt av gradientflaten, i brøker av flaten. */
export interface SurfaceView {
  x: number
  y: number
  width: number
  height: number
}

const WHOLE_SURFACE: SurfaceView = { x: 0, y: 0, width: 1, height: 1 }

/**
 * Bildet av hele flaten som et lerret på `width × height` piksler viser
 * `view` av, og utsnittet i det. Bare utsnittet tegnes (`region` i begge
 * tegnerne), så et lite utsnitt av en svært avlang flate aldri gir et stort
 * lerret.
 */
export function surfaceRegion(width: number, height: number, view: SurfaceView): { image: { width: number; height: number }; area: ImageRegion } {
  const image = {
    width: Math.max(width, Math.round(width / view.width)),
    height: Math.max(height, Math.round(height / view.height)),
  }
  const area = {
    x: Math.min(image.width - width, Math.max(0, Math.round(view.x * image.width))),
    y: Math.min(image.height - height, Math.max(0, Math.round(view.y * image.height))),
    width,
    height,
  }
  return { image, area }
}

/**
 * Tegn bildet i størrelsen `size` med den delte konteksten og kopier det,
 * skalert, til hvert lerret. Gir lerretene som faktisk fikk bildet – et
 * lerret uten 2D-kontekst får det ikke –, eller `null` når GPU-en ikke kan:
 * ingen WebGL 2, bildet er større enn GPU-en tåler, tegnebufferen ble mindre
 * enn det ble bedt om, eller tegningen feilet.
 */
function paintWithGpu(
  targets: readonly HTMLCanvasElement[],
  { width, height }: { width: number; height: number },
  frame: MeshFrame,
  view: SurfaceView,
  shared: MeshGpu,
): HTMLCanvasElement[] | null {
  const acquired = shared.acquire()
  if (!acquired) return null
  const { gpu, canvas } = acquired
  try {
    if (Math.max(width, height) > gpu.maxSize) return null
    canvas.width = width
    canvas.height = height
    const buffer = gpu.drawingBufferSize
    if (buffer.width !== width || buffer.height !== height) return null
    gpu.takeErrors()
    gpu.render(frame, { dither: true, region: surfaceRegion(width, height, view) })
    if (gpu.isContextLost || gpu.takeErrors().length > 0) return null
    const painted: HTMLCanvasElement[] = []
    for (const target of targets) {
      const context = target.getContext('2d')
      if (!context) continue
      context.clearRect(0, 0, target.width, target.height)
      if (target.width === width && target.height === height) context.drawImage(canvas, 0, 0)
      else {
        context.imageSmoothingEnabled = true
        context.imageSmoothingQuality = 'high'
        context.drawImage(canvas, 0, 0, target.width, target.height)
      }
      painted.push(target)
    }
    return painted
  } catch (error) {
    console.warn('Mesh-gradienten kunne ikke tegnes med GPU-en:', error)
    return null
  }
}

/**
 * Et bilde av en animert gradient på flere lerreter (animatoren, § 14.2
 * etappe 3): tegnet én gang i størrelsen `size` med den delte konteksten og
 * kopiert, skalert, til hvert lerret i dets egen størrelse. Bare med GPU-en.
 * Gir lerretene som fikk bildet, eller `null` når GPU-en ikke kan; der
 * bildet mangler, vises stillbildet.
 */
export function paintMeshFrameOnGpu(
  targets: readonly HTMLCanvasElement[],
  size: { width: number; height: number },
  frame: MeshFrame,
  shared: MeshGpu = appMeshGpu,
): HTMLCanvasElement[] | null {
  if (targets.length === 0 || size.width === 0 || size.height === 0) return null
  return paintWithGpu(targets, size, frame, WHOLE_SURFACE, shared)
}

/**
 * Tegn et bilde av en mesh-gradient på et synlig lerret (editoren), med den
 * delte konteksten: bildet tegnes der og kopieres over, så appen aldri får
 * en kontekst til. `view` er utsnittet av flaten lerretet viser (standard:
 * hele). Uten WebGL 2, når GPU-en ikke kan gi lerretets størrelse, eller hvis
 * tegningen feiler, tegner programvaretegneren i lavere oppløsning. Samme
 * tegning, samme farger og dithering som stillbildet som lagres.
 */
export function paintMeshFrame(
  target: HTMLCanvasElement,
  frame: MeshFrame,
  view: SurfaceView = WHOLE_SURFACE,
  shared: MeshGpu = appMeshGpu,
): void {
  const { width, height } = target
  const context = target.getContext('2d')
  if (!context || width === 0 || height === 0) return
  if (paintWithGpu([target], target, frame, view, shared)?.length) return
  const scale = Math.min(1, SOFTWARE_PAINT_SIDE / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const { image, area } = surfaceRegion(w, h, view)
  const { pixels } = renderSoftware(frame, image.width, image.height, { dither: true, region: area })
  const buffer = document.createElement('canvas')
  buffer.width = w
  buffer.height = h
  buffer.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels), w, h), 0, 0)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(buffer, 0, 0, width, height)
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
