/**
 * Lerretet i mesh-editoren (§ 14.2, etappe 2): gradientflaten, tegnet live
 * med appens ene WebGL-kontekst (`usePaintedFrame`), og rutenettet med
 * punktene og håndtakene oppå (`MeshOverlay`). Flaten har proporsjonene
 * eieren gir (`aspect`): gradientens egne, eller – ved svært avlange
 * proporsjoner – en strukket arbeidsflate som fortsatt kan redigeres, siden
 * posisjonene er brøker av flaten.
 *
 * Har gradienten egne proporsjoner, beskjæres den på objektet (`cover`).
 * Hele flaten kan fortsatt redigeres, men det som faller utenfor, dempes, og
 * en stiplet ramme viser utsnittet som faktisk blir fyllet (`visible`).
 *
 * Det som vises, er det samme stillbildet fyllet får overalt ellers – samme
 * tegning, samme farger –, også mens et punkt dras. En animert gradient
 * tegnes der avspillingen er kommet (`frame`); punktene og rutenettet viser
 * da grunnbildet den beveger seg rundt, med punktene slik de står nå oppå. Et drag går gjennom
 * eierens `begin` (`useGradientDrag`), så hele draget er ett angresteg og
 * Escape legger det tilbake. Med tastaturet flyttes det valgte punktet med
 * piltastene (Shift: ti ganger så langt, Alt: en tidel).
 */

import { useRef, type KeyboardEvent } from 'react'
import { oklchToHex, type MeshFrame } from '../../../domain/mesh'
import type { MeshFill } from '../../../domain/meshFill'
import { MESH_NUDGE, moveMeshNode, nudgeMeshNode, setMeshHandleEnd } from '../../../domain/meshEdit'
import { GRIP_MARGIN } from '../../mesh/handleGrip'
import { MeshOverlay, type MeshOverlayView } from '../../mesh/MeshOverlay'
import { arrowStep, type BeginDrag } from '../gradient/useGradientDrag'
import { useDialogPreviewHeight } from '../Modal'
import { useAvailableWidth, usePaintedFrame } from './meshCanvas'

/**
 * Smalere enn dette blir en høy flate ikke, heller ikke i dialogens faste
 * felt, så punktene i et tett rutenett fortsatt kan treffes. En bred flate
 * har skjermens bredde å gå på og holder seg alltid innenfor feltet.
 */
const MIN_SIDE = 100

export interface MeshSurfaceProps {
  /** Det som vises: utkastet under et drag, ellers fyllet. */
  shown: MeshFill
  /** Bildet som tegnes: stillbildet, eller bildet avspillingen er kommet til. */
  frame: MeshFrame
  /** Det endringene regnes fra (fyllet slik eieren sist ga det). */
  value: MeshFill
  /** Bredde/høyde for flaten slik den vises. */
  aspect: number
  /** Høyeste høyde flaten får, i CSS-piksler; i en dialog også innenfor det faste feltet. */
  maxHeight: number
  /** Høyden det som står ved siden av flaten i dialogens faste felt, tar (visningsknappene). */
  besideSurface?: number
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
  frame,
  value,
  aspect,
  maxHeight,
  besideSurface = 0,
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
  const available = useAvailableWidth(areaRef, GRIP_MARGIN)
  // I en dialog: ikke høyere enn dialogens faste felt gir plass til (§ 44.6),
  // med gripekanten og knappene under. Unntaket er en svært smal flate på en
  // liten skjerm: den får likevel bredden punktene trenger for å kunne treffes
  // med en finger, og feltet kan da rulles.
  const room = useDialogPreviewHeight()
  const tallest =
    room === undefined
      ? maxHeight
      : Math.min(maxHeight, Math.max(aspect < 1 ? MIN_SIDE / aspect : 0, room - 2 * GRIP_MARGIN - besideSurface))
  const width = Math.max(0, Math.floor(Math.min(available, tallest * aspect)))
  const height = Math.max(0, Math.floor(width / aspect))
  usePaintedFrame(canvasRef, frame, width, height)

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
