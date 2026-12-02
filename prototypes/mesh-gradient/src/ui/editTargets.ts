/**
 * Det som kan gripes i forhåndsvisningen for et gitt rutenett og valg: punktene
 * og det valgte punktets håndtak, med grep og treffsoner i skjermkoordinater.
 * Rent og uten DOM, så treffreglene kan testes med samme mål som tegnes.
 */

import { resolveHandles, type HandleAxis, type MeshGradient, type Vec2 } from '../../../../src/domain/mesh'
import { handleGrip, HIT_RADIUS, type Point } from './handleGrip'
import type { HitTarget } from './hitTest'

export interface HandleItem {
  axis: HandleAxis
  sign: 1 | -1
  /** Håndtakets ende, normalisert (0–1). */
  end: Vec2
  /** Justert for hånd (ikke automatisk). */
  manual: boolean
}

export interface GripItem {
  item: HandleItem
  /** Punktet og håndtakets ende i piksler. */
  node: Point
  end: Point
  grip: Point
  radius: number
}

export type EditTarget = { kind: 'node'; index: number } | { kind: 'handle'; grip: GripItem }

export interface EditTargets {
  nodes: Point[]
  grips: GripItem[]
  targets: HitTarget<EditTarget>[]
}

/** `show.nodes`/`show.handles`: om punktene og håndtakene vises (og dermed kan gripes). */
export function editTargets(mesh: MeshGradient, selected: number | null, show: { nodes: boolean; handles: boolean }, width: number, height: number): EditTargets {
  const positions = mesh.nodes.map((n) => n.position)
  const toPx = (p: Vec2): Point => ({ x: p.x * width, y: p.y * height })
  const nodes = positions.map(toPx)

  const items: HandleItem[] = []
  if (show.handles && selected !== null && selected < mesh.nodes.length) {
    const row = Math.floor(selected / mesh.cols)
    const col = selected % mesh.cols
    const node = positions[selected]
    const h = resolveHandles(mesh, positions, mesh.nodes.map((n) => n.handles))[selected]
    const add = (axis: HandleAxis, sign: 1 | -1, exists: boolean) => {
      if (exists) items.push({ axis, sign, end: { x: node.x + h[axis].x * sign, y: node.y + h[axis].y * sign }, manual: mesh.nodes[selected].handles[axis] !== null })
    }
    add('u', 1, col < mesh.cols - 1)
    add('u', -1, col > 0)
    add('v', 1, row < mesh.rows - 1)
    add('v', -1, row > 0)
  }

  // Korte håndtak gripes et stykke ut fra punktet, og grepene legges unna de andre synlige punktene.
  const obstacles = show.nodes ? nodes.filter((_, i) => i !== selected) : []
  const grips = items.map((item): GripItem => {
    const node = nodes[selected!]
    const end = toPx(item.end)
    const fallback = item.axis === 'u' ? { x: item.sign, y: 0 } : { x: 0, y: item.sign }
    return { item, node, end, ...handleGrip(node, end, fallback, width, height, obstacles) }
  })

  const targets: HitTarget<EditTarget>[] = [
    ...(show.nodes ? nodes.map((center, index) => ({ kind: 'node' as const, center, radius: HIT_RADIUS, value: { kind: 'node' as const, index } })) : []),
    ...grips.map((grip) => ({ kind: 'handle' as const, center: grip.grip, radius: grip.radius, value: { kind: 'handle' as const, grip } })),
  ]
  return { nodes, grips, targets }
}
