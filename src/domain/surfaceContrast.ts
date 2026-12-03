/**
 * Tekst på en gjennomsiktig kortflate (§ 14.3, «Kontrast»).
 *
 * En heldekkende flate følger nøyaktig de eksisterende reglene
 * (`fillContrast`). Gjennom en gjennomsiktig flate synes slidens bakgrunn, så
 * teksten leses mot det sammensatte, i rendringens rekkefølge: bakgrunnen, med
 * uskarphet også blandinger av nærliggende bakgrunnsfarger, så
 * lysstyrkejusteringen (med klipping), og kortets fyll med flatens dekkevne
 * øverst. En flate i en annen gjennomsiktig flate ser den andres ferdige
 * bakgrunn (`surfaceStackContrast`). Vurderingen er konservativ, men ikke en garanti piksel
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
import {
  dividerColorForText,
  fillContrast,
  isGradientFill,
  textLookShadow,
  type Fill,
  type FillContrast,
  type TextLook,
} from './fill'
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

/**
 * Det som synes bak en flate etter lysstyrkejusteringen: hver kanal ganget med
 * faktoren og klippet ved full styrke, i sRGB slik nettleseren tegner
 * `backdrop-filter: brightness()`. Faktoren 1 er uendret.
 */
export function brightenRgb(color: Rgb, factor: number): Rgb {
  if (factor === 1) return color
  const channel = (value: number) => Math.min(255, Math.max(0, value * factor))
  return { r: channel(color.r), g: channel(color.g), b: channel(color.b) }
}

/** Én flate i en stabel: fyllet og effekten den tegnes med. */
export interface SurfaceLayer {
  fill: Fill
  effect: SurfaceEffect
}

/**
 * Fargene som kan synes over `behind` når flaten legges på: det bak gjort
 * uskarpt og lysere eller mørkere (filterlaget), og fyllet med flatens
 * dekkevne over det – i samme rekkefølge som rendringen (§ 14.3). En
 * heldekkende flate er bare sitt eget fyll.
 */
function composeLayer(behind: readonly Rgb[], layer: SurfaceLayer): Rgb[] {
  const plan = surfaceLayers(layer.effect)
  if (!plan) return fillSamples(layer.fill)
  let seen = plan.blur > 0 ? blurred(behind) : [...behind]
  if (plan.brightness !== 1) seen = distinct(seen.map((color) => brightenRgb(color, plan.brightness)))
  let front = plan.fillOpacity > 0 ? fillSamples(layer.fill) : []
  if (front.length === 0) return seen
  // To store fyll mot hverandre: grovere terninger, med ytterpunktene beholdt, til arbeidet er avgrenset.
  for (let levels = LEVELS / 2; seen.length * front.length > MAX_PAIRS && levels >= 4; levels /= 2) {
    seen = distinct(seen, levels)
    front = distinct(front, levels)
  }
  const mixed: Rgb[] = []
  for (const under of seen) for (const over of front) mixed.push(mixRgb(under, over, plan.fillOpacity))
  return distinct(mixed)
}

const contrasts = new BoundedCache<FillContrast>({ maxEntries: 512 })

/**
 * Tekstfargen på den øverste flaten i en stabel av flater over slidens
 * bakgrunn `background`, og hvor lesbar den er. Hver flate ser det de under
 * den har tegnet, slik nettleseren komponerer dem: en aksentpille i et
 * gjennomsiktig kort ser kortets ferdige bakgrunn, og to lysstyrkejusteringer
 * forsterker hverandre (med klipping). En heldekkende øverste flate følger
 * nøyaktig de vanlige reglene (`fillContrast`).
 */
export function surfaceStackContrast(background: Fill, stack: readonly SurfaceLayer[]): FillContrast {
  const top = stack[stack.length - 1]
  if (!top) return fillContrast(background)
  if (!surfaceLayers(top.effect)) return fillContrast(top.fill)
  const key = stableJson([background, stack.map((layer) => [layer.fill, surfaceLayers(layer.effect)])])
  const cached = contrasts.get(key)
  if (cached) return cached

  let samples = fillSamples(background)
  for (const layer of stack) samples = composeLayer(samples, layer)
  let min = Infinity
  let max = -Infinity
  for (const color of samples) {
    const luminance = luminanceOf(color)
    if (luminance < min) min = luminance
    if (luminance > max) max = luminance
  }
  const choice = textChoiceForLuminance({ min, max })
  contrasts.set(key, choice)
  return choice
}

/**
 * Tekstfargen på en kortflate med fyllet `fill` og effekten `effect`, over
 * slidens bakgrunn `background`, og hvor lesbar den er.
 */
export function surfaceContrast(fill: Fill, effect: SurfaceEffect, background: Fill): FillContrast {
  return surfaceStackContrast(background, [{ fill, effect }])
}

/** Tekstens farge og kontur på den øverste flaten i en stabel (`surfaceStackContrast`). */
export function surfaceStackTextLook(background: Fill, stack: readonly SurfaceLayer[]): TextLook {
  const { text, outline } = surfaceStackContrast(background, stack)
  return { color: text, outline }
}

/** Det teksten på en kortflate tegnes med: farge, kontur, skygge og skillelinjer mellom delfeltene. */
export interface SurfaceText extends TextLook {
  textShadow: string | undefined
  divider: string
}

/**
 * Teksten på en kortflate. En heldekkende flate får nøyaktig det den fikk før:
 * fyllets tekstfarge og skygge, og kortets faste skillelinje.
 */
export function surfaceText(fill: Fill, effect: SurfaceEffect, background: Fill): SurfaceText {
  const look = surfaceStackTextLook(background, [{ fill, effect }])
  const text = look.color
  const translucent = surfaceLayers(effect) !== null
  return {
    ...look,
    textShadow: textLookShadow(look),
    divider: translucent && text !== BLACK ? dividerColorForText(text) : CARD_DIVIDER_COLOR,
  }
}
