import { describe, expect, it, vi } from 'vitest'
import { staticFrame } from './animation'
import { isMeshValid, moveNode, resetGeometry, resetHandles, resizeDocument, resizeGrid, setHandle, setNodeColor } from './edit'
import { evaluatePatch, patchControlPoints } from './geometry'
import { createRandom } from './math'
import { MAX_CHROMA } from './color'
import { createDocument, createMesh, defaultAnimation, overrideKey, regularPosition, remapOverrides } from './model'
import { parseDocument, serializeDocument } from './serialize'
import { buildColorGrid, sampleColor } from './shading'
import { randomColorMesh, randomlyEditedMesh } from './testUtils'

// Egenskapstestene går gjennom tusenvis av bilder og redigeringer og tar et par
// sekunder alene; i hele testkjøringen deler de maskinen med de andre filene.
vi.setConfig({ testTimeout: 30_000 })

/** Lagrer og åpner gradienten igjen; feiler testen med lesefeilen hvis det ikke går. */
function reopens(mesh: ReturnType<typeof createMesh>) {
  const result = parseDocument(serializeDocument(createDocument('test', mesh, null)))
  expect(result.ok ? 'ok' : result.error).toBe('ok')
}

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

describe('endret rutenett', () => {
  it('holder fargene innenfor modellen, så gradienten alltid kan lagres og åpnes igjen', () => {
    // Myk blanding svinger over ytterpunktene: lyshet 1, 1, 0 gir 1,0625 i første nye punkt.
    const overshoot = createMesh(3, 3, (_r, c) => ({ l: [1, 1, 0][c], c: 0, h: 0 }))
    const wider = resizeGrid(overshoot, 3, 5)
    expect(Math.max(...wider.nodes.map((n) => n.color.l))).toBe(1)
    reopens(wider)
    // Ytterpunkter og mettede farger i tilfeldige rutenett, til alle størrelser.
    const random = createRandom(77)
    for (let trial = 0; trial < 12; trial++) {
      const extreme = () => ({ l: random() < 0.3 ? 0 : random() < 0.5 ? 1 : random(), c: random() < 0.5 ? MAX_CHROMA : random() * MAX_CHROMA, h: random() * 360 })
      const mesh = createMesh(2 + (trial % 3), 2 + ((trial + 1) % 3), extreme)
      for (const [rows, cols] of [[6, 6], [5, 3], [2, 6], [4, 4]]) {
        const next = resizeGrid(mesh, rows, cols)
        for (const { color } of next.nodes) {
          expect(color.l).toBeGreaterThanOrEqual(0)
          expect(color.l).toBeLessThanOrEqual(1)
          expect(color.c).toBeGreaterThanOrEqual(0)
          expect(color.c).toBeLessThanOrEqual(MAX_CHROMA)
        }
        reopens(next)
      }
    }
  })
})

describe('punktregler ved endret rutenett', () => {
  it('følger punktet når det finnes etterpå, og faller bort ellers', () => {
    const rules = { [overrideKey(1, 1)]: { locked: true }, [overrideKey(0, 2)]: { hue: 30 }, [overrideKey(5, 5)]: { hue: 1 } }
    // 3 × 3 → 5 × 5: midten blir (2, 2), hjørnet (0, 4); regelen for et punkt som aldri fantes, fjernes.
    expect(remapOverrides(rules, { rows: 3, cols: 3 }, { rows: 5, cols: 5 })).toEqual({
      overrides: { [overrideKey(2, 2)]: { locked: true }, [overrideKey(0, 4)]: { hue: 30 } },
      dropped: 1,
    })
    // 3 × 3 → 2 × 2: midten finnes ikke lenger.
    expect(remapOverrides(rules, { rows: 3, cols: 3 }, { rows: 2, cols: 2 })).toEqual({
      overrides: { [overrideKey(0, 1)]: { hue: 30 } },
      dropped: 2,
    })
  })

  it('endrer rutenett og punktregler sammen i en hel definisjon', () => {
    const animation = { ...defaultAnimation(3), overrides: { [overrideKey(1, 1)]: { locked: true } } }
    const doc = createDocument('x', randomColorMesh(3, 3, 2), animation)
    const { document, dropped } = resizeDocument(doc, 2, 3)
    expect(document.mesh.rows).toBe(2)
    expect(document.animation!.overrides).toEqual({})
    expect(dropped).toBe(1)
    expect(resizeDocument({ ...doc, animation: null }, 2, 2).dropped).toBe(0)
  })
})
