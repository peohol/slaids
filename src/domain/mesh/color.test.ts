import { describe, expect, it } from 'vitest'
import {
  gamutMapOklab,
  gamutMapOklch,
  hexToOklch,
  hueDelta,
  inGamut,
  isOklchInGamut,
  linearSrgbToOklab,
  maxChromaInGamut,
  normalizeHue,
  oklabToOklch,
  oklchToHex,
  oklchToOklab,
  type Oklch,
} from './color'
import { createRandom } from './math'

describe('OKLab/OKLCH', () => {
  it('kjenner referansefargene', () => {
    const white = linearSrgbToOklab([1, 1, 1])
    expect(white.l).toBeCloseTo(1, 4)
    expect(Math.hypot(white.a, white.b)).toBeLessThan(1e-4)
    const red = oklabToOklch(linearSrgbToOklab([1, 0, 0]))
    // CSS Color 4: sRGB-rød er oklch(62,8 % 0,2577 29,23).
    expect(red.l).toBeCloseTo(0.628, 3)
    expect(red.c).toBeCloseTo(0.2577, 3)
    expect(red.h).toBeCloseTo(29.23, 1)
  })

  it('går fram og tilbake uten tap for alle 8-bits farger i et utvalg', () => {
    const random = createRandom(7)
    for (let i = 0; i < 500; i++) {
      const hex = `#${Math.floor(random() * 0xffffff).toString(16).padStart(6, '0')}`
      expect(oklchToHex(hexToOklch(hex)!)).toBe(hex)
    }
  })

  it('beholder tonen for akromatiske farger', () => {
    expect(hexToOklch('#808080', 123)!.h).toBe(123)
    expect(oklabToOklch({ l: 0.5, a: 0, b: 0 }, 77).h).toBe(77)
  })

  it('behandler fargetonen sirkulært', () => {
    expect(normalizeHue(-30)).toBe(330)
    expect(normalizeHue(725)).toBe(5)
    expect(hueDelta(350, 10)).toBe(20)
    expect(hueDelta(10, 350)).toBe(-20)
    expect(Math.abs(hueDelta(0, 180))).toBe(180)
  })
})

describe('fargerom', () => {
  it('reduserer bare fargestyrken, med lyshet og tone uendret', () => {
    const random = createRandom(11)
    for (let i = 0; i < 300; i++) {
      const color: Oklch = { l: 0.05 + random() * 0.9, c: random() * 0.4, h: random() * 360 }
      for (const gamut of ['srgb', 'display-p3'] as const) {
        const mapped = gamutMapOklch(color, gamut)
        expect(isOklchInGamut(mapped, gamut)).toBe(true)
        expect(mapped.l).toBeCloseTo(color.l, 10)
        expect(mapped.h).toBe(color.h)
        expect(mapped.c).toBeLessThanOrEqual(color.c + 1e-12)
        const rgb = gamutMapOklab(oklchToOklab(color), gamut)
        expect(inGamut(rgb)).toBe(true)
        if (gamut === 'srgb') {
          // Pikselen har samme tone og lyshet som utgangspunktet (ingen tonedrift som ved klipping per kanal).
          const back = oklabToOklch(linearSrgbToOklab(rgb))
          expect(back.l).toBeCloseTo(color.l, 2)
          if (back.c > 0.02) expect(Math.abs(hueDelta(color.h, back.h))).toBeLessThan(1.5)
        }
      }
    }
  })

  it('lar farger som allerede kan vises, være uendret', () => {
    const color = { l: 0.6, c: 0.05, h: 200 }
    expect(gamutMapOklch(color)).toEqual(color)
  })

  it('har større fargerom i Display P3 enn i sRGB', () => {
    for (let h = 0; h < 360; h += 30) {
      expect(maxChromaInGamut(0.65, h, 'display-p3')).toBeGreaterThanOrEqual(maxChromaInGamut(0.65, h, 'srgb'))
    }
    expect(isOklchInGamut({ l: 0.85, c: 0.3, h: 145 }, 'srgb')).toBe(false)
  })

  it('holder lysheten innenfor 0–1', () => {
    expect(gamutMapOklab({ l: 1.4, a: 0.1, b: 0 })).toEqual([1, 1, 1])
    expect(gamutMapOklab({ l: -0.3, a: 0.1, b: 0 })).toEqual([0, 0, 0])
  })
})
