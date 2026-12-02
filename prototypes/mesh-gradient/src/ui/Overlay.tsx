/**
 * Rutenettet, knutepunktene og håndtakene oppå gradienten, og alt som kan
 * dras med mus eller finger.
 *
 * Statisk modus: punktene og håndtakene er gradientens egne.
 * Animert modus: det animerte rutenettet vises som tynne linjer og prikker
 * (det kan ikke dras), og grunnpunktene vises som ringer som kan dras – da
 * endres grunntilstanden mens animasjonen fortsetter rundt den.
 */

import { memo, useRef } from 'react'
import {
  gridLines,
  moveNode,
  oklchCss,
  setHandle,
  type HandleAxis,
  type MeshFrame,
  type Vec2,
} from '../../../../src/domain/mesh'
import { editTargets } from './editTargets'
import { GRIP_MARGIN } from './handleGrip'
import { NODE_CORE, pickTarget } from './hitTest'
import { useCurrentDocument, useStore } from './store'

type Drag =
  | { kind: 'node'; index: number; pointerId: number; offset: Vec2 }
  | { kind: 'handle'; index: number; axis: HandleAxis; sign: 1 | -1; pointerId: number; offset: Vec2 }

interface Props {
  frame: MeshFrame
  width: number
  height: number
}


export const Overlay = memo(function Overlay({ frame, width, height }: Props) {
  const doc = useCurrentDocument()
  const mode = useStore((s) => s.mode)
  const view = useStore((s) => s.view)
  const selected = useStore((s) => s.selected)
  const select = useStore((s) => s.select)
  const updateMesh = useStore((s) => s.updateMesh)
  const svgRef = useRef<SVGSVGElement>(null)
  const dragRef = useRef<Drag | null>(null)

  const toPx = (p: Vec2) => ({ x: p.x * width, y: p.y * height })
  // Betjeningsflaten går GRIP_MARGIN utenfor fargeflaten på alle kanter (se handleGrip).
  const toSurfacePx = (event: React.PointerEvent): Vec2 => {
    const rect = svgRef.current!.getBoundingClientRect()
    return { x: event.clientX - rect.left - GRIP_MARGIN, y: event.clientY - rect.top - GRIP_MARGIN }
  }
  const toUnit = (event: React.PointerEvent): Vec2 => {
    const p = toSurfacePx(event)
    return { x: p.x / width, y: p.y / height }
  }

  const mesh = doc.mesh
  const animated = mode === 'animated'

  const beginNode = (event: React.PointerEvent, index: number) => {
    select(index)
    const p = toUnit(event)
    const node = mesh.nodes[index].position
    dragRef.current = { kind: 'node', index, pointerId: event.pointerId, offset: { x: node.x - p.x, y: node.y - p.y } }
    svgRef.current?.setPointerCapture(event.pointerId)
  }

  /** `end` er håndtakets faktiske ende; grepet kan ligge lenger ut (se `handleGrip`). */
  const beginHandle = (event: React.PointerEvent, index: number, axis: HandleAxis, sign: 1 | -1, end: Vec2) => {
    const p = toUnit(event)
    dragRef.current = { kind: 'handle', index, axis, sign, pointerId: event.pointerId, offset: { x: end.x - p.x, y: end.y - p.y } }
    svgRef.current?.setPointerCapture(event.pointerId)
  }

  const move = (event: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag) {
      // Pekeren viser om et trykk her vil gripe noe.
      if (event.pointerType === 'mouse') svgRef.current?.classList.toggle('can-grab', pickTarget(toSurfacePx(event), targets) !== null)
      return
    }
    if (drag.pointerId !== event.pointerId) return
    const p = toUnit(event)
    if (drag.kind === 'node') {
      updateMesh((m) => moveNode(m, drag.index, { x: p.x + drag.offset.x, y: p.y + drag.offset.y }))
    } else {
      updateMesh((m) => {
        const node = m.nodes[drag.index].position
        const end = { x: p.x + drag.offset.x, y: p.y + drag.offset.y }
        return setHandle(m, drag.index, drag.axis, { x: (end.x - node.x) * drag.sign, y: (end.y - node.y) * drag.sign })
      })
    }
  }

  const end = (event: React.PointerEvent) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
  }

  const lines = gridLines(frame, frame.positions, frame.handles)
  const path = (pts: Vec2[]) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x * width).toFixed(1)},${(p.y * height).toFixed(1)}`).join('')

  // Alle trykk avgjøres samlet (se `pickTarget`): punktenes midte går foran, ellers nærmeste mål.
  const { nodes: nodePx, grips, targets } = editTargets(mesh, selected, { nodes: view.nodes, handles: !animated && view.handles }, width, height)
  const pointerDown = (event: React.PointerEvent) => {
    const hit = pickTarget(toSurfacePx(event), targets)?.value
    if (!hit) select(null)
    else if (hit.kind === 'node') beginNode(event, hit.index)
    else beginHandle(event, selected!, hit.grip.item.axis, hit.grip.item.sign, hit.grip.item.end)
  }

  return (
    <svg
      ref={svgRef}
      className="overlay"
      width={width + 2 * GRIP_MARGIN}
      height={height + 2 * GRIP_MARGIN}
      viewBox={`${-GRIP_MARGIN} ${-GRIP_MARGIN} ${width + 2 * GRIP_MARGIN} ${height + 2 * GRIP_MARGIN}`}
      style={{ inset: -GRIP_MARGIN }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerDown={pointerDown}
    >
      {view.grid &&
        lines.map((pts, i) => (
          <g key={i} className="grid-line">
            <path d={path(pts)} className="grid-line-shadow" />
            <path d={path(pts)} className="grid-line-ink" />
          </g>
        ))}

      {animated && view.grid &&
        frame.positions.map((p, i) => {
          const q = toPx(p)
          return <circle key={`live-${i}`} cx={q.x} cy={q.y} r={3} className="live-node" />
        })}

      {grips.map(({ item, node: a, end: b, grip }) => {
        const extended = Math.hypot(grip.x - b.x, grip.y - b.y) > 0.5
        return (
          <g key={`${item.axis}${item.sign}`} className={`handle${item.manual ? ' is-manual' : ''}`}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="handle-line" />
            {/* Et kort håndtak får en tynn forlengelse ut til grepet. */}
            {extended && <line x1={b.x} y1={b.y} x2={grip.x} y2={grip.y} className="handle-lead" />}
            <rect x={grip.x - 5} y={grip.y - 5} width={10} height={10} rx={2} className="handle-knob" />
          </g>
        )
      })}

      {view.nodes &&
        mesh.nodes.map((node, i) => {
          const q = nodePx[i]
          const isSelected = selected === i
          return (
            <g key={i} className={`node${isSelected ? ' is-selected' : ''}${animated ? ' is-base' : ''}`}>
              <circle cx={q.x} cy={q.y} r={isSelected ? NODE_CORE : 8} className="node-ring" />
              <circle cx={q.x} cy={q.y} r={isSelected ? 7 : 5.5} className="node-fill" style={{ fill: oklchCss(node.color) }} />
            </g>
          )
        })}
    </svg>
  )
})
