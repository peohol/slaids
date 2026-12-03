/**
 * Det mesh-editorens lerreter har felles (§ 14.2): bredden de har å gå på, og
 * tegningen av et stillbilde med appens ene WebGL-kontekst (`paintMeshFrame`)
 * i skjermens pikseltetthet, innenfor en øvre grense.
 */

import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import type { MeshFrame } from '../../../domain/mesh'
import { paintMeshFrame } from '../../mesh/rasterBackend'

/** Øvre grense for et lerrets piksler: rikelig for en dialog, også med høy pikseltetthet. */
const MAX_CANVAS_PIXELS = 2400 * 1600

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

/** Tegn `frame` på lerretet i `width` × `height` CSS-piksler – på nytt ved hver endring, også under et drag. */
export function usePaintedFrame(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  frame: MeshFrame,
  width: number,
  height: number,
): void {
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width <= 0 || height <= 0) return
    const density = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1
    const scale = Math.min(density, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    paintMeshFrame(canvas, frame)
  }, [canvasRef, frame, width, height])
}
