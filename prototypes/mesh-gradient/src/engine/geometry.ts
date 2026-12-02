/**
 * Geometrien i en mesh-gradient.
 *
 * Hver rute i rutenettet er en bikubisk Bézier-flate (tensorproduktflate, som
 * PDF-skyggelegging type 7) med fire hjørner i knutepunktene. Kantene mellom
 * knutepunktene er kubiske Bézier-kurver gitt av punktenes håndtak, og de fire
 * indre kontrollpunktene følger av de samme håndtakene (se `patchControlPoints`).
 *
 * Håndtakene beregnes automatisk som en uniform Catmull–Rom-spline gjennom
 * naboene. Fargene parameteriseres på samme måte (se `shading.ts`), så både
 * posisjon og farge er kontinuerlig deriverbare over flategrensene, og det
 * oppstår ingen synlige skjøter.
 *
 * Gyldighet: Rutenettet tegnes som trekanter. Gradienten er gyldig når alle
 * trekantene har samme omløpsretning (ingen er vrengt eller har areal null), og
 * randen følger flatens fire kanter. Da er avbildningen en homeomorfi: hele
 * flaten dekkes nøyaktig én gang, uten hull, folder eller kryssende flater.
 */

import type { Vec2, NodeHandles } from './model'
import { boundaryOf } from './model'
import { softLimit } from './math'

export interface GridDims {
  rows: number
  cols: number
}

/** Oppløste håndtak (aldri `null`) i hvert knutepunkt. */
export interface ResolvedHandles {
  u: Vec2
  v: Vec2
}

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y })
const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y })
const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s })
const length = (a: Vec2): number => Math.hypot(a.x, a.y)

type Axis = 'u' | 'v'

function neighbours(dims: GridDims, positions: Vec2[], row: number, col: number, axis: Axis) {
  const at = (r: number, c: number) => positions[r * dims.cols + c]
  if (axis === 'u') {
    return {
      prev: col > 0 ? at(row, col - 1) : null,
      next: col < dims.cols - 1 ? at(row, col + 1) : null,
    }
  }
  return {
    prev: row > 0 ? at(row - 1, col) : null,
    next: row < dims.rows - 1 ? at(row + 1, col) : null,
  }
}

/** Automatisk håndtak: uniform Catmull–Rom, med myk lengdegrense mot løkker. */
export function autoHandle(dims: GridDims, positions: Vec2[], row: number, col: number, axis: Axis): Vec2 {
  const p = positions[row * dims.cols + col]
  const { prev, next } = neighbours(dims, positions, row, col, axis)
  let tangent: Vec2
  if (prev && next) tangent = scale(sub(next, prev), 1 / 6)
  else if (next) tangent = scale(sub(next, p), 1 / 3)
  else if (prev) tangent = scale(sub(p, prev), 1 / 3)
  else return { x: 0, y: 0 }
  const gaps = [prev, next].filter((q): q is Vec2 => q !== null).map((q) => length(sub(q, p)))
  const limit = Math.min(...gaps) / 2
  const len = length(tangent)
  if (len === 0) return tangent
  return scale(tangent, softLimit(len, limit) / len)
}

/**
 * Holder et håndtak innenfor reglene:
 *  - på en kant ligger håndtaket langs kanten, peker framover og er høyst
 *    halvparten av korteste nabosegment, så kantkurven aldri går tilbake eller
 *    ut av flaten;
 *  - ellers er det høyst like langt som avstanden til nærmeste nabo.
 */
export function constrainHandle(dims: GridDims, positions: Vec2[], row: number, col: number, axis: Axis, handle: Vec2): Vec2 {
  const p = positions[row * dims.cols + col]
  const { prev, next } = neighbours(dims, positions, row, col, axis)
  const edge = boundaryOf(dims, row, col)
  const gaps = [prev, next].filter((q): q is Vec2 => q !== null).map((q) => length(sub(q, p)))
  const shortest = gaps.length > 0 ? Math.min(...gaps) : 0
  const alongEdge = axis === 'u' ? edge.top || edge.bottom : edge.left || edge.right
  if (alongEdge) {
    const limit = shortest / 2
    if (axis === 'u') return { x: Math.min(limit, Math.max(0, handle.x)), y: 0 }
    return { x: 0, y: Math.min(limit, Math.max(0, handle.y)) }
  }
  const len = length(handle)
  return len > shortest && len > 0 ? scale(handle, shortest / len) : handle
}

/**
 * Håndtakene slik de tegnes. Manuelle håndtak brukes som de er når
 * posisjonene er grunnposisjonene. Når punktene er flyttet (under animasjon),
 * beholdes den manuelle endringen som et tillegg til det automatiske
 * håndtaket, så formen følger med punktene.
 */
