/**
 * Tekst på en gjennomsiktig kortflate (§ 14.3, «Kontrast»).
 *
 * En heldekkende flate følger nøyaktig de eksisterende reglene
 * (`fillContrast`). Gjennom en gjennomsiktig flate synes slidens bakgrunn, så
 * teksten leses mot det sammensatte: kortets fyll med flatens dekkevne over
 * bakgrunnen, og med uskarphet også blandinger av nærliggende
 * bakgrunnsfarger. Vurderingen er konservativ, men ikke en garanti piksel
 * for piksel: alle fargene i begge fyllene tas med – hver farge i en
 * gradient og blandingene i hver overgang, uansett hvor smal; en animert
 * mesh-gradient i hele forløpet og i ytterpunktene (`meshSampleColors`) – og
 * hvert par settes sammen slik nettleseren gjør, i sRGB. Teksten blir svart eller hvit etter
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
import { mixRgb, rgbLuminance, textChoiceForLuminance, transitionWidth, type Rgb } from './gradient'
import { BoundedCache, meshSampleColors, stableJson } from './meshFill'
import { surfaceLayers, type SurfaceEffect } from './surfaceEffect'

/** Blandinger som prøves i hver overgang mellom to farger, ytterpunktene ikke medregnet. */
const TRANSITION_STEPS = 16
/** Nivåer per kanal når nære farger slås sammen (`distinct`): terninger med sider på 16 av 255. */
const LEVELS = 16

/** Flest sammensetninger av to fyll som regnes ut (`surfaceContrast`). */
const MAX_PAIRS = 60_000

const BLACK_RGB: Rgb = { r: 0, g: 0, b: 0 }

/**
 * Fargene i et fyll. En gradient er alle fargene sine og blandingene i hver
 * overgang – uansett hvor smal den er på aksen, så et smalt bånd aldri faller
 * mellom to prøver. En skarp overgang tegner ingen blandinger. En
 * mesh-gradient er prøver over hele flaten, i hele forløpet og i
 * ytterpunktene når den er animert (`meshSampleColors`).
 */
function fillSamples(fill: Fill): Rgb[] {
  if (!isGradientFill(fill)) return [hexToRgb(fill) ?? BLACK_RGB]
  if (fill.type === 'mesh') return distinct(meshSampleColors(fill))
  const colors = fill.stops.map((stop) => hexToRgb(stop.color) ?? BLACK_RGB)
  const samples = [...colors]
  for (let i = 0; i < colors.length - 1; i++) {
    if (transitionWidth(fill, i) === 0) continue
    for (let k = 1; k < TRANSITION_STEPS; k++) samples.push(mixRgb(colors[i], colors[i + 1], k / TRANSITION_STEPS))
  }
  return distinct(samples)
}

/**
 * Fargene slått sammen til små terninger i sRGB, med den mørkeste og den
 * lyseste fargen i hver. Ingen farge går tapt – hver ligger nær en som
 * beholdes – og fyllets mørkeste og lyseste farge er alltid med, uansett hva
 * fargene siden blandes med. Antallet følger hvor mange ulike farger fyllet
 * har, ikke hvor mange prøver som ble tatt, så en stor animert mesh-gradient
 * koster omtrent det samme som en liten.
 */
function distinct(samples: Iterable<Rgb>, levels = LEVELS): Rgb[] {
  const level = (channel: number) => Math.max(0, Math.min(levels - 1, Math.floor((channel / 256) * levels)))
  const cells = new Map<number, { dark: Rgb; darkL: number; light: Rgb; lightL: number }>()
  for (const color of samples) {
    const key = (level(color.r) * levels + level(color.g)) * levels + level(color.b)
    const luminance = luminanceOf(color)
    const cell = cells.get(key)
    if (!cell) {
      cells.set(key, { dark: color, darkL: luminance, light: color, lightL: luminance })
      continue
    }
    if (luminance < cell.darkL) Object.assign(cell, { dark: color, darkL: luminance })
    if (luminance > cell.lightL) Object.assign(cell, { light: color, lightL: luminance })
  }
  return [...cells.values()].flatMap((cell) => (cell.dark === cell.light ? [cell.dark] : [cell.dark, cell.light]))
}

/**
 * Bakgrunnen slik uskarpheten kan vise den: fargene, og hvert par blandet
 * halvt om halvt – en blanding kan være mørkere enn begge fargene. Parene tas
 * av grovere terninger; de er en tilnærming til uskarpheten uansett.
 */
function blurred(samples: readonly Rgb[]): Rgb[] {
  const coarse = distinct(samples, LEVELS / 2)
  const mixed = [...samples]
  for (let i = 0; i < coarse.length; i++) {
    for (let j = i + 1; j < coarse.length; j++) mixed.push(mixRgb(coarse[i], coarse[j], 0.5))
  }
  return distinct(mixed)
}

/** Lineær lyshet per kanalverdi, i trinn på 1/16: `rgbLuminance` uten potensregning i den indre løkken. */
const LINEAR_STEPS = 16
const LINEAR = Array.from({ length: 255 * LINEAR_STEPS + 1 }, (_, i) =>
  rgbLuminance({ r: i / LINEAR_STEPS, g: 0, b: 0 }) / 0.2126,
)

function luminanceOf(color: Rgb): number {
  const at = (channel: number) => LINEAR[Math.round(Math.max(0, Math.min(255, channel)) * LINEAR_STEPS)]
  return 0.2126 * at(color.r) + 0.7152 * at(color.g) + 0.0722 * at(color.b)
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

  const behind = fillSamples(background)
  let seen = blur ? blurred(behind) : behind
  let front = layers.fillOpacity > 0 ? fillSamples(fill) : []
  // To store fyll mot hverandre: grovere terninger, med ytterpunktene beholdt, til arbeidet er avgrenset.
  for (let levels = LEVELS / 2; seen.length * Math.max(1, front.length) > MAX_PAIRS && levels >= 4; levels /= 2) {
    seen = distinct(seen, levels)
    front = distinct(front, levels)
  }
  let min = Infinity
  let max = -Infinity
  const count = (color: Rgb) => {
    const luminance = luminanceOf(color)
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
