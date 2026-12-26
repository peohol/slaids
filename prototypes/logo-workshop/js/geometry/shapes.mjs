/*
 * Geometriske byggeklosser for logoene.
 *
 * Alt her er rene funksjoner som gir SVG-stidata med absolutte kommandoer
 * (M, L, A, Z). Sirkelformer skrives som ekte buer, aldri som tilnærmede
 * kurver, og det brukes verken streker, masker eller klipping. Det gjør at
 * hver logo er fylte, redigerbare flater i enhver vektoreditor.
 *
 * Koordinater: y vokser nedover, som i SVG.
 *
 * @typedef {[number, number]} Point
 */

const EPS = 1e-6
const RAD = Math.PI / 180

/** Runder til to desimaler, og skriver aldri «-0». */
export const num = (n) => {
  const rounded = Math.round(n * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

const at = ([x, y]) => `${num(x)} ${num(y)}`
const moveTo = (p) => `M${at(p)}`
const lineTo = (p) => `L${at(p)}`

/** Bue til `p`. `sweep` 1 er med klokka på skjermen. */
const arcTo = (r, p, sweep, large = 0) => `A${num(r)} ${num(r)} 0 ${large} ${sweep} ${at(p)}`

/** Punkt på en sirkel. 0° peker mot høyre, 90° nedover. */
export const polar = (cx, cy, r, deg) => [cx + r * Math.cos(deg * RAD), cy + r * Math.sin(deg * RAD)]

/** Roterer punkter om et senter. */
export const rotate = (points, deg, [cx, cy] = [0, 0]) => {
  const c = Math.cos(deg * RAD)
  const s = Math.sin(deg * RAD)
  return points.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c])
}

export const translate = (points, dx, dy) => points.map(([x, y]) => [x + dx, y + dy])

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const cross = (a, b) => a[0] * b[1] - a[1] * b[0]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const len = (a) => Math.hypot(a[0], a[1])

/**
 * Lukket polygon med avrundede hjørner. `radii` er én radius for alle hjørner
 * eller én per hjørne. Er en radius større enn det er plass til, krymper den
 * til den akkurat får plass; to like store nabohjørner deler siden likt og
 * blir en ren halvsirkel.
 *
 * @param {Point[]} points
 * @param {number | number[]} radii
 */
export function polygon(points, radii = 0) {
  // Sammenfallende punkter ville gitt sider uten retning.
  const kept = []
  points.forEach((p, i) => {
    const previous = kept.at(-1)
    if (!previous || len(sub(p, previous.p)) > EPS) kept.push({ p, r: Array.isArray(radii) ? (radii[i] ?? 0) : radii })
  })
  if (kept.length > 1 && len(sub(kept[0].p, kept.at(-1).p)) < EPS) kept.pop()

  const n = kept.length
  const corners = kept.map(({ p, r }, i) => {
    const before = sub(kept[(i + n - 1) % n].p, p)
    const after = sub(kept[(i + 1) % n].p, p)
    const angle = Math.acos(Math.max(-1, Math.min(1, dot(before, after) / (len(before) * len(after)))))
    const factor = Math.tan(angle / 2)
    // En rett vinkel gir faktor 1: hjørnet spiser like mye av siden som radien.
    const wanted = r > EPS && Math.abs(Math.PI - angle) > 1e-4 ? r / factor : 0
    return { p, before, after, factor, wanted }
  })
  // Hver side deles mellom de to hjørnene sine når de vil ha mer enn den er lang.
  const sideScale = corners.map((corner, i) => {
    const next = corners[(i + 1) % n]
    const total = corner.wanted + next.wanted
    return total > len(corner.after) ? len(corner.after) / total : 1
  })
  const commands = corners.flatMap(({ p, before, after, factor, wanted }, i) => {
    const cut = wanted * Math.min(sideScale[i], sideScale[(i + n - 1) % n])
    if (cut < 0.01) return [lineTo(p)]
    const start = [p[0] + (before[0] / len(before)) * cut, p[1] + (before[1] / len(before)) * cut]
    const end = [p[0] + (after[0] / len(after)) * cut, p[1] + (after[1] / len(after)) * cut]
    const sweep = cross(before, after) < 0 ? 1 : 0
    return [lineTo(start), arcTo(cut * factor, end, sweep)]
  })
  return `${commands.join('').replace(/^L/, 'M')}Z`
}

/** Rektangel fra hjørne til hjørne. `r` er én radius eller [øv, øh, nh, nv]. */
export const rect = (x0, y0, x1, y1, r = 0) =>
  polygon([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], r)

/** Samme rektangel tegnet motsatt vei, så det blir et hull når det ligger i samme sti som flaten rundt. */
export const hole = (x0, y0, x1, y1, r = 0) => {
  const [a, b, c, d] = Array.isArray(r) ? r : [r, r, r, r]
  return polygon([[x0, y0], [x0, y1], [x1, y1], [x1, y0]], [a, d, c, b])
}

export const circle = (cx, cy, r) =>
  `${moveTo([cx - r, cy])}${arcTo(r, [cx + r, cy], 1, 1)}${arcTo(r, [cx - r, cy], 1, 1)}Z`

/** Kakestykke eller, med `inner`, ringutsnitt. Vinkler i grader, med klokka. */
export function sector(cx, cy, outer, inner, from, to) {
  const large = Math.abs(to - from) > 180 ? 1 : 0
  const start = polar(cx, cy, outer, from)
  const end = polar(cx, cy, outer, to)
  const back = inner > 0.01
    ? `${lineTo(polar(cx, cy, inner, to))}${arcTo(inner, polar(cx, cy, inner, from), 0, large)}`
    : lineTo([cx, cy])
  return `${moveTo(start)}${arcTo(outer, end, 1, large)}${back}Z`
}

