/*
 * Måling av stidata, uten nettleser: omriss, blekkflate, tyngdepunkt og den
 * optiske tilpasningen som gjør at symbolene ser like store ut i galleriet.
 */
import { num } from './shapes.mjs'

const RAD = Math.PI / 180

/** Leser stidata med absolutte kommandoer. Punkter etter det første i en M er linjer, som i SVG. Bézier (C, Q) trengs bare for ordmerket. */
export function parse(d) {
  const counts = { M: 2, L: 2, H: 1, V: 1, A: 7, C: 6, Q: 4, Z: 0 }
  const commands = []
  for (const [, letter, rest] of d.matchAll(/([MLHVACQZ])([^MLHVACQZ]*)/g)) {
    const values = (rest.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number)
    const size = counts[letter]
    if (size === 0) commands.push([letter])
    for (let i = 0; size && i < values.length; i += size) commands.push([letter === 'M' && i > 0 ? 'L' : letter, ...values.slice(i, i + size)])
  }
  return commands
}

/** Midtpunktsform for en sirkelbue (W3C, SVG 1.1 F.6.5, forenklet til rx = ry). */
function arcPoints([x0, y0], r, large, sweep, [x1, y1]) {
  const dx = (x0 - x1) / 2
  const dy = (y0 - y1) / 2
  const half = Math.hypot(dx, dy)
  if (half < 1e-9) return []
  const radius = Math.max(r, half)
  const factor = Math.sqrt(Math.max(0, radius * radius - half * half)) / half * (large === sweep ? -1 : 1)
  const cx = factor * dy + (x0 + x1) / 2
  const cy = -factor * dx + (y0 + y1) / 2
  const from = Math.atan2(y0 - cy, x0 - cx)
  let delta = Math.atan2(y1 - cy, x1 - cx) - from
  if (sweep && delta < 0) delta += 2 * Math.PI
  if (!sweep && delta > 0) delta -= 2 * Math.PI
  const steps = Math.max(2, Math.ceil(Math.abs(delta) / (6 * RAD)))
  return Array.from({ length: steps }, (_, i) => {
    const angle = from + (delta * (i + 1)) / steps
    return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]
  })
}

const bezier = (points, steps = 12) =>
  Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps
    let level = points
    while (level.length > 1) level = level.slice(1).map((p, j) => [level[j][0] + (p[0] - level[j][0]) * t, level[j][1] + (p[1] - level[j][1]) * t])
    return level[0]
  })

/** Stidata som lukkede polygoner, én per delsti. */
export function flatten(d) {
  const rings = []
  let ring = []
  let here = [0, 0]
  for (const [letter, ...v] of parse(d)) {
    const end = letter === 'H' ? [v[0], here[1]] : letter === 'V' ? [here[0], v[0]] : v.slice(-2)
    if (letter === 'M') rings.push((ring = [end]))
    else if (letter === 'A') ring.push(...arcPoints(here, v[0], v[3], v[4], end))
    else if (letter === 'C' || letter === 'Q') {
      const controls = Array.from({ length: v.length / 2 }, (_, i) => [v[i * 2], v[i * 2 + 1]])
      ring.push(...bezier([here, ...controls]))
    } else if (letter !== 'Z') ring.push(end)
    here = letter === 'Z' ? ring[0] : end
  }
  return rings.filter((points) => points.length > 2)
}

export function bounds(paths) {
  const points = paths.flatMap(flatten).flat()
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
  return { ...box, width: box.x1 - box.x0, height: box.y1 - box.y0 }
}

function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list) => {
    const out = []
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = out.slice(-2)
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break
        out.pop()
      }
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

function areaAndCentre(points) {
  let area = 0
  let cx = 0
  let cy = 0
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length]
    const c = x * ny - nx * y
    area += c
    cx += (x + nx) * c
    cy += (y + ny) * c
  })
  return { area: Math.abs(area / 2), centre: [cx / (3 * area), cy / (3 * area)] }
}

export const CANVAS = 256
/** Opplevd størrelse alle symboler legges på, og største lovlige utstrekning. */
const PERCEIVED = 192
const LARGEST = 226

/**
 * Skala og sentrum som gir et symbol samme opplevde størrelse som de andre.
 * Målet er det geometriske snittet av omrisset og den konvekse formen: en
 * sirkel blir da litt større enn et kvadrat, og et bredt merke blir ikke lite
 * av at det er bredt. Sentrum ligger midt mellom omrissets og formens midte.
 */
export function optics(paths) {
  const box = bounds(paths)
  const shape = areaAndCentre(hull(paths.flatMap(flatten).flat()))
  const perceived = Math.sqrt(Math.sqrt(box.width * box.height * shape.area))
  return {
    scale: Math.min(PERCEIVED / perceived, LARGEST / Math.max(box.width, box.height)),
    largestScale: LARGEST / Math.max(box.width, box.height),
    centre: [
      (box.x0 + box.x1 + 2 * shape.centre[0]) / 4,
      (box.y0 + box.y1 + 2 * shape.centre[1]) / 4,
    ],
  }
}

/** Legger skala og flytting rett inn i tallene, så filen slipper `transform`. */
export function place(d, { scale = 1, dx = 0, dy = 0 }) {
  const x = (v) => num(v * scale + dx)
  const y = (v) => num(v * scale + dy)
  return parse(d)
    .map(([letter, ...v]) => {
      if (letter === 'Z') return 'Z'
      if (letter === 'H') return `H${x(v[0])}`
      if (letter === 'V') return `V${y(v[0])}`
      if (letter === 'A') return `A${num(v[0] * scale)} ${num(v[1] * scale)} 0 ${v[3]} ${v[4]} ${x(v[5])} ${y(v[6])}`
      return letter + v.map((value, i) => (i % 2 ? y(value) : x(value))).join(' ')
    })
    .join('')
}
