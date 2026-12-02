import { describe, expect, it } from 'vitest'
import { handleGrip, HIT_RADIUS } from './handleGrip'

/** Den synlige midten av et valgt punkt (ringen har radius 10). */
const NODE_CORE = 9

describe('grep for håndtak', () => {
  it('dekker aldri punktets midte, og speilede håndtak overlapper aldri, uansett lengde', () => {
    const node = { x: 100, y: 100 }
    for (const length of [0, 0.5, 2, 4.16, 8, 14, 20, 30, 80]) {
      for (const angle of [0, 0.7, Math.PI / 2, 2.5]) {
        const dir = { x: Math.cos(angle), y: Math.sin(angle) }
        const plus = handleGrip(node, { x: node.x + dir.x * length, y: node.y + dir.y * length }, dir)
        const minus = handleGrip(node, { x: node.x - dir.x * length, y: node.y - dir.y * length }, { x: -dir.x, y: -dir.y })
        for (const g of [plus, minus]) {
          expect(Math.hypot(g.grip.x - node.x, g.grip.y - node.y) - g.radius).toBeGreaterThanOrEqual(NODE_CORE)
          expect(g.radius).toBeLessThanOrEqual(HIT_RADIUS)
        }
        expect(Math.hypot(plus.grip.x - minus.grip.x, plus.grip.y - minus.grip.y)).toBeGreaterThanOrEqual(plus.radius + minus.radius)
      }
    }
  })

  it('griper lange håndtak der de ender', () => {
    const g = handleGrip({ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 1, y: 0 })
    expect(g.grip).toEqual({ x: 60, y: 0 })
    expect(g.radius).toBe(HIT_RADIUS)
  })
})