export function resolveHandles(
  dims: GridDims,
  positions: Vec2[],
  manual: NodeHandles[],
  basePositions: Vec2[] = positions,
): ResolvedHandles[] {
  const moved = basePositions !== positions
  const out: ResolvedHandles[] = []
  for (let row = 0; row < dims.rows; row++) {
    for (let col = 0; col < dims.cols; col++) {
      const i = row * dims.cols + col
      const resolve = (axis: Axis): Vec2 => {
        const auto = autoHandle(dims, positions, row, col, axis)
        const override = manual[i]?.[axis]
        if (!override) return auto
        const wanted = moved ? add(auto, sub(override, autoHandle(dims, basePositions, row, col, axis))) : override
        return constrainHandle(dims, positions, row, col, axis, wanted)
      }
      out.push({ u: resolve('u'), v: resolve('v') })
    }
  }
  return out
}

/**
 * De 16 kontrollpunktene for ruten med øvre venstre hjørne i (`row`, `col`),
 * som 32 tall (x, y) ordnet `[j][i]` med i langs u og j langs v.
 */
export function patchControlPoints(
  dims: GridDims,
  positions: Vec2[],
  handles: ResolvedHandles[],
  row: number,
  col: number,
): Float64Array {
  const idx = (r: number, c: number) => r * dims.cols + c
  const a = idx(row, col)
  const b = idx(row, col + 1)
  const c = idx(row + 1, col)
  const d = idx(row + 1, col + 1)
  const P: Vec2[][] = [[], [], [], []] // P[j][i]
  const pa = positions[a]
  const pb = positions[b]
  const pc = positions[c]
  const pd = positions[d]
  P[0][0] = pa
  P[0][1] = add(pa, handles[a].u)
  P[0][2] = sub(pb, handles[b].u)
  P[0][3] = pb
  P[3][0] = pc
  P[3][1] = add(pc, handles[c].u)
  P[3][2] = sub(pd, handles[d].u)
  P[3][3] = pd
  P[1][0] = add(pa, handles[a].v)
  P[2][0] = sub(pc, handles[c].v)
  P[1][3] = add(pb, handles[b].v)
  P[2][3] = sub(pd, handles[d].v)
  // De indre punktene: hjørnet pluss begge håndtakene (null «twist», som i en
  // Ferguson-flate). Da er den deriverte på tvers av en felles kant lik fra
  // begge sider, så flaten er kontinuerlig deriverbar over flategrensene.
  // (Coons-flatens indre punkter, som PDF type 6 bruker, gir ikke det.)
  P[1][1] = add(P[1][0], handles[a].u)
  P[1][2] = sub(P[1][3], handles[b].u)
  P[2][1] = add(P[2][0], handles[c].u)
  P[2][2] = sub(P[2][3], handles[d].u)
  const out = new Float64Array(32)
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      out[(j * 4 + i) * 2] = P[j][i].x
      out[(j * 4 + i) * 2 + 1] = P[j][i].y
    }
  }
  return out
}

function bernstein(t: number, out: Float64Array): void {
  const s = 1 - t
  out[0] = s * s * s
  out[1] = 3 * s * s * t
  out[2] = 3 * s * t * t
  out[3] = t * t * t
}

const BU = new Float64Array(4)
const BV = new Float64Array(4)

export function evaluatePatch(cp: Float64Array, u: number, v: number): Vec2 {
  bernstein(u, BU)
  bernstein(v, BV)
  let x = 0
  let y = 0
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const w = BU[i] * BV[j]
      x += w * cp[(j * 4 + i) * 2]
      y += w * cp[(j * 4 + i) * 2 + 1]
    }
  }
  return { x, y }
}

/** Trekantnettet som tegnes, med rutenettsparametrene (U, V) i hvert hjørne. */
export interface Tessellation {
  /** x, y per hjørne, normalisert. */
  positions: Float32Array
  /** U, V per hjørne: kolonne og rad i rutenettet som desimaltall. */
  params: Float32Array
  indices: Uint32Array
  /** Inndelinger langs hver side av en rute. */
  segments: number
}

/** Antall inndelinger per rute når gradienten tegnes. */
export const RENDER_SEGMENTS = 32
/**
 * Antall inndelinger per rute når gyldigheten kontrolleres under redigering og
 * animasjon. Det samme som når gradienten tegnes: det er de tegnede
 * trekantene som kontrolleres, så det som vises, er garantert foldefritt.
 */
export const CHECK_SEGMENTS = RENDER_SEGMENTS

