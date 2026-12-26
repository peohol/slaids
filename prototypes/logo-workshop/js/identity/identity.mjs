/*
 * En identitet er symbolet G14 med farger, skrift og mål. Alt her er rene
 * funksjoner fra innstillinger til tegninger.
 *
 * @typedef {object} Identity
 * @property {string} palette
 * @property {string} typeface
 * @property {'Slaids' | 'slaids'} letters
 * @property {0 | 1 | 2} weight
 * @property {'free' | 'line' | 'full'} fit  Hvordan navnet står mot symbolet, se `FITS`
 * @property {number} size      Versalhøyden når `fit` er 'free', i ruter av symbolet (som er 5 ruter høyt)
 * @property {number} space     Avstanden fra symbolet til navnet, i ruter
 * @property {number} tracking  Ekstra bokstavavstand, i prosent av versalhøyden
 * @property {boolean} [blend]     Overgang mellom fargene, når det avviker fra paletten
 * @property {Record<string, Partial<import('./palettes.mjs').Surface>>} [colors]  Egne farger, oppå paletten
 */
import { conceptById } from '../concepts/index.mjs'
import { control } from '../concepts/controls.mjs'
import { bounds, flatten, place } from '../geometry/measure.mjs'
import { rect } from '../geometry/shapes.mjs'
import { symbol } from '../render.mjs'
import { COLOR_ROLES, paletteById, palettes, SURFACES } from './palettes.mjs'
import { LETTERINGS, typefaceById, typefaces, WEIGHTS } from './typefaces.mjs'

/** Formen er valgt og ligger fast. */
export const SYMBOL_ID = 'G14'
const mark = symbol(conceptById(SYMBOL_ID), {})
const markBox = bounds(mark.paths)
/** Én rute i symbolet. Alle avstander i logoen måles i den. */
const UNIT = markBox.height / 5

/** Navnet mot symbolet. De to siste gir størrelsen selv, så kantene flukter nøyaktig. */
export const FITS = [['free', 'Midtstilt'], ['line', 'På linje'], ['full', 'Full høyde']]

export const measures = [
  control('size', 'Navnets størrelse', 2.5, 1.5, 4, 0.1, ' ruter'),
  control('space', 'Avstand til symbolet', 1, 0.5, 3, 0.1, ' ruter'),
  control('tracking', 'Bokstavavstand', 0, -6, 20, 1, ' %'),
]

/** @type {Identity} */
export const defaultIdentity = {
  palette: palettes[0].id,
  typeface: typefaces[0].id,
  letters: 'Slaids',
  weight: 1,
  fit: 'free',
  ...Object.fromEntries(measures.map(({ key, value }) => [key, value])),
}

const isColor = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value)

/** Gyldige innstillinger fra hva som helst: manglende og ukjente verdier blir standard. */
export function completeIdentity(raw = {}) {
  const allowed = (value, options, fallback) => (options.some(([option]) => option === value) ? value : fallback)
  const number = ({ key, value, min, max }) => (Number.isFinite(raw[key]) ? Math.min(max, Math.max(min, raw[key])) : value)
  const palette = paletteById(raw.palette) ?? palettes[0]
  const colors = Object.fromEntries(
    SURFACES.map(([surface]) => [
      surface,
      Object.fromEntries(COLOR_ROLES
        .map(([role]) => [role, raw.colors?.[surface]?.[role]])
        .filter(([role, color]) => isColor(color) && color !== palette.surfaces[surface][role])),
    ]).filter(([, changed]) => Object.keys(changed).length),
  )
  return {
    palette: palette.id,
    typeface: (typefaceById(raw.typeface) ?? typefaces[0]).id,
    letters: allowed(raw.letters, LETTERINGS, defaultIdentity.letters),
    weight: allowed(raw.weight, WEIGHTS, defaultIdentity.weight),
    fit: allowed(raw.fit, FITS, defaultIdentity.fit),
    ...Object.fromEntries(measures.map((measure) => [measure.key, number(measure)])),
    ...(typeof raw.blend === 'boolean' && raw.blend !== Boolean(palette.blend) && { blend: raw.blend }),
    ...(Object.keys(colors).length && { colors }),
  }
}

export const colorsOn = ({ palette, colors }, surface) => ({ ...paletteById(palette).surfaces[surface], ...colors?.[surface] })

export const blends = ({ palette, blend }) => blend ?? Boolean(paletteById(palette).blend)

