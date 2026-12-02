import { describe, expect, it } from 'vitest'
import { GRIP_MARGIN, handleGrip, HIT_RADIUS } from './handleGrip'

/** Den synlige midten av et valgt punkt (ringen har radius 10). */
const NODE_CORE = 9
const [W, H] = [370, 208]

describe('grep for håndtak', () => {
  it('dekker aldri punktets midte, og speilede håndtak overlapper aldri, uansett lengde og plassering', () => {
    for (const node of [{ x: 185, y: 104 }, { x: 0, y: 8.32 }, { x: W, y: H }, { x: 74, y: 0 }, { x: 300, y: 200 }]) {
      for (const length of [0, 0.5, 2, 4.16, 8, 14, 20, 30, 80, 400]) {
        for (const angle of [0, 0.7, Math.PI / 2, 2.5, -Math.PI / 2, 4]) {
          const dir = { x: Math.cos(angle), y: Math.sin(angle) }
          const at = (s: number) => ({ x: node.x + s * dir.x * length, y: node.y + s * dir.y * length })
          const plus = handleGrip(node, at(1), dir, W, H)
          const minus = handleGrip(node, at(-1), { x: -dir.x, y: -dir.y }, W, H)
          for (const g of [plus, minus]) {
            expect(Math.hypot(g.grip.x - node.x, g.grip.y - node.y) - g.radius).toBeGreaterThanOrEqual(NODE_CORE)
            expect(g.radius).toBeLessThanOrEqual(HIT_RADIUS)
            // Hele treffsonen ligger på betjeningsflaten, så grepet kan alltid nås.
            expect(g.grip.x - g.radius).toBeGreaterThanOrEqual(-GRIP_MARGIN)
            expect(g.grip.y - g.radius).toBeGreaterThanOrEqual(-GRIP_MARGIN)
            expect(g.grip.x + g.radius).toBeLessThanOrEqual(W + GRIP_MARGIN)
            expect(g.grip.y + g.radius).toBeLessThanOrEqual(H + GRIP_MARGIN)
          }
          if (length < 30) {
            expect(Math.hypot(plus.grip.x - minus.grip.x, plus.grip.y - minus.grip.y)).toBeGreaterThanOrEqual(plus.radius + minus.radius)
          }
        }
      }
    }
  })

  it('griper lange håndtak der de ender', () => {
    const g = handleGrip({ x: 100, y: 100 }, { x: 160, y: 100 }, { x: 1, y: 0 }, W, H)
    expect(g.grip).toEqual({ x: 160, y: 100 })
    expect(g.radius).toBe(HIT_RADIUS)
  })

  it('legger grepet til et kort håndtak mot kanten utenfor fargeflaten, men innenfor betjeningsflaten', () => {
    // Eksemplet fra gjennomgangen: punkt på y = 8,32 px, håndtak 4,16 px oppover.
    const g = handleGrip({ x: 74, y: 8.32 }, { x: 74, y: 4.16 }, { x: 0, y: -1 }, W, H)
    expect(g.grip.y).toBeCloseTo(8.32 - 24, 6)
    expect(g.grip.y - g.radius).toBeGreaterThanOrEqual(-GRIP_MARGIN)
  })
})
