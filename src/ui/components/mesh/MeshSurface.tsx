/**
 * Lerretet i mesh-editoren (§ 14.2, etappe 2): gradientflaten i sine egne
 * proporsjoner, tegnet live med appens ene WebGL-kontekst (`paintMeshFrame`),
 * og rutenettet med punktene og håndtakene oppå (`MeshOverlay`).
 *
 * Har gradienten egne proporsjoner, beskjæres den på objektet (`cover`).
 * Hele flaten kan fortsatt redigeres, men det som faller utenfor, dempes, og
 * en stiplet ramme viser utsnittet som faktisk blir fyllet (`visible`).
 *
 * Det som vises, er det samme stillbildet fyllet får overalt ellers – samme
 * tegning, samme farger –, også mens et punkt dras. Et drag går gjennom
 * eierens `begin` (`useGradientDrag`), så hele draget er ett angresteg og
 * Escape legger det tilbake. Med tastaturet flyttes det valgte punktet med
 * piltastene (Shift: ti ganger så langt, Alt: en tidel).
 */

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { oklchToHex } from '../../../domain/mesh'
import { meshStillFrame, type MeshFill } from '../../../domain/meshFill'
import { MESH_NUDGE, moveMeshNode, nudgeMeshNode, setMeshHandleEnd } from '../../../domain/meshEdit'
import { GRIP_MARGIN } from '../../mesh/handleGrip'
import { MeshOverlay, type MeshOverlayView } from '../../mesh/MeshOverlay'
import { paintMeshFrame } from '../../mesh/rasterBackend'
import { arrowStep, type BeginDrag } from '../gradient/useGradientDrag'

/** Øvre grense for lerretets piksler: rikelig for en dialog, også med høy pikseltetthet. */
const MAX_CANVAS_PIXELS = 2400 * 1600

export interface MeshSurfaceProps {
  /** Det som vises: utkastet under et drag, ellers fyllet. */
  shown: MeshFill
  /** Det endringene regnes fra (fyllet slik eieren sist ga det). */
  value: MeshFill
  /** Bredde/høyde for det som fylles: flaten har de proporsjonene når fyllet følger objektet. */
  objectAspect: number
  /** Høyeste høyde flaten får, i CSS-piksler. */
  maxHeight: number
  /** Utsnittet av flaten som synes på objektet, i brøker av flaten (`visibleSurfaceRegion`). */
  visible: { x: number; y: number; width: number; height: number }
  view: MeshOverlayView
  selected: number | null
  onSelect: (index: number | null) => void
  onDrag: BeginDrag<MeshFill>
  onCommit: (fill: MeshFill) => void
  label: string
}

export function MeshSurface({
  shown,
  value,
  objectAspect,
  maxHeight,
  visible,
  view,
  selected,
  onSelect,
  onDrag,
  onCommit,
  label,
}: MeshSurfaceProps) {
  const areaRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [available, setAvailable] = useState(0)

  useLayoutEffect(() => {
    const area = areaRef.current
    if (!area) return
    const measure = () => setAvailable(Math.max(0, Math.floor(area.clientWidth - 2 * GRIP_MARGIN)))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    return () => observer.disconnect()
  }, [])

  const aspect = shown.aspectRatio ?? objectAspect
  const width = Math.max(0, Math.floor(Math.min(available, maxHeight * aspect)))
  const height = Math.max(0, Math.floor(width / aspect))
  const frame = meshStillFrame(shown)

  // Hver endring – også hvert trinn i et drag – tegnes med en gang.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width === 0 || height === 0) return
    const density = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1
    const scale = Math.min(density, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)))
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    paintMeshFrame(canvas, frame)
  }, [frame, width, height])

  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (selected === null) return
    const step = arrowStep(event, MESH_NUDGE)
    if (step === null) return
    event.preventDefault()
    const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
    // Opp er oppover på skjermen: mot mindre y.
    onCommit(nudgeMeshNode(value, selected, horizontal ? step : 0, horizontal ? 0 : -step))
  }

  return (
    <div className="mesh-surface" ref={areaRef} style={{ padding: GRIP_MARGIN }}>
      <div
        className="mesh-surface__stage"
        style={{ width, height }}
        tabIndex={0}
        role="group"
        aria-label={
          selected === null
            ? `${label}. Velg et punkt for å flytte det.`
            : `${label}. Punkt ${selected + 1} er valgt; piltastene flytter det.`
        }
        onKeyDown={keyDown}
        data-testid="mesh-surface"
      >
        <canvas ref={canvasRef} className="mesh-surface__canvas" />
        {width > 0 && <CropShade width={width} height={height} visible={visible} />}
        {width > 0 && (
          <MeshOverlay
            mesh={shown.mesh}
            frame={frame}
            width={width}
            height={height}
            view={view}
            selected={selected}
            animated={shown.animation !== null}
            paint={oklchToHex}
            onPress={(event, target, toUnit) => {
              if (!target) {
                onSelect(null)
                return
              }
              const start = toUnit(event.clientX, event.clientY)
              if (target.kind === 'node') {
                onSelect(target.index)
                const node = value.mesh.nodes[target.index].position
                const offset = { x: node.x - start.x, y: node.y - start.y }
                onDrag(event, (base, pointer) => {
                  const p = toUnit(pointer.x, pointer.y)
                  return moveMeshNode(base, target.index, { x: p.x + offset.x, y: p.y + offset.y })
                })
                return
              }
              if (selected === null) return
              const { axis, sign, end } = target.grip.item
              const offset = { x: end.x - start.x, y: end.y - start.y }
              onDrag(event, (base, pointer) => {
                const p = toUnit(pointer.x, pointer.y)
                return setMeshHandleEnd(base, selected, axis, sign, { x: p.x + offset.x, y: p.y + offset.y })
              })
            }}
          />
        )}
      </div>
    </div>
  )
}

/** Det som beskjæres bort, dempet, og en stiplet ramme rundt det som synes. Ingenting når alt synes. */
function CropShade({ width, height, visible }: { width: number; height: number; visible: MeshSurfaceProps['visible'] }) {
  if (visible.width >= 1 && visible.height >= 1) return null
  const x = visible.x * width
  const y = visible.y * height
  const w = visible.width * width
  const h = visible.height * height
  return (
    <svg
      className="mesh-surface__crop"
      width={width}
      height={height}
      aria-hidden="true"
      data-testid="mesh-crop"
      data-x={x.toFixed(1)}
      data-y={y.toFixed(1)}
      data-width={w.toFixed(1)}
      data-height={h.toFixed(1)}
    >
      <path className="mesh-surface__crop-shade" fillRule="evenodd" d={`M0 0H${width}V${height}H0Z M${x} ${y}h${w}v${h}h${-w}Z`} />
      <rect className="mesh-surface__crop-edge" x={x} y={y} width={w} height={h} />
    </svg>
  )
}
