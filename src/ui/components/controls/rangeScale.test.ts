import { describe, expect, it } from 'vitest'
import { ladderScale, linearScale } from './rangeScale'

describe('ladderScale', () => {
  const blur = ladderScale([0, 1, 2, 4, 8, 16, 32])

  it('går i like lange steg på sporet, også når trinnene er ulike', () => {
    expect(blur.positions).toBe(7)
    expect([0, 1, 2, 3, 4, 5, 6].map(blur.valueAt)).toEqual([0, 1, 2, 4, 8, 16, 32])
    expect(blur.positionOf(16)).toBe(5)
    expect(blur.valueAt(99)).toBe(32)
    expect(blur.valueAt(-3)).toBe(0)
  })

  it('legger en verdi mellom trinn på nærmeste trinn, uten å kalle den et trinn', () => {
    expect(blur.snap(12)).toBe(8)
    expect(blur.snap(13)).toBe(16)
    expect(blur.isOnScale(12)).toBe(false)
    expect(blur.isOnScale(8)).toBe(true)
  })

  it('går til neste trinn i retningen, også fra en verdi mellom trinn', () => {
    expect(blur.step(4, 1, false)).toBe(8)
    expect(blur.step(4, -1, false)).toBe(2)
    expect(blur.step(12, 1, false)).toBe(16)
    expect(blur.step(12, -1, false)).toBe(8)
    expect(blur.step(32, 1, false)).toBe(32)
    expect(blur.step(0, -1, true)).toBe(0)
    expect(blur.step(0, 1, true)).toBe(32)
  })
})

describe('linearScale', () => {
  const percent = linearScale(0, 100, 10)

  it('har ett trinn mer enn antall steg, og runder til trinnet', () => {
    expect(percent.positions).toBe(11)
    expect(percent.valueAt(3)).toBe(30)
    expect(percent.snap(34)).toBe(30)
    expect(percent.snap(-5)).toBe(0)
    expect(percent.snap(140)).toBe(100)
  })

  it('kjenner igjen verdier utenfor trinnene', () => {
    expect(percent.isOnScale(55)).toBe(false)
    expect(percent.isOnScale(50)).toBe(true)
    expect(percent.isOnScale(110)).toBe(false)
  })

  it('går ett eller ti trinn med piltastene', () => {
    expect(percent.step(50, 1, false)).toBe(60)
    expect(percent.step(55, 1, false)).toBe(60)
    expect(percent.step(55, -1, false)).toBe(50)
    expect(percent.step(0, 1, true)).toBe(100)
  })

  it('gir eksakte desimaltall', () => {
    const factor = linearScale(1, 2, 0.1)
    expect([0, 1, 2, 3].map(factor.valueAt)).toEqual([1, 1.1, 1.2, 1.3])
    expect(factor.isOnScale(1.3)).toBe(true)
    expect(factor.step(1.2, 1, false)).toBe(1.3)
  })
})
