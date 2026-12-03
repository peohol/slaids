/**
 * Tekst på gjennomsiktige kortflater (§ 14.3, «Kontrast»): en heldekkende
 * flate følger de gamle reglene, en gjennomsiktig leses mot det som synes
 * gjennom den.
 */

import { describe, expect, it } from 'vitest'
import { BLACK, WHITE } from './color'
import { CARD_DIVIDER_COLOR } from './constants'
import { fillContrast, type Fill } from './fill'
import { normalizeGradient } from './gradient'
import { builtInMeshGradients } from './gradientLibrary'
import type { MeshFill } from './meshFill'
import { surfaceContrast, surfaceText } from './surfaceContrast'
import { NEUTRAL_SURFACE_EFFECT } from './surfaceEffect'

function gradient(colors: string[]): Fill {
  const result = normalizeGradient({ type: 'linear', stops: colors.map((color) => ({ color })) })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

const DARK = gradient(['#0b1020', '#1d2740'])
const BLACK_TO_WHITE = gradient(['#000000', '#ffffff'])

describe('surfaceContrast', () => {
  it('er nøyaktig de gamle reglene for en heldekkende flate', () => {
    for (const fill of ['#ffffff', '#1d4ed8', BLACK_TO_WHITE]) {
      expect(surfaceContrast(fill, NEUTRAL_SURFACE_EFFECT, BLACK_TO_WHITE)).toEqual(fillContrast(fill))
      // Uskarphet alene endrer ikke noe når ingenting synes gjennom.
      expect(surfaceContrast(fill, { opacity: 1, blur: 12 }, BLACK_TO_WHITE)).toEqual(fillContrast(fill))
    }
  })

  it('leser teksten mot bakgrunnen når flaten slipper den gjennom', () => {
    // Et hvitt kort som er helt gjennomsiktig over mørk bakgrunn: hvit tekst.
    const seeThrough = surfaceContrast(WHITE, { opacity: 0, blur: 0 }, DARK)
    expect(seeThrough.text).toBe(WHITE)
    expect(seeThrough.sufficient).toBe(true)
    // Det samme kortet heldekkende: svart tekst, som før.
    expect(surfaceContrast(WHITE, NEUTRAL_SURFACE_EFFECT, DARK).text).toBe(BLACK)
  })

  it('advarer når det som synes gjennom varierer for mye', () => {
    expect(surfaceContrast(WHITE, { opacity: 0.1, blur: 0 }, BLACK_TO_WHITE).sufficient).toBe(false)
    // Høyere opasitet gjør teksten lesbar igjen.
    expect(surfaceContrast(WHITE, { opacity: 0.9, blur: 0 }, BLACK_TO_WHITE).sufficient).toBe(true)
  })

  it('regner aldri en lavere kontrast med uskarphet enn uten', () => {
    const effect = { opacity: 0.3, blur: 0 }
    const sharp = surfaceContrast('#3b82f6', effect, BLACK_TO_WHITE)
    const blurred = surfaceContrast('#3b82f6', { ...effect, blur: 16 }, BLACK_TO_WHITE)
    // Blandingene ligger mellom ytterpunktene, så laveste kontrast er den samme.
    expect(blurred.minContrast).toBeCloseTo(sharp.minContrast, 6)
    expect(blurred.text).toBe(sharp.text)
  })

  it('gir en animert mesh-gradient ett stabilt svar', () => {
    const mesh = builtInMeshGradients()[0].gradient as MeshFill
    const first = surfaceContrast(WHITE, { opacity: 0.4, blur: 8 }, mesh)
    expect(surfaceContrast(WHITE, { opacity: 0.4, blur: 8 }, structuredClone(mesh))).toEqual(first)
    expect([BLACK, WHITE]).toContain(first.text)
  })
})

describe('surfaceText', () => {
  it('gir hvit tekst skygge og en lys skillelinje på en gjennomsiktig flate', () => {
    const text = surfaceText(WHITE, { opacity: 0, blur: 0 }, DARK)
    expect(text.color).toBe(WHITE)
    expect(text.textShadow).toBeDefined()
    expect(text.divider).not.toBe(CARD_DIVIDER_COLOR)
  })

  it('beholder kortets vanlige skillelinje på en heldekkende flate', () => {
    const text = surfaceText(WHITE, NEUTRAL_SURFACE_EFFECT, DARK)
    expect(text).toEqual({ color: BLACK, textShadow: undefined, divider: CARD_DIVIDER_COLOR })
  })
})
