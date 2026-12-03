/**
 * Rutenettet, knutepunktene og håndtakene oppå en mesh-gradient, og hva et
 * trykk der treffer (§ 14.2).
 *
 * Delt av Slaids' mesh-editor og prototypen: tegningen og treffreglene er de
 * samme begge steder (`editTargets`, `pickTarget`), mens den som bruker den,
 * avgjør hva et trykk gjør – Slaids gjør et drag til ett angresteg,
 * prototypen endrer sin egen tilstand.
 *
 * Betjeningsflaten går `GRIP_MARGIN` utenfor fargeflaten på alle kanter, så
 * grepet til et kort håndtak ved kanten alltid kan nås (`handleGrip`).
 *
 * Statisk: punktene og håndtakene er gradientens egne. Animert: det levende
 * rutenettet vises som tynne linjer og prikker (det kan ikke dras), og
 * grunnpunktene vises som ringer som kan dras.
 */

import { memo, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { gridLines, oklchCss, type MeshFrame, type MeshGradient, type Oklch, type Vec2 } from '../../domain/mesh'
import { editTargets, type EditTarget } from './editTargets'
import { GRIP_MARGIN } from './handleGrip'
import { NODE_CORE, pickTarget } from './hitTest'

export interface MeshOverlayView {
  grid: boolean
  nodes: boolean
  handles: boolean
}

export interface MeshOverlayProps {
  /** Grunnrutenettet som redigeres. */
  mesh: MeshGradient
  /** Det som vises: linjene følger det (i animert modus det levende rutenettet). */
  frame: MeshFrame
  /** Fargeflatens størrelse i CSS-piksler. */
  width: number
  height: number
  view: MeshOverlayView
  selected: number | null
  animated?: boolean
  /**
   * Et trykk på flaten: på et punkt, et håndtak, eller ingenting (`null`).
   * `toUnit` gir et skjermpunkt i flatens enheter (0–1), også under et drag
   * som har forlatt flaten.
   */
  onPress: (event: ReactPointerEvent<SVGSVGElement>, target: EditTarget | null, toUnit: (clientX: number, clientY: number) => Vec2) => void
  /**
   * Fargen et punkt males med. Standard er CSS-OKLCH, som viser det skjermen
   * kan; en vert som tegner flaten i sRGB, gir sin egen kartlegging, så
   * punktet og flaten under det er like.
   */
  paint?: (color: Oklch) => string
  className?: string
}

export const MeshOverlay = memo(function MeshOverlay({
  mesh,
  frame,
  width,
  height,
  view,
  selected,
  animated = false,
  onPress,
  paint = oklchCss,
  className,
}: MeshOverlayProps) {
  const svgRef = useRef<SVGSVGElement>(null)

  /** Skjermpunktet i fargeflatens piksler, målt fra flatens øvre venstre hjørne. */
  const toSurfacePx = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect()
    return { x: clientX - rect.left - GRIP_MARGIN, y: clientY - rect.top - GRIP_MARGIN }
  }

  const { nodes: nodePx, grips, targets } = editTargets(
    mesh,
    selected,
    { nodes: view.nodes, handles: !animated && view.handles },
    width,
    height,
  )
  const lines = gridLines(frame, frame.positions, frame.handles)
  const path = (points: Vec2[]) =>
    points.map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x * width).toFixed(1)},${(p.y * height).toFixed(1)}`).join('')

  const pointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    // Ved trykket er flaten stillestående; et drag regner videre fra det samme rektangelet.
    const rect = svgRef.current!.getBoundingClientRect()
    const toUnit = (clientX: number, clientY: number): Vec2 => ({
      x: (clientX - rect.left - GRIP_MARGIN) / width,
      y: (clientY - rect.top - GRIP_MARGIN) / height,
    })
    onPress(event, pickTarget(toSurfacePx(event.clientX, event.clientY), targets)?.value ?? null, toUnit)
  }

  // Pekeren viser om et trykk her vil gripe noe.
  const pointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType !== 'mouse' || event.buttons !== 0) return
    const grabbable = pickTarget(toSurfacePx(event.clientX, event.clientY), targets) !== null
    svgRef.current?.classList.toggle('mesh-overlay--can-grab', grabbable)
  }

  return (
    <svg
      ref={svgRef}
      className={className ? `mesh-overlay ${className}` : 'mesh-overlay'}
      width={width + 2 * GRIP_MARGIN}
      height={height + 2 * GRIP_MARGIN}
      viewBox={`${-GRIP_MARGIN} ${-GRIP_MARGIN} ${width + 2 * GRIP_MARGIN} ${height + 2 * GRIP_MARGIN}`}
      style={{ inset: -GRIP_MARGIN }}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      aria-hidden="true"
      data-testid="mesh-overlay"
    >
      {view.grid &&
        lines.map((points, i) => (
          <g key={i} className="mesh-overlay__line">
            <path d={path(points)} className="mesh-overlay__line-shadow" />
            <path d={path(points)} className="mesh-overlay__line-ink" />
          </g>
        ))}

      {animated &&
        view.grid &&
        frame.positions.map((p, i) => (
          <circle key={`live-${i}`} cx={p.x * width} cy={p.y * height} r={3} className="mesh-overlay__live-node" />
        ))}

      {grips.map(({ item, node: a, end: b, grip }) => {
        const extended = Math.hypot(grip.x - b.x, grip.y - b.y) > 0.5
        return (
          <g
            key={`${item.axis}${item.sign}`}
            className={`mesh-overlay__handle${item.manual ? ' mesh-overlay__handle--manual' : ''}`}
            data-mesh-handle={`${item.axis}${item.sign > 0 ? '+' : '-'}`}
            data-x={grip.x.toFixed(1)}
            data-y={grip.y.toFixed(1)}
          >
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="mesh-overlay__handle-line" />
            {/* Et kort håndtak får en tynn forlengelse ut til grepet. */}
            {extended && <line x1={b.x} y1={b.y} x2={grip.x} y2={grip.y} className="mesh-overlay__handle-lead" />}
            <rect x={grip.x - 5} y={grip.y - 5} width={10} height={10} rx={2} className="mesh-overlay__handle-knob" />
          </g>
        )
      })}

      {view.nodes &&
        mesh.nodes.map((node, i) => {
          const q = nodePx[i]
          const isSelected = selected === i
          return (
            <g
              key={i}
              className={`mesh-overlay__node${isSelected ? ' mesh-overlay__node--selected' : ''}${animated ? ' mesh-overlay__node--base' : ''}`}
              data-mesh-node={i}
              data-x={q.x.toFixed(1)}
              data-y={q.y.toFixed(1)}
            >
              <circle cx={q.x} cy={q.y} r={isSelected ? NODE_CORE : 8} className="mesh-overlay__node-ring" />
              <circle
                cx={q.x}
                cy={q.y}
                r={isSelected ? 7 : 5.5}
                className="mesh-overlay__node-fill"
                style={{ fill: paint(node.color) }}
              />
            </g>
          )
        })}
    </svg>
  )
})
