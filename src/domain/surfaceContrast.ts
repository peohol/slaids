/**
 * Tekst på en gjennomsiktig kortflate (§ 14.3, «Kontrast»).
 *
 * En heldekkende flate følger nøyaktig de eksisterende reglene
 * (`fillContrast`). Gjennom en gjennomsiktig flate synes slidens bakgrunn, så
 * teksten leses mot det sammensatte: kortets fyll med flatens dekkevne over
 * bakgrunnen, og med uskarphet også blandinger av nærliggende
 * bakgrunnsfarger. Vurderingen er konservativ, men ikke en garanti: begge
 * fyllene prøves jevnt over hele flaten – en animert mesh-gradient i hele
 * forløpet og i ytterpunktene (`meshSampleColors`) – og hvert par settes
 * sammen slik nettleseren gjør, i sRGB. Teksten blir svart eller hvit etter
 * hvilken som har høyest laveste kontrast mot alle sammensetningene
 * (`textChoiceForLuminance`), en funksjon av definisjonene alene, så den
 * aldri skifter under en animasjon og aldri regnes per bilde.
 *
 * Kortet bak en flate kan bare være slidens bakgrunn (sonene tegnes som
 * søsken), så hele bakgrunnen er det som prøves.
 */

import { BLACK, hexToRgb } from './color'
import { CARD_DIVIDER_COLOR } from './constants'
import { dividerColorForText, fillContrast, isGradientFill, textShadowForText, type Fill, type FillContrast } from './fill'
import { gradientColorAt, mixRgb, rgbLuminance, textChoiceForLuminance, type Rgb } from './gradient'
import { BoundedCache, meshSampleColors, stableJson } from './meshFill'
import { surfaceLayers, type SurfaceEffect } from './surfaceEffect'

/** Prøver langs en lineær eller radiær gradient, ytterpunktene medregnet. */
const GRADIENT_SAMPLES = 33
/** Flest prøver av hvert fyll som settes sammen; flere tynnes jevnt etter lyshet. */
const MAX_SAMPLES = 40

const BLACK_RGB: Rgb = { r: 0, g: 0, b: 0 }

function fillSamples(fill: Fill): Rgb[] {
  if (!isGradientFill(fill)) return [hexToRgb(fill) ?? BLACK_RGB]
  if (fill.type === 'mesh') return meshSampleColors(fill)
  return Array.from({ length: GRADIENT_SAMPLES }, (_, i) => gradientColorAt(fill, (100 * i) / (GRADIENT_SAMPLES - 1)))
}

/**
 * Høyst `MAX_SAMPLES` prøver, jevnt fordelt etter lyshet med den mørkeste og
 * den lyseste alltid med: det er de som avgjør den laveste kontrasten.
 */
function thinned(samples: readonly Rgb[]): Rgb[] {
  if (samples.length <= MAX_SAMPLES) return [...samples]
  const sorted = [...samples].sort((a, b) => rgbLuminance(a) - rgbLuminance(b))
  return Array.from({ length: MAX_SAMPLES }, (_, i) => sorted[Math.round((i * (sorted.length - 1)) / (MAX_SAMPLES - 1))])
}

/** Bakgrunnen slik uskarpheten kan vise den: prøvene, og hvert par blandet halvt om halvt. */
function blurred(samples: readonly Rgb[]): Rgb[] {
  const mixed = [...samples]
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) mixed.push(mixRgb(samples[i], samples[j], 0.5))
  }
  return mixed
}

const contrasts = new BoundedCache<FillContrast>({ maxEntries: 512 })

/**
 * Tekstfargen på en kortflate med fyllet `fill` og effekten `effect`, over
 * slidens bakgrunn `background`, og hvor lesbar den er.
 */
export function surfaceContrast(fill: Fill, effect: SurfaceEffect, background: Fill): FillContrast {
  const layers = surfaceLayers(effect)
  if (!layers) return fillContrast(fill)
  const blur = layers.blur > 0
  const key = stableJson([fill, background, layers.fillOpacity, blur])
  const cached = contrasts.get(key)
  if (cached) return cached

  const behind = thinned(fillSamples(background))
  const seen = blur ? blurred(behind) : behind
  const front = layers.fillOpacity > 0 ? thinned(fillSamples(fill)) : []
  let min = Infinity
  let max = -Infinity
  const count = (color: Rgb) => {
    const luminance = rgbLuminance(color)
    if (luminance < min) min = luminance
    if (luminance > max) max = luminance
  }
  for (const under of seen) {
    if (front.length === 0) count(under)
    for (const over of front) count(mixRgb(under, over, layers.fillOpacity))
  }
  const choice = textChoiceForLuminance({ min, max })
  contrasts.set(key, choice)
  return choice
}

/** Det teksten på en kortflate tegnes med: farge, skygge og skillelinjer mellom delfeltene. */
export interface SurfaceText {
  color: string
  textShadow: string | undefined
  divider: string
}

/**
 * Teksten på en kortflate. En heldekkende flate får nøyaktig det den fikk før:
 * fyllets tekstfarge og skygge, og kortets faste skillelinje.
 */
export function surfaceText(fill: Fill, effect: SurfaceEffect, background: Fill): SurfaceText {
  const { text } = surfaceContrast(fill, effect, background)
  const translucent = surfaceLayers(effect) !== null
  return {
    color: text,
    textShadow: textShadowForText(text),
    divider: translucent && text !== BLACK ? dividerColorForText(text) : CARD_DIVIDER_COLOR,
  }
}
