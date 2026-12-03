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
import { createMesh, defaultAnimation, MAX_LIGHTNESS_VARIATION } from './mesh/model'
import { meshTextChoice, normalizeMeshFill } from './meshFill'
import { brightenRgb, surfaceContrast, surfaceStackContrast, surfaceText } from './surfaceContrast'
import { NEUTRAL_SURFACE_EFFECT } from './surfaceEffect'

function gradient(colors: string[]): Fill {
  return stops(colors.map((color) => ({ color })))
}

function stops(input: Array<{ color: string; start?: number; end?: number }>): Fill {
  const result = normalizeGradient({ type: 'linear', stops: input })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

/** Svart, med et hvitt bånd fra 51 til 52 % – smalere enn avstanden mellom jevne prøver langs aksen. */
const NARROW_BAND = stops([
  { color: '#000000', start: 0, end: 50 },
  { color: '#ffffff', start: 51, end: 52 },
  { color: '#000000', start: 53, end: 100 },
])

/** En mørk mesh-gradient som i animasjonen blir mye lysere. */
function darkMesh(animated: boolean) {
  const result = normalizeMeshFill({
    type: 'mesh',
    mesh: createMesh(2, 2, () => ({ l: 0.2, c: 0.04, h: 250 })),
    animation: animated
      ? { ...defaultAnimation(7), color: { ...defaultAnimation(7).color, lightness: MAX_LIGHTNESS_VARIATION, correlation: 1 } }
      : null,
  })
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
      expect(surfaceContrast(fill, { opacity: 1, blur: 12, brightness: 1 }, BLACK_TO_WHITE)).toEqual(fillContrast(fill))
    }
  })

  it('leser teksten mot bakgrunnen når flaten slipper den gjennom', () => {
    // Et hvitt kort som er helt gjennomsiktig over mørk bakgrunn: hvit tekst.
    const seeThrough = surfaceContrast(WHITE, { opacity: 0, blur: 0, brightness: 1 }, DARK)
    expect(seeThrough.text).toBe(WHITE)
    expect(seeThrough.sufficient).toBe(true)
    // Det samme kortet heldekkende: svart tekst, som før.
    expect(surfaceContrast(WHITE, NEUTRAL_SURFACE_EFFECT, DARK).text).toBe(BLACK)
  })

  it('advarer når det som synes gjennom varierer for mye', () => {
    expect(surfaceContrast(WHITE, { opacity: 0.1, blur: 0, brightness: 1 }, BLACK_TO_WHITE).sufficient).toBe(false)
    // Høyere opasitet gjør teksten lesbar igjen.
    expect(surfaceContrast(WHITE, { opacity: 0.9, blur: 0, brightness: 1 }, BLACK_TO_WHITE).sufficient).toBe(true)
  })

  it('regner aldri en lavere kontrast med uskarphet enn uten', () => {
    const effect = { opacity: 0.3, blur: 0, brightness: 1 }
    const sharp = surfaceContrast('#3b82f6', effect, BLACK_TO_WHITE)
    const blurred = surfaceContrast('#3b82f6', { ...effect, blur: 16 }, BLACK_TO_WHITE)
    // Blandingene ligger mellom ytterpunktene, så laveste kontrast er den samme.
    expect(blurred.minContrast).toBeCloseTo(sharp.minContrast, 6)
    expect(blurred.text).toBe(sharp.text)
  })

  it('tar med smale fargebånd, både bak kortet og i kortets eget fyll', () => {
    // Bandet synes gjennom et kort som er helt eller nesten gjennomsiktig: ingen tekstfarge holder overalt.
    for (const opacity of [0, 0.05]) {
      expect(surfaceContrast(WHITE, { opacity, blur: 0, brightness: 1 }, NARROW_BAND).sufficient, String(opacity)).toBe(false)
      expect(surfaceContrast(WHITE, { opacity, blur: 10, brightness: 1 }, NARROW_BAND).sufficient, String(opacity)).toBe(false)
    }
    // Det samme båndet i kortets fyll, litt gjennomsiktig over svart.
    expect(surfaceContrast(NARROW_BAND, { opacity: 0.8, blur: 0, brightness: 1 }, BLACK).sufficient).toBe(false)
    // Heldekkende følger de gamle reglene, som også ser båndet.
    expect(surfaceContrast(NARROW_BAND, NEUTRAL_SURFACE_EFFECT, BLACK)).toEqual(fillContrast(NARROW_BAND))
  })

  it('regner med hele forløpet til en animert mesh-gradient, ikke bare stillbildet', () => {
    const still = darkMesh(false)
    const animated = darkMesh(true)
    const effect = { opacity: 0, blur: 0, brightness: 1 }
    const stillChoice = surfaceContrast(WHITE, effect, still)
    const animatedChoice = surfaceContrast(WHITE, effect, animated)
    expect(stillChoice).toMatchObject({ text: WHITE, sufficient: true })
    // De lyse ytterpunktene i forløpet gir lavere kontrast enn stillbildet alene.
    expect(animatedChoice.minContrast).toBeLessThan(stillChoice.minContrast - 1)
    // Gjennom et helt gjennomsiktig kort er det samme valget som rett på gradienten.
    const direct = meshTextChoice(animated)
    expect(animatedChoice.text).toBe(direct.text)
    expect(animatedChoice.minContrast).toBeCloseTo(direct.minContrast, 0)
    // Ett svar, uansett når det regnes.
    expect(surfaceContrast(WHITE, effect, structuredClone(animated))).toEqual(animatedChoice)
  })
})