/** Fargene på de to flatene i symbolet, som ligger med øvre venstre hjørne i (x, y). */
function markFills(identity, surface, x, y, side) {
  const { upper, lower } = colorsOn(identity, surface)
  if (!blends(identity) || upper === lower) return [upper, lower]
  const blend = { from: upper, to: lower, x1: x + side * 0.2, y1: y, x2: x + side * 0.8, y2: y + side }
  return [blend, blend]
}

/** Symbolet alene, på samme lerret som i resten av verkstedet. */
export const identityMark = (identity, surface) => ({ ...mark, fills: markFills(identity, surface, markBox.x0, markBox.y0, markBox.width) })

/** App-ikon: symbolet på merkeflaten, kant til kant. Telefonen runder hjørnene selv. */
export function identityIcon(identity, surface = 'brand') {
  const art = identityMark(identity, surface)
  return { ...art, paths: [rect(0, 0, art.width, art.height), ...art.paths], fills: [colorsOn(identity, surface).ground, ...art.fills] }
}

/** Høyden på små bokstaver, målt på den rette stammen i «i», uten prikken. */
const xHeight = ({ i }) => Math.max(...flatten(i).filter((ring) => ring.some(([, y]) => y === 0)).flat().map(([, y]) => -y))
const ascender = ({ l }) => -bounds([l]).y0

/**
 * Versalhøyde og grunnlinje i ruter, regnet fra toppen av symbolet.
 *
 * - `free`: valgt størrelse, midt på symbolet målt på versalhøyden.
 * - `line`: står på underkanten av symbolet, og små bokstaver når opp til underkanten av øvre form.
 * - `full`: står på underkanten av symbolet, og l og d når opp til overkanten.
 */
function placement({ fit, size }, glyphs) {
  if (fit === 'line') return { cap: 3000 / xHeight(glyphs), baseline: 5 }
  if (fit === 'full') return { cap: 5000 / ascender(glyphs), baseline: 5 }
  return { cap: size, baseline: 2.5 + size / 2 }
}

/** Symbolet og navnet. */
export function identityLockup(identity, surface) {
  const { letters, weight, space, tracking } = identity
  const typeface = typefaceById(identity.typeface)
  const { glyphs, words } = typeface.weights[weight]
  const { cap, baseline } = placement(identity, glyphs)
  const scale = (cap * UNIT) / 1000
  const track = typeface.tracking + tracking * 10
  const start = bounds([glyphs[letters[0]]]).x0
  const margin = UNIT / 2
  const textX = margin + markBox.width + space * UNIT
  const name = [...letters].map((character, i) =>
    place(glyphs[character], { scale, dx: textX + (words[letters][i] + i * track - start) * scale, dy: margin + baseline * UNIT }))
  return {
    paths: [...mark.paths.map((d) => place(d, { dx: margin - markBox.x0, dy: margin - markBox.y0 })), ...name],
    fills: [...markFills(identity, surface, margin, margin, markBox.width), ...name.map(() => colorsOn(identity, surface).text)],
    width: Math.ceil(bounds(name).x1 + margin),
    height: markBox.height + 2 * margin,
  }
}

const decimal = (value) => String(value).replace('.', ',')

/** Kort beskrivelse på norsk, til kort og til teksten som kopieres. */
export function describeIdentity(raw) {
  // Eldre lagrede kombinasjoner kan mangle innstillinger som er kommet til siden.
  const identity = completeIdentity(raw)
  const palette = paletteById(identity.palette)
  const typeface = typefaceById(identity.typeface)
  const label = (options, value) => options.find(([option]) => option === value)[1]
  const changed = measures.filter(({ key, value }) => identity[key] !== value && !(key === 'size' && identity.fit !== 'free'))
  return [
    `${palette.id} ${palette.name}`,
    `${typeface.id} ${typeface.name}`,
    `«${identity.letters}»`,
    identity.weight !== defaultIdentity.weight && `${label(WEIGHTS, identity.weight).toLowerCase()} vekt`,
    identity.fit !== 'free' && `navnet ${label(FITS, identity.fit).toLowerCase()} mot symbolet`,
    ...changed.map(({ key, label: text, unit }) => `${text.toLowerCase()} ${decimal(identity[key])}${unit}`),
    identity.blend !== undefined && (identity.blend ? 'med overgang mellom fargene' : 'uten overgang mellom fargene'),
    ...SURFACES.flatMap(([surface, text]) =>
      COLOR_ROLES.filter(([role]) => identity.colors?.[surface]?.[role])
        .map(([role, roleText]) => `${roleText.toLowerCase()} på ${text.toLowerCase()} ${identity.colors[surface][role]}`)),
  ].filter(Boolean)
}
