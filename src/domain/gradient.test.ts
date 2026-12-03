import { describe, expect, it } from 'vitest'
import { BLACK, MIN_TEXT_CONTRAST, PALETTE, WHITE, bestTextColor, relativeLuminance } from './color'
import {
  DEFAULT_GRADIENT_ANGLE,
  DEFAULT_TRANSITION_MIDPOINT,
  MAX_GRADIENT_STOPS,
  distributeGradientStops,
  gradientColorAt,
  gradientLuminanceRange,
  gradientRefusal,
  gradientSurface,
  visibleSurfaceRegion,
  gradientTextChoice,
  linearGradientLine,
  normalizeGradient,
  radialExtent,
  reverseGradient,
  rgbLuminance,
  rgbToHex,
  transitionPositionForWeight,
  transitionWeight,
  type Gradient,
  type GradientInput,
  type Rgb,
} from './gradient'

/** Deterministisk tilfeldighet, så en feil alltid kan gjentas. */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function randomHex(random: () => number): string {
  return rgbToHex({ r: random() * 255, g: random() * 255, b: random() * 255 })
}

/** En vilkårlig gyldig gradient: 2–12 farger, intervaller, midtpunkter, type og flate. */
function randomGradient(random: () => number): Gradient {
  const count = 2 + Math.floor(random() * 11)
  const cuts = Array.from({ length: count * 2 }, () => Math.round(random() * 10000) / 100).sort((a, b) => a - b)
  // Noen ganger skarpe overganger og punkter: del av regelen som skal holde.
  if (random() < 0.3) cuts[2] = cuts[1]
  if (random() < 0.3) cuts[1] = cuts[0]
  const stops = Array.from({ length: count }, (_, i) => ({
    color: randomHex(random),
    start: cuts[i * 2],
    end: cuts[i * 2 + 1],
  }))
  const input: GradientInput = {
    type: random() < 0.5 ? 'linear' : 'radial',
    stops,
    midpoints: Array.from({ length: count - 1 }, () => 1 + random() * 98),
    angle: random() * 720 - 360,
    center: { x: random() * 100, y: random() * 100 },
    aspectRatio: random() < 0.4 ? null : random() < 0.5 ? 1 : 0.05 + random() * 20,
  }
  const result = normalizeGradient(input)
  if (!result.ok) throw new Error(result.message)
  return result.value
}

