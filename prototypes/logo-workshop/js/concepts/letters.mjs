/*
 * Bokstavene i de typografiske forslagene. Ingen av dem kommer fra en font:
 * hver bokstav er konstruert av de samme byggeklossene som symbolene.
 *
 * En bokstav er { width, paths } med grunnlinjen på y = 0 og høyde oppover
 * (negativ y). `setWord` setter dem etter hverandre.
 */
import { place } from '../geometry/measure.mjs'
import { band, circle, hole, polygon, rect, sLine, sector } from '../geometry/shapes.mjs'

const letter = (width, ...paths) => ({ width, paths: [paths.join('')] })

/** Setter bokstaver på linje. `space` er ett mellomrom, eller ett per bokstav. */
export function setWord(letters, space) {
  let x = 0
  return letters.flatMap(({ width, paths }, i) => {
    const placed = paths.map((d) => place(d, { dx: x }))
    x += width + (Array.isArray(space) ? (space[i] ?? 0) : space)
    return placed
  })
}

export const wordWidth = (letters, space) =>
  letters.reduce((sum, { width }) => sum + width, 0) + space * (letters.length - 1)

/**
 * Små bokstaver med jevn strek. Regelen: bare hjørner som vender bort fra
 * stammen, er runde.
 */
export function monoline({ x = 100, ascender = 150, weight = 22, bowl = 84, radius = 36, s = 72 }) {
  const e = weight / 2
  const turn = Math.min(radius, (x - weight) / 4)
  const outer = Math.min(radius + e, x / 2)
  const inner = Math.max(0, outer - weight)
  const counter = hole(weight, -x + weight, bowl - weight, -weight, [inner, 0, 0, inner])
  return {
    s: letter(s, band(sLine(e, -x + e, s - e, -e, { start: s - 2, end: 2 }), weight, turn)),
    l: letter(weight, rect(0, -ascender, weight, 0)),
    i: letter(weight, rect(0, -x, weight, 0), rect(0, -ascender, weight, -ascender + weight)),
    a: letter(bowl, rect(0, -x, bowl, 0, [outer, 0, 0, outer]), counter),
    d: letter(
      bowl,
      polygon(
        [[bowl - weight, -ascender], [bowl, -ascender], [bowl, 0], [0, 0], [0, -x], [bowl - weight, -x]],
        [0, 0, 0, outer, outer, 0],
      ),
      counter,
    ),
  }
}

/** Store bokstaver hugget ut av hele flater med snitt som alle er `g` brede. */
export function blocks(g) {
  const third = (h) => (h - 2 * g) / 3
  return {
    S(w, h) {
      const t = third(h)
      const k = w * 0.36
      return letter(w, polygon([
        [0, -h], [w, -h], [w, t - h], [k, t - h], [k, t + g - h], [w, t + g - h],
        [w, 0], [0, 0], [0, -t], [w - k, -t], [w - k, -t - g], [0, -t - g],
      ]))
    },
    L(w, h) {
      const stem = w * 0.6
      return letter(w, polygon([[0, -h], [stem, -h], [stem, -third(h)], [w, -third(h)], [w, 0], [0, 0]]))
    },
    A(w, h) {
      const t = third(h)
      const [a, b] = [(w - g) / 2, (w + g) / 2]
      return letter(
        w,
        polygon([[0, -h], [w, -h], [w, 0], [b, 0], [b, -t], [a, -t], [a, 0], [0, 0]], [w / 2, w / 2, 0, 0, 0, 0, 0, 0]),
        hole(a, t - h, b, t * 1.35 + g - h),
      )
    },
    I: (w, h) => letter(w, rect(0, -h, w, 0)),
    D(w, h) {
      const t = third(h)
      return letter(w, rect(0, -h, w, 0, [0, w * 0.6, w * 0.6, 0]), hole((w - g) / 2, t - h, (w + g) / 2, -t))
    },
  }
}

/** Bokstaver av fylte halvsirkler og stammer, med et fast mellomrom i stedet for hulrom. */
export function halfDiscs({ x = 100, ascender = 150, stem = 28, g = 8, tail = 0 }) {
  const r = x / 2
  const small = x / 4
  const bowl = (height) => letter(r + g + stem, sector(r, -r, r, 0, 90, 270), rect(r + g, -height, r + g + stem, 0))
  const right = 2 * small + g + tail
  return {
    s: letter(
      right,
      sector(small, -3 * small, small, 0, 90, 270) + (tail ? rect(small - 0.2, -x, small + tail, -r) : ''),
      sector(right - small, -small, small, 0, -90, 90) + (tail ? rect(right - small - tail, -r, right - small + 0.2, 0) : ''),
    ),
    l: letter(stem, rect(0, -ascender, stem, 0)),
    i: letter(stem, rect(0, -x, stem, 0), circle(stem / 2, -ascender + stem * 0.56, stem * 0.56)),
    a: bowl(x),
    d: bowl(ascender),
  }
}

export const spell = (alphabet, word) => [...word].map((character) => alphabet[character])
