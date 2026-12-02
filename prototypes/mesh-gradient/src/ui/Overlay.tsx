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
  resolveHandles,
  setHandle,
  type HandleAxis,
  type MeshFrame,
  type Vec2,
} from '../engine'
import { GRIP_MARGIN, handleGrip, HIT_RADIUS } from './handleGrip'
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
  const toUnit = (event: React.PointerEvent): Vec2 => {
    const rect = svgRef.current!.getBoundingClientRect()
    return { x: (event.clientX - rect.left - GRIP_MARGIN) / width, y: (event.clientY - rect.top - GRIP_MARGIN) / height }
  }

  const mesh = doc.mesh
  const animated = mode === 'animated'
  const basePositions = mesh.nodes.map((n) => n.position)
  const baseHandles = resolveHandles(mesh, basePositions, mesh.nodes.map((n) => n.handles))

  const beginNode = (event: React.PointerEvent, index: number) => {
    event.stopPropagation()
    select(index)
    const p = toUnit(event)
    const node = mesh.nodes[index].position
    dragRef.current = { kind: 'node', index, pointerId: event.pointerId, offset: { x: node.x - p.x, y: node.y - p.y } }
    svgRef.current?.setPointerCapture(event.pointerId)
  }

  /** `end` er håndtakets faktiske ende; grepet kan ligge lenger ut (se `handleGrip`). */
  const beginHandle = (event: React.PointerEvent, index: number, axis: HandleAxis, sign: 1 | -1, end: Vec2) => {
    event.stopPropagation()
    const p = toUnit(event)
    dragRef.current = { kind: 'handle', index, axis, sign, pointerId: event.pointerId, offset: { x: end.x - p.x, y: end.y - p.y } }
    svgRef.current?.setPointerCapture(event.pointerId)
  }

  const move = (event: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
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

  const handleItems: { axis: HandleAxis; sign: 1 | -1; end: Vec2; manual: boolean }[] = []
  if (!animated && view.handles && selected !== null && selected < mesh.nodes.length) {
    const row = Math.floor(selected / mesh.cols)
    const col = selected % mesh.cols
    const node = basePositions[selected]
    const h = baseHandles[selected]
    const add = (axis: HandleAxis, sign: 1 | -1, exists: boolean) => {
      if (!exists) return
      handleItems.push({ axis, sign, end: { x: node.x + h[axis].x * sign, y: node.y + h[axis].y * sign }, manual: mesh.nodes[selected].handles[axis] !== null })
    }
    add('u', 1, col < mesh.cols - 1)
    add('u', -1, col > 0)
    add('v', 1, row < mesh.rows - 1)
    add('v', -1, row > 0)
  }

  // Grepene i skjermkoordinater; korte håndtak gripes et stykke ut fra punktet.
  const grips = handleItems.map((item) => {
    const a = toPx(basePositions[selected!])
    const b = toPx(item.end)
    const axis = item.axis === 'u' ? { x: item.sign, y: 0 } : { x: 0, y: item.sign }
    return { item, a, b, ...handleGrip(a, b, axis, width, height) }
  })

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
      onPointerDown={() => select(null)}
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

      {grips.map(({ item, a, b, grip }) => {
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
          const q = toPx(node.position)
          const isSelected = selected === i
          return (
            <g key={i} className={`node${isSelected ? ' is-selected' : ''}${animated ? ' is-base' : ''}`}>
              <circle cx={q.x} cy={q.y} r={isSelected ? 10 : 8} className="node-ring" />
              <circle cx={q.x} cy={q.y} r={isSelected ? 7 : 5.5} className="node-fill" style={{ fill: oklchCss(node.color) }} />
              <circle cx={q.x} cy={q.y} r={HIT_RADIUS} className="hit" onPointerDown={(e) => beginNode(e, i)} />
            </g>
          )
        })}


      {/* Håndtakenes treffsoner ligger over punktenes; grepet holder dem unna punktets midte. */}
      {grips.map(({ item, grip, radius }) => (
        <circle
          key={`hit-${item.axis}${item.sign}`}
          cx={grip.x}
          cy={grip.y}
          r={radius}
          className="hit handle-hit"
          onPointerDown={(e) => beginHandle(e, selected!, item.axis, item.sign, item.end)}
          aria-label={`Håndtak ${item.axis === 'u' ? 'vannrett' : 'loddrett'}`}
        />
      ))}
    </svg>
  )
})