function gradient(input: Partial<GradientInput> & Pick<GradientInput, 'stops'>): Gradient {
  const result = normalizeGradient({ type: 'linear', ...input })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

const sameRgb = (a: Rgb, b: Rgb, tolerance = 1e-6) =>
  Math.abs(a.r - b.r) <= tolerance && Math.abs(a.g - b.g) <= tolerance && Math.abs(a.b - b.b) <= tolerance

describe('normalizeGradient', () => {
  it('gives every missing value one explicit default', () => {
    const result = normalizeGradient({ type: 'linear', stops: [{ color: '#ABC' }, { color: '#102030' }, { color: '#fff' }] })
    expect(result).toEqual({
      ok: true,
      value: {
        type: 'linear',
        angle: DEFAULT_GRADIENT_ANGLE,
        stops: [
          { color: '#aabbcc', start: 0, end: 0 },
          { color: '#102030', start: 50, end: 50 },
          { color: '#ffffff', start: 100, end: 100 },
        ],
        midpoints: [50, 50],
        aspectRatio: null,
      },
    })
    const radial = normalizeGradient({ type: 'radial', stops: [{ color: '#000' }, { color: '#fff' }] })
    expect(radial.ok && radial.value.type === 'radial' && radial.value.center).toEqual({ x: 50, y: 50 })
  })

  it('places colours without a position evenly between the neighbours that have one', () => {
    const g = gradient({
      stops: [{ color: '#000' }, { color: '#111', start: 20, end: 30 }, { color: '#222' }, { color: '#333' }, { color: '#444', position: 90 }],
    })
    expect(g.stops.map((stop) => [stop.start, stop.end])).toEqual([[0, 0], [20, 30], [50, 50], [70, 70], [90, 100]])
  })

  it('writes the ends of the axis the one way they can be written', () => {
    const g = gradient({ stops: [{ color: '#000', start: 10, end: 20 }, { color: '#fff', start: 60, end: 70 }] })
    expect(g.stops[0]).toMatchObject({ start: 0, end: 20 })
    expect(g.stops[1]).toMatchObject({ start: 60, end: 100 })
  })

  it('gives a sharp transition the even midpoint, since it has nothing to shift', () => {
    const g = gradient({
      stops: [{ color: '#000', start: 0, end: 50 }, { color: '#fff', start: 50, end: 100 }],
      midpoints: [20],
    })
    expect(g.midpoints).toEqual([DEFAULT_TRANSITION_MIDPOINT])
  })

  it('turns any angle into the one between 0 and 360', () => {
    for (const [given, expected] of [[-90, 270], [360, 0], [725, 5], [359.999, 0], [45.678, 45.68]] as const) {
      const g = gradient({ stops: [{ color: '#000' }, { color: '#fff' }], angle: given })
      expect(g.type === 'linear' ? g.angle : null).toBe(expected)
    }
  })

  it('refuses what is not a gradient instead of guessing', () => {
    const two = [{ color: '#000' }, { color: '#fff' }]
    const refused: unknown[] = [
      null,
      'linear-gradient(red, blue)',
      { type: 'conic', stops: two },
      { type: 'linear', stops: [{ color: '#000' }] },
      { type: 'linear', stops: Array.from({ length: MAX_GRADIENT_STOPS + 1 }, () => ({ color: '#000' })) },
      { type: 'linear', stops: [{ color: 'red' }, { color: '#fff' }] },
      { type: 'linear', stops: [{ color: '#000', start: -1 }, { color: '#fff' }] },
      { type: 'linear', stops: [{ color: '#000', start: 50, end: 40 }, { color: '#fff' }] },
      { type: 'linear', stops: [{ color: '#000', end: 60 }, { color: '#fff', start: 40 }] },
      { type: 'linear', stops: two, midpoints: [0] },
      { type: 'linear', stops: two, midpoints: [100] },
      { type: 'linear', stops: two, midpoints: [50, 50] },
      { type: 'linear', stops: two, angle: Number.NaN },
      { type: 'linear', stops: two, aspectRatio: 0 },
      { type: 'linear', stops: two, aspectRatio: 1000 },
      { type: 'radial', stops: two, center: { x: 120, y: 50 } },
      // Feil type er ugyldig, ikke «utelatt»: bare det som mangler, får en standardverdi.
      { type: 'linear', stops: two, angle: null },
      { type: 'linear', stops: two, angle: '90' },
      { type: 'linear', stops: two, midpoints: null },
      { type: 'linear', stops: two, midpoints: [null] },
      { type: 'linear', stops: two, aspectRatio: '1' },
      { type: 'radial', stops: two, center: 'ugyldig' },
      { type: 'radial', stops: two, center: null },
      { type: 'radial', stops: two, center: [50, 50] },
      { type: 'radial', stops: two, center: { x: null, y: 50 } },
      { type: 'radial', stops: two, center: { x: 50, y: '50' } },
      { type: 'linear', stops: [{ color: '#000', start: null }, { color: '#fff' }] },
      { type: 'linear', stops: [{ color: '#000', position: '10' }, { color: '#fff' }] },
      // Et punkt og et intervall som sier noe annet.
      { type: 'linear', stops: [{ color: '#000', position: 10, start: 5 }, { color: '#fff' }] },
      { type: 'linear', stops: [{ color: '#000', position: 10, end: 20 }, { color: '#fff' }] },
    ]
    for (const input of refused) expect(normalizeGradient(input).ok, JSON.stringify(input)).toBe(false)
  })

  it('takes a default only for what is left out, and accepts a point that agrees with itself', () => {
    const two = [{ color: '#000' }, { color: '#fff' }]
    expect(normalizeGradient({ type: 'linear', stops: two })).toMatchObject({ ok: true, value: { angle: 180 } })
    expect(normalizeGradient({ type: 'radial', stops: two, center: {} })).toMatchObject({
      ok: true,
      value: { center: { x: 50, y: 50 } },
    })
    expect(normalizeGradient({ type: 'radial', stops: two, center: { y: 20 } })).toMatchObject({
      ok: true,
      value: { center: { x: 50, y: 20 } },
    })
    expect(normalizeGradient({ type: 'linear', stops: two, aspectRatio: null })).toMatchObject({
      ok: true,
      value: { aspectRatio: null },
    })
    const point = normalizeGradient({
      type: 'linear',
      stops: [{ color: '#000', position: 10, start: 10, end: 10 }, { color: '#fff' }],
    })
    expect(point.ok).toBe(true)
  })

  it('always gives a valid gradient, and normalising it again changes nothing', () => {
    const random = makeRandom(7)
    for (let i = 0; i < 500; i++) {
      const g = randomGradient(random)
      expect(gradientRefusal(g)).toBeNull()
      expect(normalizeGradient(g)).toEqual({ ok: true, value: g })
    }
  })
})

describe('gradientRefusal', () => {
  const valid = gradient({ stops: [{ color: '#000' }, { color: '#fff' }] })

  it('accepts only the normalised form', () => {
    expect(gradientRefusal(valid)).toBeNull()
    expect(gradientRefusal({ ...valid, stops: [{ ...valid.stops[0], start: 5 }, valid.stops[1]] })).not.toBeNull()
    expect(gradientRefusal({ ...valid, stops: [valid.stops[0], { ...valid.stops[1], end: 90 }] })).not.toBeNull()
    expect(gradientRefusal({ ...valid, stops: [{ ...valid.stops[0], color: '#FFF' }, valid.stops[1]] })).not.toBeNull()
    expect(gradientRefusal({ ...valid, midpoints: [] })).not.toBeNull()
    expect(gradientRefusal({ ...valid, angle: 360 } as Gradient)).not.toBeNull()
  })

  it('accepts each number only with the fixed precision normalising gives it', () => {
    const halves = gradient({ stops: [{ color: '#000', start: 0, end: 40 }, { color: '#fff', start: 60 }] })
    expect(gradientRefusal({ ...halves, stops: [{ ...halves.stops[0], end: 12.345 }, halves.stops[1]] })).not.toBeNull()
    expect(gradientRefusal({ ...halves, midpoints: [33.333] })).not.toBeNull()
    expect(gradientRefusal({ ...halves, angle: 45.001 } as Gradient)).not.toBeNull()
    expect(gradientRefusal({ ...halves, aspectRatio: 1.23456 })).not.toBeNull()
    const radial = gradient({ type: 'radial', stops: [{ color: '#000' }, { color: '#fff' }] })
    expect(gradientRefusal({ ...radial, center: { x: 10.005, y: 50 } } as Gradient)).not.toBeNull()
    // Det normaliseringen skriver, er alltid godtatt.
    const loose = gradient({
      stops: [{ color: '#000', start: 0, end: 12.345 }, { color: '#fff', start: 60.001 }],
      midpoints: [33.333],
      angle: 45.001,
      aspectRatio: 1.23456,
    })
    expect(gradientRefusal(loose)).toBeNull()
    expect(loose.stops[0].end).toBe(12.35)
  })
})

describe('gradientColorAt', () => {
  it('is the colour itself inside its interval, and a sRGB mix in a transition', () => {
    const g = gradient({
      stops: [{ color: '#000000', start: 0, end: 20 }, { color: '#ffffff', start: 60, end: 100 }],
    })
    expect(gradientColorAt(g, 0)).toEqual({ r: 0, g: 0, b: 0 })
    expect(gradientColorAt(g, 20)).toEqual({ r: 0, g: 0, b: 0 })
    expect(sameRgb(gradientColorAt(g, 40), { r: 127.5, g: 127.5, b: 127.5 })).toBe(true)
    expect(gradientColorAt(g, 60)).toEqual({ r: 255, g: 255, b: 255 })
    expect(gradientColorAt(g, 100)).toEqual({ r: 255, g: 255, b: 255 })
  })

  it('mixes 50:50 exactly at the midpoint, wherever the midpoint is', () => {
    for (const midpoint of [5, 25, 50, 75, 95]) {
      const g = gradient({
        stops: [{ color: '#000000', start: 0, end: 10 }, { color: '#ff0000', start: 90, end: 100 }],
        midpoints: [midpoint],
      })
      const at = 10 + (80 * midpoint) / 100
      expect(gradientColorAt(g, at).r).toBeCloseTo(127.5, 6)
    }
  })

  it('jumps at a sharp transition', () => {
    const g = gradient({ stops: [{ color: '#000000', start: 0, end: 50 }, { color: '#ffffff', start: 50, end: 100 }] })
    expect(gradientColorAt(g, 49.999).r).toBe(0)
    expect(gradientColorAt(g, 50.001).r).toBe(255)
  })

  it('follows one smooth, rising curve whose inverse undoes it, and is a straight line at 50', () => {
    for (const midpoint of [0.01, 3, 20, 50, 80, 97, 99.99]) {
      let previous = -1
      for (let t = 0; t <= 1.000001; t += 0.05) {
        const weight = transitionWeight(t, midpoint)
        expect(weight).toBeGreaterThan(previous)
        previous = weight
        if (midpoint === 50) expect(weight).toBeCloseTo(t, 12)
        expect(transitionPositionForWeight(weight, midpoint)).toBeCloseTo(t, 9)
      }
      expect(transitionWeight(midpoint / 100, midpoint)).toBeCloseTo(0.5, 12)
    }
  })

  it('reads the same backwards with the midpoint mirrored', () => {
    for (const midpoint of [1, 10, 33.33, 50, 72.5, 99]) {
      for (let t = 0; t <= 1; t += 0.01) {
        expect(1 - transitionWeight(1 - t, midpoint)).toBeCloseTo(transitionWeight(t, 100 - midpoint), 12)
      }
    }
  })
})

describe('reverseGradient', () => {
  it('mirrors every interval and midpoint, and twice is the original', () => {
    const random = makeRandom(11)
    for (let i = 0; i < 200; i++) {
      const g = randomGradient(random)
      const reversed = reverseGradient(g)
      expect(gradientRefusal(reversed)).toBeNull()
      expect(reverseGradient(reversed)).toEqual(g)
      const n = g.stops.length
      g.stops.forEach((stop, k) => {
        expect(reversed.stops[n - 1 - k].color).toBe(stop.color)
        if (k > 0) expect(reversed.stops[n - 1 - k].end).toBeCloseTo(100 - stop.start, 9)
        if (k < n - 1) expect(reversed.stops[n - 1 - k].start).toBeCloseTo(100 - stop.end, 9)
      })
    }
  })

  it('mirrors the whole colour course, also with shifted midpoints', () => {
    const random = makeRandom(12)
    for (let i = 0; i < 100; i++) {
      const g = randomGradient(random)
      const reversed = reverseGradient(g)
      for (let p = 0.25; p < 100; p += 0.5) {
        // I selve kanten av et intervall bestemmer bare hvilken side som teller.
        if (g.stops.some((stop) => Math.abs(stop.start - p) < 1e-9 || Math.abs(stop.end - p) < 1e-9)) continue
        expect(sameRgb(gradientColorAt(g, p), gradientColorAt(reversed, 100 - p), 1e-6)).toBe(true)
      }
    }
  })

  it('draws black→white with midpoint 10 and its reverse as mirror images', () => {
    const g = gradient({ stops: [{ color: '#000000' }, { color: '#ffffff' }], midpoints: [10] })
    const reversed = reverseGradient(g)
    expect(reversed.midpoints).toEqual([90])
    for (const p of [5, 10, 25, 50, 75, 90, 95]) {
      expect(gradientColorAt(reversed, 100 - p).r).toBeCloseTo(gradientColorAt(g, p).r, 9)
    }
  })
})

describe('distributeGradientStops', () => {
  it('keeps the colours and their widths, and spaces the transitions evenly', () => {
    const g = gradient({
      stops: [
        { color: '#000', start: 0, end: 10 },
        { color: '#111', start: 12, end: 22 },
        { color: '#222', start: 80, end: 85 },
        { color: '#333', start: 99, end: 100 },
      ],
    })
    const even = distributeGradientStops(g)
    expect(gradientRefusal(even)).toBeNull()
    expect(even.stops.map((stop) => stop.color)).toEqual(g.stops.map((stop) => stop.color))
    expect(even.stops.map((stop) => +(stop.end - stop.start).toFixed(2))).toEqual([10, 10, 5, 1])
    const gaps = even.stops.slice(1).map((stop, i) => stop.start - even.stops[i].end)
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(0.02)
  })

  it('keeps decimal intervals that fill the axis, even where floating-point sums overshoot', () => {
    // 2,09 + 32,14 + 65,77 er 100,00000000000001 i flyttall.
    const three = gradient({
      stops: [
        { color: '#000', start: 0, end: 2.09 },
        { color: '#888', start: 2.09, end: 34.23 },
        { color: '#fff', start: 34.23, end: 100 },
      ],
    })
    const even = distributeGradientStops(three)
    expect(even.stops).toEqual(three.stops)
    expect(gradientRefusal(even)).toBeNull()
    const random = makeRandom(21)
    for (let i = 0; i < 200; i++) {
      const cuts = [0, ...Array.from({ length: 4 }, () => Math.round(random() * 10000) / 100).sort((a, b) => a - b), 100]
      const touching = gradient({
        stops: cuts.slice(0, -1).map((start, k) => ({ color: '#123456', start, end: cuts[k + 1] })),
      })
      expect(distributeGradientStops(touching).stops).toEqual(touching.stops)
    }
  })

  it('keeps intervals that fill the axis exactly, as sharp transitions', () => {
    const halves = gradient({
      stops: [
        { color: '#000', start: 0, end: 30 },
        { color: '#fff', start: 40, end: 100 },
      ],
    })
    const sharp = distributeGradientStops({ ...halves, stops: [{ ...halves.stops[0], end: 40 }, halves.stops[1]] })
    expect(sharp.stops).toEqual([
      { color: '#000000', start: 0, end: 40 },
      { color: '#ffffff', start: 40, end: 100 },
    ])
    expect(sharp.midpoints).toEqual([50])
  })

  it('always gives a valid gradient', () => {
    const random = makeRandom(5)
    for (let i = 0; i < 200; i++) expect(gradientRefusal(distributeGradientStops(randomGradient(random)))).toBeNull()
  })
})

describe('contrast', () => {
  it('finds the darkest mix inside a transition, not only at the colours', () => {
    // Rødt og grønt blandet i sRGB er mørkere enn begge.
    const g = gradient({ stops: [{ color: '#ff0000' }, { color: '#00ff00' }] })
    const { min } = gradientLuminanceRange(g)
    expect(min).toBeLessThan(relativeLuminance('#ff0000'))
    expect(min).toBeLessThan(relativeLuminance('#00ff00'))
  })

  it('never overstates the lowest contrast against any colour the gradient draws', () => {
    const random = makeRandom(3)
    for (let i = 0; i < 300; i++) {
      const g = randomGradient(random)
      const choice = gradientTextChoice(g)
      let sampledMin = Infinity
      for (let p = 0; p <= 100; p += 0.1) {
        const luminance = rgbLuminance(gradientColorAt(g, p))
        const contrast = choice.text === WHITE ? 1.05 / (luminance + 0.05) : (luminance + 0.05) / 0.05
        sampledMin = Math.min(sampledMin, contrast)
      }
      // Aldri høyere enn det som faktisk tegnes …
      expect(choice.minContrast).toBeLessThanOrEqual(sampledMin + 1e-9)
      // … og konservativ uten å være grovt pessimistisk.
      expect(sampledMin - choice.minContrast).toBeLessThan(0.5)
    }
  })

  it('picks the text colour with the highest lowest contrast', () => {
    const random = makeRandom(9)
    for (let i = 0; i < 200; i++) {
      const g = randomGradient(random)
      if (g.stops.every((stop) => stop.color === g.stops[0].color)) continue
      const { min, max } = gradientLuminanceRange(g)
      const black = (min + 0.05) / 0.05
      const white = 1.05 / (max + 0.05)
      const choice = gradientTextChoice(g)
      const best = Math.max(black, white)
      if (best >= MIN_TEXT_CONTRAST) {
        expect(choice).toMatchObject({ text: white > black ? WHITE : BLACK, sufficient: true, outline: false })
        expect(choice.minContrast).toBeCloseTo(best, 9)
      } else {
        // Verken svart eller hvit holder: hvit tekst med kontur, og kontrasten er den hvite tekstens.
        expect(choice).toMatchObject({ text: WHITE, sufficient: false, outline: true })
        expect(choice.minContrast).toBeCloseTo(white, 9)
      }
    }
  })

  it('follows the solid-colour rule unchanged for a gradient of one colour', () => {
    for (const color of PALETTE.flat()) {
      const g = gradient({ stops: [{ color }, { color }] })
      expect(gradientTextChoice(g).text).toBe(bestTextColor(color))
    }
  })

  it('says when neither black nor white is legible across the whole gradient', () => {
    const g = gradient({ stops: [{ color: '#000000' }, { color: '#ffffff' }] })
    expect(gradientTextChoice(g)).toMatchObject({ sufficient: false })
    const dark = gradient({ stops: [{ color: '#102030' }, { color: '#203040' }] })
    expect(gradientTextChoice(dark)).toMatchObject({ text: WHITE, sufficient: true })
  })

  it('ignores a sharp transition, which draws no mixes', () => {
    const sharp = gradient({ stops: [{ color: '#ff0000', start: 0, end: 50 }, { color: '#00ff00', start: 50, end: 100 }] })
    expect(gradientLuminanceRange(sharp).min).toBeCloseTo(
      Math.min(rgbLuminance({ r: 255, g: 0, b: 0 }), rgbLuminance({ r: 0, g: 255, b: 0 })),
      12,
    )
  })
})

describe('geometry', () => {
  it('covers the object with a surface of the requested proportions', () => {
    const random = makeRandom(13)
    for (let i = 0; i < 300; i++) {
      const width = 1 + random() * 2000
      const height = 1 + random() * 2000
      const ratio = 0.01 + random() * 50
      const surface = gradientSurface(ratio, width, height)
      expect(surface.width / surface.height).toBeCloseTo(ratio, 9)
      expect(surface.width).toBeGreaterThanOrEqual(width - 1e-9)
      expect(surface.height).toBeGreaterThanOrEqual(height - 1e-9)
      // Ikke større enn nødvendig: én side er objektets egen.
      expect(Math.min(surface.width - width, surface.height - height)).toBeCloseTo(0, 9)
    }
    expect(gradientSurface(null, 300, 100)).toEqual({ width: 300, height: 100 })
  })

  it('lays the linear line like CSS: through the centre, corners at 0 and 100 %', () => {
    const random = makeRandom(17)
    for (let i = 0; i < 300; i++) {
      const angle = random() * 360
      const width = 1 + random() * 1600
      const height = 1 + random() * 900
      const line = linearGradientLine(angle, width, height)
      const dx = (line.x2 - line.x1) / line.length
      const dy = (line.y2 - line.y1) / line.length
      const along = (x: number, y: number) => ((x - line.x1) * dx + (y - line.y1) * dy) / line.length
      const corners = [along(0, 0), along(width, 0), along(0, height), along(width, height)]
      expect(Math.min(...corners)).toBeCloseTo(0, 9)
      expect(Math.max(...corners)).toBeCloseTo(1, 9)
      expect((line.x1 + line.x2) / 2).toBeCloseTo(width / 2, 9)
    }
    // 90° peker mot høyre: linjen er bredden.
    expect(linearGradientLine(90, 400, 100)).toMatchObject({ length: 400 })
    // 0° peker opp: starten er nederst.
    const up = linearGradientLine(0, 400, 100)
    expect(up.y1).toBeCloseTo(100, 9)
    expect(up.y2).toBeCloseTo(0, 9)
  })

  it('reaches the farthest corner, in the surface’s own proportions', () => {
    expect(radialExtent({ x: 50, y: 50 })).toBeCloseTo(Math.SQRT1_2, 12)
    expect(radialExtent({ x: 0, y: 0 })).toBeCloseTo(Math.SQRT2, 12)
    expect(radialExtent({ x: 100, y: 50 })).toBeCloseTo(Math.hypot(1, 0.5), 12)
  })
})

describe('utsnittet av gradientflaten som synes på objektet', () => {
  it('er hele flaten når den følger objektet eller har samme proporsjoner', () => {
    expect(visibleSurfaceRegion(null, 16 / 9)).toEqual({ x: 0, y: 0, width: 1, height: 1 })
    expect(visibleSurfaceRegion(2, 2)).toEqual({ x: 0, y: 0, width: 1, height: 1 })
  })

  it('er det sentrerte utsnittet `cover` lar stå igjen, smalere eller bredere flate', () => {
    for (const objectAspect of [0.5, 1, 16 / 9, 4]) {
      for (const ratio of [0.25, 1, 3, 10]) {
        const region = visibleSurfaceRegion(ratio, objectAspect)
        const surface = gradientSurface(ratio, objectAspect * 100, 100)
        // Utsnittet er objektet, målt på flaten det dekkes av.
        expect(region.width).toBeCloseTo((objectAspect * 100) / surface.width, 9)
        expect(region.height).toBeCloseTo(100 / surface.height, 9)
        expect(Math.min(region.width, region.height)).toBeLessThanOrEqual(1)
        expect(Math.max(region.width, region.height)).toBeCloseTo(1, 9)
        expect(region.x).toBeCloseTo((1 - region.width) / 2, 9)
        expect(region.y).toBeCloseTo((1 - region.height) / 2, 9)
        // Med utsnittets proporsjoner på flaten er det objektets.
        expect((region.width * ratio) / region.height).toBeCloseTo(objectAspect, 9)
      }
    }
  })
})