const intersect = (p, u, q, v) => {
  const denominator = cross(u, v)
  if (Math.abs(denominator) < EPS) return q
  const t = cross(sub(q, p), v) / denominator
  return [p[0] + u[0] * t, p[1] + u[1] * t]
}

/** Parallellforskyver en åpen brukket linje. Positiv avstand er til høyre for fartsretningen. */
export function offsetLine(points, distance) {
  const sides = points.slice(1).map((p, i) => {
    const d = sub(p, points[i])
    const l = len(d)
    const normal = [(-d[1] / l) * distance, (d[0] / l) * distance]
    return { d, a: [points[i][0] + normal[0], points[i][1] + normal[1]], b: [p[0] + normal[0], p[1] + normal[1]] }
  })
  return [
    sides[0].a,
    ...sides.slice(1).map((side, i) => intersect(sides[i].a, sides[i].d, side.a, side.d)),
    sides.at(-1).b,
  ]
}

/**
 * Båndet mellom to parallellforskyvninger av samme linje. `radius` gjelder
 * midtlinjen, så ytter- og innerkanten blir konsentriske buer. `cap` runder
 * endene.
 *
 * @param {Point[]} points
 */
export function strip(points, from, to, radius = 0, cap = 0) {
  const turn = (i) => Math.sign(cross(sub(points[i], points[i - 1]), sub(points[i + 1], points[i])))
  const edge = (distance) => {
    const line = offsetLine(points, distance)
    const radii = points.map((_, i) =>
      i === 0 || i === points.length - 1 ? cap : radius > 0 ? Math.max(0, radius - turn(i) * distance) : 0)
    return { line, radii }
  }
  const near = edge(from)
  const far = edge(to)
  return polygon([...near.line, ...far.line.reverse()], [...near.radii, ...far.radii.reverse()])
}

/** Et bånd med konstant tykkelse langs en brukket linje med runde svinger. */
export const band = (points, width, radius = 0, cap = 0) => strip(points, -width / 2, width / 2, radius, cap)

/** Et bånd som skal være hull i flaten rundt. */
export const slit = (points, width, radius = 0, cap = 0) => strip(points, width / 2, -width / 2, radius, cap)

/** Midtlinjen i en S innskrevet i et rektangel: øverst til høyre, ned, til nederst til venstre. */
export const sLine = (x0, y0, x1, y1, { start = x1, end = x0, waist = 0.5 } = {}) => {
  const middle = y0 + (y1 - y0) * waist
  return [[start, y0], [x0, y0], [x0, middle], [x1, middle], [x1, y1], [end, y1]]
}

/** Snittet mellom en sirkel og et rektangel, som én flate. */
export function circleInRect(cx, cy, r, x0, y0, x1, y1) {
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
  const inside = ([x, y]) => Math.hypot(x - cx, y - cy) <= r + EPS
  /** @type {{ p: Point, leaves: boolean }[]} */
  const outline = []
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % 4]
    const d = sub(b, a)
    const f = sub(a, [cx, cy])
    // Et hjørne som ligger akkurat på sirkelen, går rett ut i buen når siden peker bort fra sentrum.
    if (inside(a)) outline.push({ p: a, leaves: Math.abs(len(f) - r) < EPS && dot(f, d) >= 0 })
    const A = dot(d, d)
    const B = 2 * dot(f, d)
    const root = B * B - 4 * A * (dot(f, f) - r * r)
    if (root <= 0) return
    for (const sign of [-1, 1]) {
      const t = (-B + sign * Math.sqrt(root)) / (2 * A)
      if (t > EPS && t < 1 - EPS) outline.push({ p: [a[0] + d[0] * t, a[1] + d[1] * t], leaves: sign === 1 })
    }
  })
  if (outline.length < 2) return ''
  return `${outline
    .map(({ p }, i) => {
      const previous = outline[(i + outline.length - 1) % outline.length]
      if (i === 0) return moveTo(p)
      return previous.leaves ? arcTo(r, p, 1) : lineTo(p)
    })
    .join('')}${outline.at(-1).leaves ? arcTo(r, outline[0].p, 1) : ''}Z`
}

/** En sti skrevet punkt for punkt, for former byggeklossene over ikke dekker. */
export const path = (start) => {
  let d = moveTo(start)
  const api = {
    line: (x, y) => ((d += lineTo([x, y])), api),
    arc: (r, x, y, sweep, large = 0) => ((d += arcTo(r, [x, y], sweep, large)), api),
    close: () => `${d}Z`,
  }
  return api
}

/** Punktene dreid 180° om et senter. En S er lik seg selv etter en halv omdreining. */
export const halfTurn = (points, [cx, cy]) => points.map(([x, y]) => [2 * cx - x, 2 * cy - y])

/** Beholder den delen av et konvekst polygon som ligger over linjen fra a til b. */
export function clipAbove(points, [a, b]) {
  const side = (p) => cross(sub(b, a), sub(p, a))
  return points.flatMap((p, i) => {
    const next = points[(i + 1) % points.length]
    const here = side(p)
    const there = side(next)
    const kept = here <= 0 ? [p] : []
    if (here * there >= 0) return kept
    const t = here / (here - there)
    return [...kept, [p[0] + (next[0] - p[0]) * t, p[1] + (next[1] - p[1]) * t]]
  })
}
