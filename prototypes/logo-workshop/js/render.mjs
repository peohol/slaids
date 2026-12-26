/*
 * Fra forslag til SVG. Alt grensesnittet, eksporten og forhåndsvisningene
 * viser, kommer herfra, så en logo ser lik ut overalt.
 *
 * `paint` er det eneste stedet farge settes. Hver flate er sin egen sti, og kan
 * ha en egen farge eller en overgang. Animasjon kan senere legges til der.
 */
import { completeValues, originalValues } from './concepts/index.mjs'
import { neutralWordmark } from './concepts/neutral-wordmark.mjs'
import { bounds, CANVAS, optics, place } from './geometry/measure.mjs'
import { num } from './geometry/shapes.mjs'

/**
 * @typedef {{ from: string, to: string, x1: number, y1: number, x2: number, y2: number }} Blend
 * @typedef {{ paths: string[], width: number, height: number, fills?: (string | Blend)[] }} Artwork  Uten `fills` arver flatene én farge.
 */

const scales = new Map()
/** Originalens skala: den optiske, med mindre forslaget selv er tegnet i ferdig størrelse. */
const scaleOf = (concept) => {
  if (!scales.has(concept.id)) scales.set(concept.id, concept.scale ?? optics(concept.draw(originalValues(concept))).scale)
  return scales.get(concept.id)
}

/**
 * Symbolet på et kvadratisk lerret på 256 × 256. En justert variant får
 * originalens skala, så justeringen synes, men den går aldri utenfor lerretet.
 *
 * @returns {Artwork}
 */
export function symbol(concept, values) {
  const paths = concept.draw(completeValues(concept, values))
  const { centre, largestScale } = optics(paths)
  const scale = Math.min(scaleOf(concept), largestScale)
  const at = { scale, dx: CANVAS / 2 - centre[0] * scale, dy: CANVAS / 2 - centre[1] * scale }
  return { paths: paths.map((d) => place(d, at)), width: CANVAS, height: CANVAS }
}

/** Flytter stier inn i en ramme med luft rundt og gitt høyde på selve tegningen. */
function framed(paths, inkHeight, margin) {
  const box = bounds(paths)
  const scale = inkHeight / box.height
  return {
    paths: paths.map((d) => place(d, { scale, dx: margin - box.x0 * scale, dy: margin - box.y0 * scale })),
    width: Math.ceil(box.width * scale + 2 * margin),
    height: Math.round(inkHeight + 2 * margin),
  }
}

/** Et eget ordmerke for de typografiske forslagene, ellers null. */
export function wordmark(concept, values) {
  return concept.wordmark ? framed(concept.wordmark(completeValues(concept, values)), 200, 28) : null
}

const LOCKUP = { height: 256, cap: 92, space: 44 }

/** Symbolet ved siden av produktnavnet i nøytral skrift. */
export function lockup(concept, values) {
  const mark = symbol(concept, values)
  const box = bounds(mark.paths)
  const name = bounds(neutralWordmark)
  const scale = LOCKUP.cap / 100
  const margin = 20
  const textX = margin + box.width + LOCKUP.space
  // Navnet står midt på symbolet, målt på versalhøyden.
  const baseline = (box.y0 + box.y1) / 2 + LOCKUP.cap / 2
  return {
    paths: [
      ...mark.paths.map((d) => place(d, { dx: margin - box.x0 })),
      place(neutralWordmark.join(''), { scale, dx: textX - name.x0 * scale, dy: baseline }),
    ],
    width: Math.ceil(textX + name.width * scale + margin),
    height: LOCKUP.height,
  }
}

/** Det forslaget først og fremst er: ordmerket hvis det har et, ellers symbolet. */
export const primary = (concept, values) => wordmark(concept, values) ?? symbol(concept, values)

/** Slik forslaget ser ut sammen med navnet. Et ordmerke er allerede navnet. */
export const withName = (concept, values) => wordmark(concept, values) ?? lockup(concept, values)

let blendCount = 0

/** Stiene med farge, ett element per linje. Like overganger deler definisjon. */
function paint({ paths, fills }, color) {
  const blends = new Map()
  const fillOf = (fill) => {
    if (typeof fill === 'string') return fill
    const key = JSON.stringify(fill)
    if (!blends.has(key)) blends.set(key, { ...fill, id: `overgang-${(blendCount += 1)}` })
    return `url(#${blends.get(key).id})`
  }
  const flats = paths.map((d, i) => `<path fill="${fillOf(fills?.[i] ?? color)}" d="${d}"/>`)
  const definitions = [...blends.values()].map(({ id, from, to, x1, y1, x2, y2 }) =>
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`)
  return [...definitions, ...flats]
}

/** SVG til bruk i siden. Arver tekstfargen og er pynt for skjermlesere. */
export const inline = (artwork) =>
  `<svg viewBox="0 0 ${num(artwork.width)} ${num(artwork.height)}" aria-hidden="true" focusable="false">${paint(artwork, 'currentColor').join('')}</svg>`

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** En selvstendig SVG-fil. */
export function file(artwork, { title, color = '#000000', background = null }) {
  const { width, height } = artwork
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(width)} ${num(height)}" width="${num(width)}" height="${num(height)}" role="img" aria-labelledby="title">`,
    `  <title id="title">${escape(title)}</title>`,
    ...(background ? [`  <rect width="${num(width)}" height="${num(height)}" fill="${background}"/>`] : []),
    ...paint(artwork, color).map((element) => `  ${element}`),
    '</svg>',
    '',
  ].join('\n')
}
