import { describe, expect, it } from 'vitest'
import { moveAxisDrag, startAxisDrag, type AxisDrag } from './axisLock'

/** Flytt i `steps` like store skritt, ett hvert 10. ms (eller `every`). */
function move(drag: AxisDrag, dx: number, dy: number, options: { shift?: boolean; steps?: number; every?: number } = {}): AxisDrag {
  const { shift = true, steps = 10, every = 10 } = options
  let current = drag
  for (let step = 0; step < steps; step += 1) {
    const { x, y, at } = current.last
    current = moveAxisDrag(current, { x: x + dx / steps, y: y + dy / steps, at: at + every }, shift)
  }
  return current
}

const start = (): AxisDrag => startAxisDrag({ x: 300, y: 200, at: 0 })

describe('akselåsen', () => {
  it('følger pekeren i begge retninger uten Shift', () => {
    const drag = move(start(), 80, -50, { shift: false })
    expect(drag.dx).toBeCloseTo(80)
    expect(drag.dy).toBeCloseTo(-50)
    expect(drag.axis).toBeNull()
  })

  it('låser til den aksen bevegelsen går langs', () => {
    const drag = move(start(), 100, 20)
    expect(drag.axis).toBe('x')
    expect(drag.dy).toBe(0)
    // Høyst det første skrittet går med til å finne retningen.
    expect(drag.dx).toBeGreaterThanOrEqual(90)
    expect(drag.dx).toBeLessThanOrEqual(100)
  })

  it('skifter akse midt i draget og beholder det som er nådd langs den forrige', () => {
    const across = move(start(), 200, 0, { steps: 20 })
    const down = move(across, 0, 300, { steps: 30 })
    expect(down.axis).toBe('y')
    // Det vannrette står: ingenting av det går tapt når låsen skifter.
    expect(down.dx).toBe(across.dx)
    expect(down.dy).toBeGreaterThan(180)
    const back = move(down, -200, 0, { steps: 20 })
    expect(back.axis).toBe('x')
    expect(back.dy).toBeGreaterThanOrEqual(down.dy)
    expect(back.dx).toBeLessThan(down.dx)
  })

  it('leser retningen av den siste bevegelsen, ikke av avstanden til startpunktet', () => {
    const across = move(start(), 900, 0, { steps: 60 })
    // 150 px ned er langt mindre enn 900 bort, men det er dit hånden går nå.
    expect(move(across, 0, 150, { steps: 15 }).axis).toBe('y')
  })

  it('hopper ikke når Shift trykkes eller slippes midt i draget', () => {
    let drag = move(start(), 60, 40, { shift: false })
    for (const shift of [true, false, true, false]) {
      const next = move(drag, 3, 2, { shift, steps: 1 })
      expect(Math.abs(next.dx - drag.dx)).toBeLessThanOrEqual(3 + 1e-9)
      expect(Math.abs(next.dy - drag.dy)).toBeLessThanOrEqual(2 + 1e-9)
      drag = next
    }
  })

  it('står på aksen sin når hånden går nær 45 grader', () => {
    let drag = move(start(), 100, 0)
    for (const [dx, dy] of [[50, 55], [55, 50], [45, 60], [60, 45]]) {
      drag = move(drag, dx, dy)
      expect(drag.axis).toBe('x')
    }
  })

  it('skifter ikke av skjelving på stedet', () => {
    let drag = move(start(), 100, 0)
    for (let tremor = 0; tremor < 30; tremor += 1) drag = move(drag, 0, tremor % 2 === 0 ? 4 : -4, { steps: 1, every: 40 })
    expect(drag.axis).toBe('x')
    expect(drag.dy).toBe(0)
  })

  it('finner retningen også når hånden går svært sakte', () => {
    // 20 px per sekund: bare 2 px på 100 ms.
    const slow = move(start(), 0, 40, { steps: 100, every: 20 })
    expect(slow.axis).toBe('y')
    expect(slow.dy).toBeGreaterThan(30)
    expect(slow.dx).toBe(0)
    const turned = move(slow, 40, 0, { steps: 100, every: 20 })
    expect(turned.axis).toBe('x')
    expect(turned.dy).toBeLessThanOrEqual(40 + 1e-9)
  })
})
