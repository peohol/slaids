import { describe, expect, it } from 'vitest'
import { gradientColorAt, gradientRefusal, normalizeGradient, type Gradient, type GradientInput } from './gradient'
import {
  addStop,
  angleTowards,
  moveStop,
  moveStopEdge,
  moveStopOrder,
  moveTransition,
  removeStop,
  roomiestPosition,
  setAngle,
  setAspectRatio,
  setCenter,
  setGradientType,
  setMidpoint,
  setStopColor,
  setStopInterval,
  stopHandlePosition,
} from './gradientEdit'

function gradient(input: Partial<GradientInput> & Pick<GradientInput, 'stops'>): Gradient {
  const result = normalizeGradient({ type: 'linear', ...input })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

/** Svart 0–10, rød 30–40, blå 60, hvit 80–100. */
const four = gradient({
  stops: [
    { color: '#000000', start: 0, end: 10 },
    { color: '#ff0000', start: 30, end: 40 },
    { color: '#0000ff', position: 60 },
    { color: '#ffffff', start: 80, end: 100 },
  ],
  midpoints: [30, 50, 70],
})

const intervals = (g: Gradient) => g.stops.map((stop) => [stop.start, stop.end])

function makeRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0x100000000
  }
}

describe('moving colours', () => {
  it('moves an interval as a whole, and stops at the neighbours', () => {
    expect(intervals(moveStop(four, 1, 5))[1]).toEqual([35, 45])
    expect(intervals(moveStop(four, 1, -50))[1]).toEqual([10, 20])
    expect(intervals(moveStop(four, 1, 50))[1]).toEqual([50, 60])
    expect(intervals(moveStop(four, 2, 100))[2]).toEqual([80, 80])
  })

  it('moves only the free edge of the first and the last colour', () => {
    expect(intervals(moveStop(four, 0, 5))[0]).toEqual([0, 15])
    expect(intervals(moveStop(four, 0, -50))[0]).toEqual([0, 0])
    expect(intervals(moveStop(four, 3, -5))[3]).toEqual([75, 100])
    expect(intervals(moveStop(four, 3, 50))[3]).toEqual([100, 100])
  })

  it('places each handle over what a drag of it moves', () => {
    expect([0, 1, 2, 3].map((i) => stopHandlePosition(four, i))).toEqual([10, 35, 60, 80])
  })

  it('moves one edge, within the colour and its neighbours', () => {
    expect(intervals(moveStopEdge(four, 1, 'start', 20))[1]).toEqual([20, 40])
    expect(intervals(moveStopEdge(four, 1, 'start', 50))[1]).toEqual([40, 40])
    expect(intervals(moveStopEdge(four, 1, 'end', 99))[1]).toEqual([30, 60])
    expect(intervals(moveStopEdge(four, 2, 'end', 70))[2]).toEqual([60, 70])
    // Aksens ender ligger fast.
    expect(moveStopEdge(four, 0, 'start', 5)).toBe(four)
    expect(moveStopEdge(four, 3, 'end', 90)).toBe(four)
  })

  it('sets an interval from numbers, inside its room', () => {
    expect(intervals(setStopInterval(four, 1, 15, 50))[1]).toEqual([15, 50])
    expect(intervals(setStopInterval(four, 1, 50, 15))[1]).toEqual([15, 50])
    expect(intervals(setStopInterval(four, 1, -5, 200))[1]).toEqual([10, 60])
  })

  it('moves a whole transition, until a colour it borders is a point', () => {
    const moved = moveTransition(four, 0, 5)
    expect(intervals(moved).slice(0, 2)).toEqual([
      [0, 15],
      [35, 40],
    ])
    expect(moved.midpoints[0]).toBe(30)
    expect(intervals(moveTransition(four, 0, 50)).slice(0, 2)).toEqual([
      [0, 20],
      [40, 40],
    ])
    expect(intervals(moveTransition(four, 0, -50)).slice(0, 2)).toEqual([
      [0, 0],
      [20, 40],
    ])
  })

  it('moves a midpoint only where there is a transition to move it in', () => {
    expect(setMidpoint(four, 0, 80).midpoints[0]).toBe(80)
    expect(setMidpoint(four, 0, 0).midpoints[0]).toBe(0.01)
    expect(setMidpoint(four, 0, 100).midpoints[0]).toBe(99.99)
    const sharp = gradient({ stops: [{ color: '#000', end: 50 }, { color: '#fff', start: 50 }] })
    expect(setMidpoint(sharp, 0, 20)).toBe(sharp)
  })

  it('never crosses a neighbour or breaks the one way of writing a gradient, whatever is dragged', () => {
    const random = makeRandom(3)
    let g: Gradient = four
    for (let step = 0; step < 2000; step++) {
      const i = Math.floor(random() * g.stops.length)
      const delta = (random() - 0.5) * 80
      const action = Math.floor(random() * 5)
      if (action === 0) g = moveStop(g, i, delta)
      else if (action === 1) g = moveStopEdge(g, i, random() < 0.5 ? 'start' : 'end', random() * 100)
      else if (action === 2 && i < g.stops.length - 1) g = moveTransition(g, i, delta)
      else if (action === 3 && i < g.stops.length - 1) g = setMidpoint(g, i, random() * 100)
      else g = setStopInterval(g, i, random() * 100, random() * 100)
      expect(gradientRefusal(g)).toBeNull()
      expect(g.stops.map((stop) => stop.color)).toEqual(four.stops.map((stop) => stop.color))
    }
  })
})

