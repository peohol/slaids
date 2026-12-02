import { describe, expect, it } from 'vitest'
import { staticFrame } from './animation'
import { isMeshValid, moveNode, resetGeometry, resetHandles, resizeGrid, setHandle, setNodeColor } from './edit'
import { evaluatePatch, patchControlPoints } from './geometry'
import { createRandom } from './math'
import { createMesh, regularPosition } from './model'
import { buildColorGrid, sampleColor } from './shading'
import { randomColorMesh, randomlyEditedMesh } from './testUtils'

describe('redigering', () => {
  it('kan aldri gjøre gradienten ugyldig, uansett hvor punkter og håndtak dras', () => {
    const random = createRandom(2024)
    for (let trial = 0; trial < 12; trial++) {
      const rows = 2 + Math.floor(random() * 5)
      const cols = 2 + Math.floor(random() * 5)
      let mesh = randomColorMesh(rows, cols, trial)
      for (let k = 0; k < 25; k++) {
        const index = Math.floor(random() * rows * cols)
        const far = { x: random() * 3 - 1, y: random() * 3 - 1 }
        mesh = random() < 0.6 ? moveNode(mesh, index, far) : setHandle(mesh, index, random() < 0.5 ? 'u' : 'v', { x: random() * 2 - 1, y: random() * 2 - 1 })
        expect(isMeshValid(mesh, true)).toBe(true)
      }
    }
  })

  it('holder hjørnene fast og kantpunktene på sin kant', () => {
    let mesh = createMesh(3, 4, () => ({ l: 0.5, c: 0.1, h: 0 }))
    mesh = moveNode(mesh, 0, { x: 0.3, y: 0.3 })
    expect(mesh.nodes[0].position).toEqual({ x: 0, y: 0 })
    mesh = moveNode(mesh, 1, { x: 0.4, y: 0.2 })
    expect(mesh.nodes[1].position.y).toBe(0)
    expect(mesh.nodes[1].position.x).toBeCloseTo(0.4, 10)
    mesh = moveNode(mesh, 4, { x: 0.3, y: 0.6 })
    expect(mesh.nodes[4].position.x).toBe(0)
  })

  it('stopper et punkt som dras gjennom naboen, på siste gyldige sted', () => {
    const mesh = createMesh(3, 3, () => ({ l: 0.5, c: 0.1, h: 0 }))
    const moved = moveNode(mesh, 4, { x: 1.2, y: 0.5 })
    const x = moved.nodes[4].position.x
    expect(x).toBeGreaterThan(0.6)
    expect(x).toBeLessThan(1)
  })

  it('tilbakestiller håndtak og geometri', () => {
    let mesh = createMesh(3, 3, () => ({ l: 0.5, c: 0.1, h: 0 }))
    mesh = setHandle(mesh, 4, 'u', { x: 0.1, y: 0.1 })
    expect(mesh.nodes[4].handles.u).not.toBeNull()
    expect(resetHandles(mesh, 4, ['u']).nodes[4].handles.u).toBeNull()
    mesh = moveNode(mesh, 4, { x: 0.6, y: 0.4 })
    const reset = resetGeometry(mesh)
    reset.nodes.forEach((n, i) => {
      expect(n.position).toEqual(regularPosition(reset, Math.floor(i / 3), i % 3))
      expect(n.handles).toEqual({ u: null, v: null })
    })
  })

  it('setter fargen på ett punkt uten å endre de andre', () => {
    const mesh = randomColorMesh(3, 3, 4)
    const next = setNodeColor(mesh, 2, { l: 0.1, c: 0, h: 0 })
    expect(next.nodes[2].color).toEqual({ l: 0.1, c: 0, h: 0 })
    expect(next.nodes.filter((_, i) => i !== 2)).toEqual(mesh.nodes.filter((_, i) => i !== 2))
  })

  it('bevarer utseendet når rutenettet får flere eller færre punkter', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const mesh = randomlyEditedMesh(3, 3, seed, 6, false)
      for (const [rows, cols] of [[5, 5], [2, 4], [6, 3]]) {
        const next = resizeGrid(mesh, rows, cols)
        expect(next.nodes).toHaveLength(rows * cols)
        expect(isMeshValid(next)).toBe(true)
        // Hjørnefargene er de samme som før.
        const corner = (m: typeof mesh, r: number, c: number) => m.nodes[r * m.cols + c].color
        for (const [r0, c0, r1, c1] of [[0, 0, 0, 0], [2, 2, rows - 1, cols - 1]]) {
          expect(corner(next, r1, c1).l).toBeCloseTo(corner(mesh, r0, c0).l, 5)
        }
        // Et nytt punkt ligger der den gamle flaten var, og har fargen den gamle gradienten hadde der.
        if (rows === 5 && cols === 5) {
          const f = staticFrame(mesh)
          const p = evaluatePatch(patchControlPoints(f, f.positions, f.handles, 0, 0), 0.5, 0.5)
          expect(next.nodes[1 * 5 + 1].position.x).toBeCloseTo(p.x, 10)
          const lab = sampleColor(buildColorGrid(3, 3, mesh.nodes.map((n) => n.color)), 0.5, 0.5, 'smooth')
          expect(next.nodes[6].color.l).toBeCloseTo(lab.l, 5)
        }
      }
    }
  })
})
