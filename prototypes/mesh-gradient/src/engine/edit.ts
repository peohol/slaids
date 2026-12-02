/**
 * Redigeringsoperasjoner på grunnstrukturen. Alle er rene funksjoner som
 * returnerer en ny gradient og aldri en ugyldig: en flytting som ville vrengt
 * en flate (eller klemt den nesten flat), stopper ved siste gyldige posisjon på
 * veien.
 */

import { clampOklch, oklabToOklch, type Oklch } from './color'
import {
  CHECK_SEGMENTS,
  EDIT_MIN_AREA_RATIO,
  MIN_AREA_RATIO,
  evaluatePatch,
  isGeometryValid,
  patchControlPoints,
  resolveHandles,
  constrainHandle,
} from './geometry'
import { buildColorGrid, sampleColor } from './shading'
import {
  constrainPosition,
  createMesh,
  regularPosition,
  remapOverrides,
  type MeshGradient,
  type MeshGradientDocument,
  type MeshNode,
  type Vec2,
} from './model'

export type HandleAxis = 'u' | 'v'

function withNodes(mesh: MeshGradient, nodes: MeshNode[]): MeshGradient {
  return { ...mesh, nodes }
}

function replaceNode(mesh: MeshGradient, index: number, node: MeshNode): MeshGradient {
  return withNodes(mesh, mesh.nodes.map((n, i) => (i === index ? node : n)))
}

/** Om grunnrutenettet er gyldig. `strict` bruker redigeringsgrensen ({@link EDIT_MIN_AREA_RATIO}). */
export function isMeshValid(mesh: MeshGradient, strict = false): boolean {
  const positions = mesh.nodes.map((n) => n.position)
  const handles = resolveHandles(mesh, positions, mesh.nodes.map((n) => n.handles))
  return isGeometryValid(mesh, positions, handles, CHECK_SEGMENTS, strict ? EDIT_MIN_AREA_RATIO : MIN_AREA_RATIO)
}

/**
 * Største andel t i [0, 1] av veien fra `from` (gyldig) til `to` som gir en
 * gyldig gradient. Halvering; 12 steg gir under en tusendel av veien.
 */
function furthestValid(make: (t: number) => MeshGradient): MeshGradient {
  const full = make(1)
  if (isMeshValid(full, true)) return full
  let lo = 0
  let hi = 1
  for (let k = 0; k < 12; k++) {
    const mid = (lo + hi) / 2
    if (isMeshValid(make(mid), true)) lo = mid
    else hi = mid
  }
  return make(lo)
}

const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

export function moveNode(mesh: MeshGradient, index: number, target: Vec2): MeshGradient {
  const row = Math.floor(index / mesh.cols)
  const col = index % mesh.cols
  const node = mesh.nodes[index]
  const goal = constrainPosition(mesh, row, col, target)
  return furthestValid((t) => replaceNode(mesh, index, { ...node, position: constrainPosition(mesh, row, col, lerp(node.position, goal, t)) }))
}

/** Setter håndtaket langs en akse (forskyvning fra punktet, mot neste kolonne eller rad). */
export function setHandle(mesh: MeshGradient, index: number, axis: HandleAxis, handle: Vec2): MeshGradient {
  const row = Math.floor(index / mesh.cols)
  const col = index % mesh.cols
  const positions = mesh.nodes.map((n) => n.position)
  const current = resolveHandles(mesh, positions, mesh.nodes.map((n) => n.handles))[index][axis]
  const goal = constrainHandle(mesh, positions, row, col, axis, handle)
  const node = mesh.nodes[index]
  return furthestValid((t) =>
    replaceNode(mesh, index, { ...node, handles: { ...node.handles, [axis]: constrainHandle(mesh, positions, row, col, axis, lerp(current, goal, t)) } }),
  )
}

/** Tilbakestiller ett eller begge håndtak i et punkt til automatisk. Gjør ingenting om resultatet ville vært ugyldig. */
export function resetHandles(mesh: MeshGradient, index: number, axes: HandleAxis[] = ['u', 'v']): MeshGradient {
  const node = mesh.nodes[index]
  const handles = { ...node.handles }
  for (const axis of axes) handles[axis] = null
  const next = replaceNode(mesh, index, { ...node, handles })
  return isMeshValid(next) ? next : mesh
}

export function setNodeColor(mesh: MeshGradient, index: number, color: Oklch): MeshGradient {
  return replaceNode(mesh, index, { ...mesh.nodes[index], color: { ...color } })
}

/** Regulært rutenett med automatiske håndtak; fargene beholdes. */
export function resetGeometry(mesh: MeshGradient): MeshGradient {
  return withNodes(
    mesh,
    mesh.nodes.map((n, i) => ({
      ...n,
      position: regularPosition(mesh, Math.floor(i / mesh.cols), i % mesh.cols),
      handles: { u: null, v: null },
    })),
  )
}

/**
 * Nytt antall rader og kolonner. De nye punktene legges på samme sted i den
 * eksisterende flaten og får fargen gradienten har der, så utseendet bevares
 * så godt det lar seg gjøre. Håndtakene blir automatiske.
 */
export function resizeGrid(mesh: MeshGradient, rows: number, cols: number): MeshGradient {
  if (rows === mesh.rows && cols === mesh.cols) return mesh
  const positions = mesh.nodes.map((n) => n.position)
  const handles = resolveHandles(mesh, positions, mesh.nodes.map((n) => n.handles))
  const colors = buildColorGrid(mesh.rows, mesh.cols, mesh.nodes.map((n) => n.color))
  const nearestHue = (U: number, V: number) => mesh.nodes[Math.round(V) * mesh.cols + Math.round(U)].color.h
  const sampled: MeshNode[] = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const U = (col / (cols - 1)) * (mesh.cols - 1)
      const V = (row / (rows - 1)) * (mesh.rows - 1)
      const pc = Math.min(mesh.cols - 2, Math.floor(U))
      const pr = Math.min(mesh.rows - 2, Math.floor(V))
      const point = evaluatePatch(patchControlPoints(mesh, positions, handles, pr, pc), U - pc, V - pr)
      sampled.push({
        position: constrainPosition({ rows, cols }, row, col, point),
        // Myk blanding kan svinge litt over ytterpunktene; hold fargen innenfor modellen.
        color: clampOklch(oklabToOklch(sampleColor(colors, U, V, mesh.interpolation), nearestHue(U, V))),
        handles: { u: null, v: null },
      })
    }
  }
  const next: MeshGradient = { rows, cols, nodes: sampled, interpolation: mesh.interpolation }
  if (isMeshValid(next)) return next
  return { ...createMesh(rows, cols, (r, c) => sampled[r * cols + c].color), interpolation: mesh.interpolation }
}

/**
 * Endrer rutenettet i en hel definisjon. Punktreglene i animasjonen følger med
 * der punktet finnes også etterpå (se `remapOverrides`); `dropped` er antallet
 * regler som falt bort.
 */
export function resizeDocument(doc: MeshGradientDocument, rows: number, cols: number): { document: MeshGradientDocument; dropped: number } {
  const mesh = resizeGrid(doc.mesh, rows, cols)
  if (!doc.animation) return { document: { ...doc, mesh }, dropped: 0 }
  const { overrides, dropped } = remapOverrides(doc.animation.overrides, doc.mesh, mesh)
  return { document: { ...doc, mesh, animation: { ...doc.animation, overrides } }, dropped }
}