describe('adding and removing colours', () => {
  it('adds a colour in a transition without changing how the gradient looks', () => {
    const { gradient: added, index } = addStop(four, 20)
    expect(index).toBe(1)
    expect(added.stops).toHaveLength(5)
    expect(added.stops[1].start).toBe(20)
    for (let p = 0; p <= 100; p += 0.5) {
      const before = gradientColorAt(four, p)
      const after = gradientColorAt(added, p)
      // Fargen lagres som hex og midtpunktene med to desimaler.
      expect(Math.abs(before.r - after.r) + Math.abs(before.g - after.g) + Math.abs(before.b - after.b)).toBeLessThan(3)
    }
  })

  it('splits an interval in two of the same colour', () => {
    const { gradient: split, index } = addStop(four, 35)
    expect(index).toBe(2)
    expect(intervals(split).slice(1, 3)).toEqual([
      [30, 35],
      [35, 40],
    ])
    expect(split.stops[2].color).toBe('#ff0000')
    expect(split.midpoints).toEqual([30, 50, 50, 70])
  })

  it('suggests the middle of the widest transition, or of the widest interval', () => {
    expect(roomiestPosition(four)).toBe(20)
    expect(roomiestPosition(moveStop(four, 2, -5))).toBe(67.5)
    const sharp = gradient({ stops: [{ color: '#000', end: 30 }, { color: '#fff', start: 30 }] })
    expect(roomiestPosition(sharp)).toBe(65)
  })

  it('removes a colour and lets its neighbours meet', () => {
    const middle = removeStop(four, 2)
    expect(middle.stops.map((stop) => stop.color)).toEqual(['#000000', '#ff0000', '#ffffff'])
    expect(middle.midpoints).toEqual([30, 50])
    const first = removeStop(four, 0)
    expect(intervals(first)[0]).toEqual([0, 40])
    expect(first.midpoints).toEqual([50, 70])
    const last = removeStop(four, 3)
    expect(intervals(last)[2]).toEqual([60, 100])
    const two = gradient({ stops: [{ color: '#000' }, { color: '#fff' }] })
    expect(removeStop(two, 0)).toBe(two)
  })

  it('orders the colours, leaving every place where it was', () => {
    const moved = moveStopOrder(four, 0, 2)
    expect(moved.stops.map((stop) => stop.color)).toEqual(['#ff0000', '#0000ff', '#000000', '#ffffff'])
    expect(intervals(moved)).toEqual(intervals(four))
    expect(moveStopOrder(four, 1, 1)).toBe(four)
  })

  it('recolours one colour', () => {
    expect(setStopColor(four, 2, '#00ff00').stops[2].color).toBe('#00ff00')
  })
})

describe('shape', () => {
  it('switches type with colours and transitions kept, and remembers the other shape', () => {
    const radial = setGradientType(four, 'radial')
    expect(radial).toMatchObject({ type: 'radial', center: { x: 50, y: 50 }, stops: four.stops })
    expect(setGradientType(radial, 'linear', { angle: 45 })).toMatchObject({ type: 'linear', angle: 45 })
    expect(setGradientType(four, 'radial', { center: { x: 10, y: 20 } })).toMatchObject({ center: { x: 10, y: 20 } })
    expect(setGradientType(four, 'linear')).toBe(four)
  })

  it('wraps an angle and keeps a centre inside the object', () => {
    expect(setAngle(four, -90)).toMatchObject({ angle: 270 })
    expect(setAngle(four, 360)).toMatchObject({ angle: 0 })
    const radial = setGradientType(four, 'radial')
    expect(setCenter(radial, { x: -10, y: 120.456 })).toMatchObject({ center: { x: 0, y: 100 } })
    expect(setAngle(radial, 45)).toBe(radial)
  })

  it('keeps proportions within the limits, or follows the object', () => {
    expect(setAspectRatio(four, 16 / 9).aspectRatio).toBe(1.7778)
    expect(setAspectRatio(four, 1000).aspectRatio).toBe(100)
    expect(setAspectRatio(four, 0).aspectRatio).toBe(0.01)
    expect(setAspectRatio({ ...four, aspectRatio: 1 }, null).aspectRatio).toBeNull()
  })

  it('reads an angle like CSS: up is 0, right is 90', () => {
    const centre = { x: 0, y: 0 }
    expect(angleTowards(centre, { x: 0, y: -1 })).toBe(0)
    expect(angleTowards(centre, { x: 1, y: 0 })).toBe(90)
    expect(angleTowards(centre, { x: 0, y: 1 })).toBe(180)
    expect(angleTowards(centre, { x: -1, y: 0 })).toBe(270)
  })
})
