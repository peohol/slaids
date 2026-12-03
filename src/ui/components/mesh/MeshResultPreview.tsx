/**
 * Fyllet slik det faktisk blir på objektet (§ 14.2): objektets proporsjoner,
 * og gradientflaten i sine egne, beskåret som `fillCss` gjør det (`cover`,
 * sentrert – `visible` er utsnittet). Vises når arbeidsflaten i editoren er
 * strukket for å kunne redigeres, så det som blir fyllet, likevel synes –
 * live, også under et drag.
 *
 * Lerretet har objektets størrelse, og bare utsnittet tegnes: ved svært
 * avlange proporsjoner er hele flaten mange ganger større enn det som synes.
 */

import { useRef } from 'react'
import type { MeshFrame } from '../../../domain/mesh'
import { useAvailableWidth, usePaintedFrame } from './meshCanvas'

export interface MeshResultPreviewProps {
  frame: MeshFrame
  /** Bredde/høyde for objektet. */
  objectAspect: number
  /** Utsnittet av gradientflaten som synes på objektet, i brøker av flaten. */
  visible: { x: number; y: number; width: number; height: number }
  /** Høyeste høyde forhåndsvisningen får, i CSS-piksler. */
  maxHeight: number
}

export function MeshResultPreview({ frame, objectAspect, visible, maxHeight }: MeshResultPreviewProps) {
  const areaRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const available = useAvailableWidth(areaRef)
  const width = Math.max(0, Math.min(available, maxHeight * objectAspect))
  const height = width / objectAspect
  usePaintedFrame(canvasRef, frame, width, height, visible)

  return (
    <div className="mesh-result" ref={areaRef} data-testid="mesh-result">
      <div
        className="mesh-result__object"
        style={{ width, height: Math.max(1, height) }}
        role="img"
        aria-label="Fyllet slik det blir"
      >
        <canvas ref={canvasRef} className="mesh-result__canvas" />
      </div>
    </div>
  )
}
