import { describe, expect, it } from 'vitest'
import {
  NEUTRAL_SURFACE_EFFECT,
  SURFACE_BLUR_RANGE,
  SURFACE_OPACITY_RANGE,
  surfaceEffectRefusal,
  surfaceLayers,
} from './surfaceEffect'

describe('surfaceEffectRefusal', () => {
  it('godtar endelige tall innenfor grensene, også begge ytterpunktene', () => {
    for (const opacity of [SURFACE_OPACITY_RANGE.min, 0.5, SURFACE_OPACITY_RANGE.max]) {
      for (const blur of [SURFACE_BLUR_RANGE.min, 12.5, SURFACE_BLUR_RANGE.max]) {
        expect(surfaceEffectRefusal({ opacity, blur }), `${opacity}/${blur}`).toBeNull()
      }
    }
  })

  it('avviser alt annet', () => {
    const bad: unknown[] = [
      null,
      'tett',
      { opacity: 1 },
      { blur: 0 },
      { opacity: -0.01, blur: 0 },
      { opacity: 1.01, blur: 0 },
      { opacity: Number.NaN, blur: 0 },
      { opacity: 1, blur: -1 },
      { opacity: 1, blur: SURFACE_BLUR_RANGE.max + 1 },
      { opacity: 1, blur: Number.POSITIVE_INFINITY },
      { opacity: '1', blur: 0 },
    ]
    for (const value of bad) expect(surfaceEffectRefusal(value), JSON.stringify(value)).not.toBeNull()
  })
})

describe('surfaceLayers', () => {
  it('tegner en heldekkende flate som før, uansett uskarphet', () => {
    expect(surfaceLayers(NEUTRAL_SURFACE_EFFECT)).toBeNull()
    expect(surfaceLayers({ opacity: 1, blur: SURFACE_BLUR_RANGE.max })).toBeNull()
  })

  it('gir en gjennomsiktig flate et fyllag med dens dekkevne, og filter bare når det er uskarphet', () => {
    expect(surfaceLayers({ opacity: 0.4, blur: 0 })).toEqual({ fillOpacity: 0.4, blur: 0 })
    expect(surfaceLayers({ opacity: 0.4, blur: 12 })).toEqual({ fillOpacity: 0.4, blur: 12 })
  })

  it('beholder uskarpheten når fyllet er usynlig', () => {
    expect(surfaceLayers({ opacity: 0, blur: 20 })).toEqual({ fillOpacity: 0, blur: 20 })
  })
})
