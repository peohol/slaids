import { describe, expect, it } from 'vitest'
import { horizontalNudge } from './insideViewport'

describe('en undermeny innenfor vinduet i bredden', () => {
  it('står der den er når den er innenfor', () => {
    expect(horizontalNudge(8, 200, 400, 8)).toBe(0)
    expect(horizontalNudge(192, 200, 400, 8)).toBe(0)
  })

  it('flyttes inn fra den kanten den stikker ut over', () => {
    expect(horizontalNudge(-96, 260, 390, 8)).toBe(104)
    expect(horizontalNudge(300, 200, 400, 8)).toBe(-108)
  })

  it('begynner ved venstre kant når den er bredere enn vinduet', () => {
    expect(horizontalNudge(-50, 500, 400, 8)).toBe(58)
    expect(horizontalNudge(100, 500, 400, 8)).toBe(-92)
  })
})