describe('surfaceText', () => {
  it('gir hvit tekst skygge og en lys skillelinje på en gjennomsiktig flate', () => {
    const text = surfaceText(WHITE, { opacity: 0, blur: 0, brightness: 1 }, DARK)
    expect(text.color).toBe(WHITE)
    expect(text.textShadow).toBeDefined()
    expect(text.divider).not.toBe(CARD_DIVIDER_COLOR)
  })

  it('beholder kortets vanlige skillelinje på en heldekkende flate', () => {
    const text = surfaceText(WHITE, NEUTRAL_SURFACE_EFFECT, DARK)
    expect(text).toEqual({ color: BLACK, outline: false, textShadow: undefined, divider: CARD_DIVIDER_COLOR })
  })
})

describe('bakgrunnslysstyrke og stabler av flater', () => {
  it('ganger kanalene i sRGB og klipper ved full styrke', () => {
    expect(brightenRgb({ r: 128, g: 64, b: 200 }, 1.5)).toEqual({ r: 192, g: 96, b: 255 })
    expect(brightenRgb({ r: 128, g: 64, b: 200 }, 0)).toEqual({ r: 0, g: 0, b: 0 })
    const same = { r: 10, g: 20, b: 30 }
    expect(brightenRgb(same, 1)).toBe(same)
  })

  it('leser teksten mot bakgrunnen gjort lysere eller mørkere, også uten uskarphet', () => {
    const grey = '#404040'
    const seeThrough = { opacity: 0, blur: 0, brightness: 1 }
    expect(surfaceContrast(WHITE, seeThrough, grey).text).toBe(WHITE)
    // 300 % gjør den mørke grå så lys at svart tekst er best.
    expect(surfaceContrast(WHITE, { ...seeThrough, brightness: 3 }, grey).text).toBe(BLACK)
    // 0 % er svart uansett bakgrunn.
    expect(surfaceContrast(WHITE, { ...seeThrough, brightness: 0 }, '#ffffff')).toMatchObject({ text: WHITE, sufficient: true })
  })

  it('legger fyllet over den justerte bakgrunnen, ikke under', () => {
    // Et halvt dekkende svart fyll over en bakgrunn gjort helt hvit: midt mellom, ikke svart.
    const contrast = surfaceContrast(BLACK, { opacity: 0.5, blur: 0, brightness: 3 }, '#808080')
    const mid = surfaceContrast('#808080', { opacity: 1, blur: 0, brightness: 1 }, BLACK)
    expect(contrast.text).toBe(mid.text)
  })

  it('lar to gjennomsiktige flater forsterke hverandre, med klipping', () => {
    const base = '#303030'
    const bright = { opacity: 0, blur: 0, brightness: 1.5 }
    const one = surfaceStackContrast(base, [{ fill: WHITE, effect: bright }])
    const two = surfaceStackContrast(base, [
      { fill: WHITE, effect: bright },
      { fill: WHITE, effect: bright },
    ])
    // 1,5 × 1,5 = 2,25: lysere enn én flate alene, altså lavere kontrast for hvit tekst.
    expect(two.minContrast).toBeLessThan(one.minContrast)
    const direct = surfaceContrast(WHITE, { ...bright, brightness: 2.25 }, base)
    expect(two.text).toBe(direct.text)
    expect(two.minContrast).toBeCloseTo(direct.minContrast, 1)
  })

  it('følger de vanlige reglene når den øverste flaten er heldekkende, uansett hva som ligger under', () => {
    const stack = [
      { fill: BLACK_TO_WHITE, effect: { opacity: 0.2, blur: 12, brightness: 2 } },
      { fill: '#3b82f6', effect: NEUTRAL_SURFACE_EFFECT },
    ]
    expect(surfaceStackContrast(DARK, stack)).toEqual(fillContrast('#3b82f6'))
  })
})

describe('tekst med kontur', () => {
  it('gir hvit tekst med kontur når verken svart eller hvit når kravet, og ellers ingen kontur', () => {
    const none = surfaceText(WHITE, { opacity: 0, blur: 0, brightness: 1 }, BLACK_TO_WHITE)
    expect(none).toMatchObject({ color: WHITE, outline: true })
    expect(none.textShadow).toContain('em')
    const dark = surfaceText(WHITE, { opacity: 0, blur: 0, brightness: 1 }, DARK)
    expect(dark).toMatchObject({ color: WHITE, outline: false })
    expect(fillContrast(BLACK_TO_WHITE)).toMatchObject({ text: WHITE, sufficient: false, outline: true })
    // En heldekkende farge når alltid kravet.
    for (const color of ['#0000ff', '#808080', '#ff0000', '#00ff00']) expect(fillContrast(color).outline).toBe(false)
  })
})
