import { describe, expect, it, vi } from 'vitest'
import { staticFrame } from './animation'
import { isMeshValid } from './edit'
import {
  autoHandle,
  boundaryIsExact,
  constrainHandle,
  evaluatePatch,
  isGeometryValid,
  minAreaRatio,
  patchControlPoints,
  resolveHandles,
  tessellate,
} from './geometry'
import { createMesh, type MeshGradient } from './model'
import { randomlyEditedMesh } from './testUtils'

// Egenskapstestene går gjennom tusenvis av bilder og redigeringer og tar et par
// sekunder alene; i hele testkjøringen deler de maskinen med de andre filene.
vi.setConfig({ testTimeout: 30_000 })

const flat = (rows: number, cols: number) => createMesh(rows, cols, () => ({ l: 0.5, c: 0.1, h: 0 }))

function surfacePoint(mesh: MeshGradient, U: number, V: number) {
  const f = staticFrame(mesh)
  const col = Math.min(mesh.cols - 2, Math.floor(U))
  const row = Math.min(mesh.rows - 2, Math.floor(V))
  return evaluatePatch(patchControlPoints(f, f.positions, f.handles, row, col), U - col, V - row)
}

describe('flategeometri', () => {
  it('et regulært rutenett er identitetsavbildningen, for alle størrelser', () => {
    for (let rows = 2; rows <= 6; rows++) {
      for (let cols = 2; cols <= 6; cols++) {
        const mesh = flat(rows, cols)
        for (const [u, v] of [[0.13, 0.71], [0.5, 0.5], [0.99, 0.02]]) {
          const U = u * (cols - 1)
          const V = v * (rows - 1)
          const p = surfacePoint(mesh, U, V)
          expect(p.x).toBeCloseTo(u, 12)
          expect(p.y).toBeCloseTo(v, 12)
        }
      }
    }
  })

  it('er kontinuerlig deriverbar over flategrensene med automatiske håndtak', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const mesh = randomlyEditedMesh(4, 4, seed, 12, false)
      const h = 1e-5
      for (const V of [0.3, 1.5, 2.7]) {
        // Over den loddrette grensen U = 1: derivert fra venstre og høyre side.
        const left = (surfacePoint(mesh, 1, V).x - surfacePoint(mesh, 1 - h, V).x) / h
        const right = (surfacePoint(mesh, 1 + h, V).x - surfacePoint(mesh, 1, V).x) / h
        expect(Math.abs(left - right)).toBeLessThan(1e-3)
      }
    }
  })

  it('deler hjørnene bit for bit langs felles flatekanter (ingen sprekker)', () => {
    const mesh = randomlyEditedMesh(3, 4, 3)
    const f = staticFrame(mesh)
    const n = 8
    const tess = tessellate(f, f.positions, f.handles, n)
    const side = n + 1
    const vertex = (patch: number, i: number, j: number) => {
      const k = patch * side * side + j * side + i
      return [tess.positions[k * 2], tess.positions[k * 2 + 1]]
    }
    // Rute 0 og 1 ligger side om side: høyre kant av 0 = venstre kant av 1.
    for (let j = 0; j <= n; j++) expect(vertex(0, n, j)).toEqual(vertex(1, 0, j))
    // Rute 0 og 3 (neste rad): nedre kant av 0 = øvre kant av 3.
    for (let i = 0; i <= n; i++) expect(vertex(0, i, n)).toEqual(vertex(f.cols - 1, i, 0))
  })

  it('holder kanten på kanten: automatiske håndtak langs kanten peker langs kanten', () => {
    const mesh = randomlyEditedMesh(4, 5, 9)
    const positions = mesh.nodes.map((n) => n.position)
    for (let col = 0; col < 5; col++) {
      expect(autoHandle(mesh, positions, 0, col, 'u').y).toBe(0)
      expect(autoHandle(mesh, positions, 3, col, 'u').y).toBe(0)
    }
    for (let row = 0; row < 4; row++) {
      expect(autoHandle(mesh, positions, row, 0, 'v').x).toBe(0)
      expect(autoHandle(mesh, positions, row, 4, 'v').x).toBe(0)
    }
  })

  it('tvinger manuelle håndtak på kanten til å følge kanten, framover og kort nok', () => {
    const mesh = flat(3, 3)
    const positions = mesh.nodes.map((n) => n.position)
    expect(constrainHandle(mesh, positions, 0, 1, 'u', { x: 0.4, y: 0.3 })).toEqual({ x: 0.25, y: 0 })
    expect(constrainHandle(mesh, positions, 0, 1, 'u', { x: -0.2, y: 0.3 })).toEqual({ x: 0, y: 0 })
    expect(constrainHandle(mesh, positions, 1, 0, 'v', { x: 0.1, y: 0.1 })).toEqual({ x: 0, y: 0.1 })
  })

  it('oppdager vrengte flater', () => {
    const mesh = flat(3, 3)
    const positions = mesh.nodes.map((n) => n.position)
    const handles = resolveHandles(mesh, positions, mesh.nodes.map((n) => n.handles))
    expect(isGeometryValid(mesh, positions, handles)).toBe(true)
    expect(minAreaRatio(mesh, tessellate(mesh, positions, handles, 8))).toBeCloseTo(1, 10)
    // Midtpunktet flyttet forbi hjørnet: flatene krysser hverandre.
    const crossed = positions.map((p, i) => (i === 4 ? { x: 0.05, y: 0.05 } : p))
    const crossedHandles = resolveHandles(mesh, crossed, mesh.nodes.map((n) => n.handles))
    expect(isGeometryValid(mesh, crossed, crossedHandles)).toBe(false)
    // Et indre håndtak som peker bakover, vrenger flaten.
    const backwards = resolveHandles(mesh, positions, mesh.nodes.map((n, i) => (i === 4 ? { u: { x: -0.4, y: 0 }, v: null } : n.handles)))
    expect(isGeometryValid(mesh, positions, backwards)).toBe(false)
  })

  it('krever at kantpunktene ligger på kanten', () => {
    const mesh = flat(3, 3)
    const positions = mesh.nodes.map((n, i) => (i === 1 ? { x: 0.5, y: 0.01 } : n.position))
    expect(boundaryIsExact(mesh, positions)).toBe(false)
  })

  it('godtar alle tilfeldig redigerte rutenett (redigeringen holder dem gyldige)', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const rows = 2 + (seed % 5)
      const cols = 2 + ((seed * 7) % 5)
      expect(isMeshValid(randomlyEditedMesh(rows, cols, seed), true)).toBe(true)
    }
  })
})
