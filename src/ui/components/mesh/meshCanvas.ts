/**
 * Det mesh-editorens lerreter har felles (§ 14.2): bredden de har å gå på, og
 * tegningen av et stillbilde – eller et utsnitt av det – med appens ene
 * WebGL-kontekst (`paintMeshFrame`) i skjermens pikseltetthet, innenfor en
 * øvre grense for både arealet og den lengste siden.
 */

import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import type { MeshFrame } from '../../../domain/mesh'
import { paintMeshFrame, type SurfaceView } from '../../mesh/rasterBackend'

/** Øvre grense for et lerrets piksler: rikelig for en dialog, også med høy pikseltetthet. */
const MAX_CANVAS_PIXELS = 2400 * 1600
/** Øvre grense for et lerrets lengste side, godt innenfor nettlesernes og GPU-enes grenser. */
const MAX_CANVAS_SIDE = 2400

/** Lerretets størrelse i piksler for `width × height` CSS-piksler: skjermens pikseltetthet, innenfor grensene. */
export function canvasPixels(width: number, height: number, density: number): { width: number; height: number } {
  const scale = Math.min(density, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)), MAX_CANVAS_SIDE / Math.max(width, height))
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) }
}

/** Bredden elementet har innenfor seg, minus `inset` på hver side, og fulgt når den endres. */
export function useAvailableWidth(ref: RefObject<HTMLElement | null>, inset = 0): number {
  const [available, setAvailable] = useState(0)
  useLayoutEffect(() => {
    const area = ref.current
    if (!area) return
    const measure = () => setAvailable(Math.max(0, Math.floor(area.clientWidth - 2 * inset)))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    return () => observer.disconnect()
  }, [ref, inset])
  return available
}

/**
 * Tegn `frame` på lerretet i `width` × `height` CSS-piksler – på nytt ved hver
 * endring, også under et drag. `view` er utsnittet av flaten lerretet viser
 * (standard: hele); bare det tegnes.
 */
export function usePaintedFrame(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  frame: MeshFrame,
  width: number,
  height: number,
  view?: SurfaceView,
): void {
  const { x, y, width: viewWidth, height: viewHeight } = view ?? WHOLE
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width <= 0 || height <= 0) return
    const size = canvasPixels(width, height, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1)
    canvas.width = size.width
    canvas.height = size.height
    paintMeshFrame(canvas, frame, { x, y, width: viewWidth, height: viewHeight })
  }, [canvasRef, frame, width, height, x, y, viewWidth, viewHeight])
}

const WHOLE: SurfaceView = { x: 0, y: 0, width: 1, height: 1 }
