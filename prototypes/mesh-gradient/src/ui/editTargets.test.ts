import { describe, expect, it } from 'vitest'
import { createMesh, type MeshGradient } from '../../../../src/domain/mesh'
import { editTargets, type EditTarget } from './editTargets'
import { GRIP_MARGIN } from './handleGrip'
import { NODE_CORE, pickTarget, type HitTarget } from './hitTest'

const GREY = { l: 0.6, c: 0.05, h: 200 }
/** Fargeflaten på en telefon med gitt bredde, 16:9, med arbeidsmargen rundt. */
const phone = (screenWidth: number) => {
  const width = screenWidth - 2 * GRIP_MARGIN
  return { width, height: (width * 9) / 16 }
}

const same = (a: EditTarget | undefined, b: EditTarget) =>
  a?.kind === b.kind && (a.kind === 'node' ? a.index === (b as typeof a).index : a.grip === (b as typeof a).grip)

/** Trykk midt på hvert synlige punkt og hvert håndtaksgrep, med hvert punkt valgt etter tur. */
function expectEveryCentreHitsItself(mesh: MeshGradient, width: number, height: number) {
  for (let selected = 0; selected < mesh.nodes.length; selected++) {
    const { targets } = editTargets(mesh, selected, { nodes: true, handles: true }, width, height)
    for (const target of targets) expect(same(pickTarget(target.center, targets)?.value, target.value)).toBe(true)
  }
}

/** Et sted i målets treffsone der et trykk faktisk treffer det. */
function reachable(target: HitTarget<EditTarget>, targets: HitTarget<EditTarget>[]) {
  for (let r = 0; r <= target.radius; r += 1) {
    for (let a = 0; a < 2 * Math.PI; a += Math.PI / 8) {
      const p = { x: target.center.x + r * Math.cos(a), y: target.center.y + r * Math.sin(a) }
      if (same(pickTarget(p, targets)?.value, target.value)) return true
    }
  }
  return false
}

describe('trykk i forhåndsvisningen', () => {
  it('treffer alltid nabopunktet, ikke det valgte punktets håndtak, i et regulært 6 × 6-rutenett på mobil', () => {
    const mesh = createMesh(6, 6, () => GREY)
    for (const screen of [320, 360, 390, 412, 768]) {
      const { width, height } = phone(screen)
      expectEveryCentreHitsItself(mesh, width, height)
    }
  })

  it('gjelder også eksemplet fra gjennomgangen: 412 px bred skjerm, punktet under det valgte', () => {
    const mesh = createMesh(6, 6, () => GREY)
    const { width, height } = phone(412)
    const selected = 2 * 6 + 2
    const { targets, nodes, grips } = editTargets(mesh, selected, { nodes: true, handles: true }, width, height)
    const below = selected + 6
    expect(pickTarget(nodes[below], targets)?.value).toEqual({ kind: 'node', index: below })
    // Grepet nedover ligger mellom punktene og treffes selv.
    const down = grips.find((g) => g.item.axis === 'v' && g.item.sign === 1)!
    expect(Math.hypot(down.grip.x - nodes[below].x, down.grip.y - nodes[below].y)).toBeGreaterThan(NODE_CORE)
    expect(pickTarget(down.grip, targets)?.value).toEqual({ kind: 'handle', grip: down })
  })

  it('lar alle punkter og håndtak gripes også når punktene er presset tett sammen', () => {
    // Kolonnene presses mot venstre kant: de første ligger bare noen få piksler fra hverandre.
    const regular = createMesh(6, 6, () => GREY)
    const mesh: MeshGradient = {
      ...regular,
      nodes: regular.nodes.map((n) => ({ ...n, position: { x: n.position.x ** 2.5, y: n.position.y } })),
    }
    const { width, height } = phone(412)
    for (let selected = 0; selected < mesh.nodes.length; selected++) {
      const { targets, nodes } = editTargets(mesh, selected, { nodes: true, handles: true }, width, height)
      // Midten av hvert punkt treffer punktet selv.
      nodes.forEach((p, index) => expect(pickTarget(p, targets)?.value).toEqual({ kind: 'node', index }))
      // Hvert håndtak kan nås et sted i treffsonen sin.
      for (const t of targets) if (t.kind === 'handle') expect(reachable(t, targets)).toBe(true)
    }
  })

  it('griper ingenting uten synlige punkter og uten valgt punkt', () => {
    const mesh = createMesh(3, 3, () => GREY)
    const { targets } = editTargets(mesh, null, { nodes: false, handles: true }, 300, 170)
    expect(targets).toEqual([])
  })
})

describe('treffregler', () => {
  const node = (x: number, index: number): HitTarget<number> => ({ kind: 'node', center: { x, y: 0 }, radius: 18, value: index })
  const handle = (x: number, value: number, radius = 14): HitTarget<number> => ({ kind: 'handle', center: { x, y: 0 }, radius, value })

  it('gir punktets midte forrang foran et håndtak som ligger over', () => {
    expect(pickTarget({ x: 2, y: 0 }, [handle(0, 99), node(5, 1)])?.value).toBe(1)
  })

  it('deler overlappende treffsoner på midten', () => {
    const targets = [node(0, 1), handle(30, 99)]
    expect(pickTarget({ x: 14, y: 0 }, targets)?.value).toBe(1)
    expect(pickTarget({ x: 16, y: 0 }, targets)?.value).toBe(99)
    expect(pickTarget({ x: 60, y: 0 }, targets)).toBeNull()
  })
})