export function tessellate(dims: GridDims, positions: Vec2[], handles: ResolvedHandles[], segments = RENDER_SEGMENTS): Tessellation {
  const patches = (dims.rows - 1) * (dims.cols - 1)
  const side = segments + 1
  const vertexCount = patches * side * side
  const pos = new Float32Array(vertexCount * 2)
  const params = new Float32Array(vertexCount * 2)
  const indices = new Uint32Array(patches * segments * segments * 6)
  let vi = 0
  let ii = 0
  for (let row = 0; row < dims.rows - 1; row++) {
    for (let col = 0; col < dims.cols - 1; col++) {
      const cp = patchControlPoints(dims, positions, handles, row, col)
      const base = vi
      for (let j = 0; j <= segments; j++) {
        const v = j / segments
        for (let i = 0; i <= segments; i++) {
          const u = i / segments
          const p = evaluatePatch(cp, u, v)
          pos[vi * 2] = p.x
          pos[vi * 2 + 1] = p.y
          params[vi * 2] = col + u
          params[vi * 2 + 1] = row + v
          vi++
        }
      }
      for (let j = 0; j < segments; j++) {
        for (let i = 0; i < segments; i++) {
          const a = base + j * side + i
          const b = a + 1
          const c = a + side
          const d = c + 1
          indices[ii++] = a
          indices[ii++] = b
          indices[ii++] = d
          indices[ii++] = a
          indices[ii++] = d
          indices[ii++] = c
        }
      }
    }
  }
  return { positions: pos, params, indices, segments }
}

/**
 * Minste trekantareal i forhold til arealet i et regulært rutenett. Negativt
 * betyr at en flate er vrengt; nær null at den er klemt sammen til en strek.
 */
export function minAreaRatio(dims: GridDims, tess: Tessellation): number {
  const { positions: p, indices } = tess
  const regular = 0.5 / ((dims.rows - 1) * (dims.cols - 1) * tess.segments * tess.segments)
  let min = Infinity
  for (let k = 0; k < indices.length; k += 3) {
    const a = indices[k] * 2
    const b = indices[k + 1] * 2
    const c = indices[k + 2] * 2
    const area = 0.5 * ((p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]))
    if (area < min) min = area
  }
  return min / regular
}

/**
 * Minste tillatte arealforhold. En trekant som er klemt til under 1/200 av sitt
 * regulære areal, regnes som en fold på vei: den gir en synlig hard kant.
 */
export const MIN_AREA_RATIO = 0.005

/**
 * Strengere grense for redigering for hånd. Et punkt som dras, stopper før
 * flaten er nær ved å folde seg, så animasjonen har rom å bevege seg i også
 * rundt et sterkt deformert grunnrutenett.
 */
export const EDIT_MIN_AREA_RATIO = 0.04

/** Om randen følger flatens fire kanter (hjørnene fast, kantpunktene på sin kant). */
export function boundaryIsExact(dims: GridDims, positions: Vec2[]): boolean {
  for (let row = 0; row < dims.rows; row++) {
    for (let col = 0; col < dims.cols; col++) {
      const p = positions[row * dims.cols + col]
      const edge = boundaryOf(dims, row, col)
      if (edge.left && p.x !== 0) return false
      if (edge.right && p.x !== 1) return false
      if (edge.top && p.y !== 0) return false
      if (edge.bottom && p.y !== 1) return false
      if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return false
    }
  }
  return true
}

export function isGeometryValid(
  dims: GridDims,
  positions: Vec2[],
  handles: ResolvedHandles[],
  segments = CHECK_SEGMENTS,
  minRatio = MIN_AREA_RATIO,
): boolean {
  if (!positions.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return false
  if (!boundaryIsExact(dims, positions)) return false
  return minAreaRatio(dims, tessellate(dims, positions, handles, segments)) > minRatio
}

/** Kurvene langs rutenettets linjer, som punkter, til visning av rutenettet. */
export function gridLines(dims: GridDims, positions: Vec2[], handles: ResolvedHandles[], samples = 24): Vec2[][] {
  const lines: Vec2[][] = []
  const at = (r: number, c: number) => r * dims.cols + c
  const curve = (p0: Vec2, h0: Vec2, h1: Vec2, p1: Vec2): Vec2[] => {
    const pts: Vec2[] = []
    for (let k = 0; k <= samples; k++) {
      const t = k / samples
      const s = 1 - t
      const c1 = add(p0, h0)
      const c2 = sub(p1, h1)
      pts.push({
        x: s * s * s * p0.x + 3 * s * s * t * c1.x + 3 * s * t * t * c2.x + t * t * t * p1.x,
        y: s * s * s * p0.y + 3 * s * s * t * c1.y + 3 * s * t * t * c2.y + t * t * t * p1.y,
      })
    }
    return pts
  }
  for (let row = 0; row < dims.rows; row++) {
    const line: Vec2[] = []
    for (let col = 0; col < dims.cols - 1; col++) {
      const seg = curve(positions[at(row, col)], handles[at(row, col)].u, handles[at(row, col + 1)].u, positions[at(row, col + 1)])
      line.push(...(col === 0 ? seg : seg.slice(1)))
    }
    lines.push(line)
  }
  for (let col = 0; col < dims.cols; col++) {
    const line: Vec2[] = []
    for (let row = 0; row < dims.rows - 1; row++) {
      const seg = curve(positions[at(row, col)], handles[at(row, col)].v, handles[at(row + 1, col)].v, positions[at(row + 1, col)])
      line.push(...(row === 0 ? seg : seg.slice(1)))
    }
    lines.push(line)
  }
  return lines
}
