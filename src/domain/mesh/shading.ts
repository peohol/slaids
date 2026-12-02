/**
 * Fargen i et punkt på gradienten, gitt rutenettsparametrene (U, V).
 *
 * Knutepunktenes farger gjøres om til OKLab og legges i et utvidet rutenett
 * med én «spøkelsesrad» rundt, ekstrapolert lineært fra kanten. Da kan
 * Catmull–Rom-interpolasjonen bruke de samme fire naboene overalt, også ved
 * kanten, og fargen er kontinuerlig deriverbar over hele flaten.
 *
 * Denne modulen er CPU-utgaven. Skyggeleggeren i `render/shaders.ts` gjør
 * nøyaktig det samme per piksel; programvaretegneren og testene bruker denne.
 */

import { gamutMapOklab, oklchToOklab, encodeTransfer, type Oklab, type Oklch, type Rgb, type TargetGamut } from './color'
import type { ColorInterpolation } from './model'

/** OKLab-verdier i et (rows + 2) × (cols + 2)-rutenett, radvis, tre tall per punkt. */
export interface ColorGrid {
  rows: number
  cols: number
  /** Bredden på det utvidede rutenettet: cols + 2. */
  stride: number
  data: Float32Array
}

export function buildColorGrid(rows: number, cols: number, colors: Oklch[]): ColorGrid {
  const stride = cols + 2
  const data = new Float32Array((rows + 2) * stride * 3)
  const at = (r: number, c: number) => ((r + 1) * stride + (c + 1)) * 3
  colors.forEach((color, i) => {
    const lab = oklchToOklab(color)
    data.set([lab.l, lab.a, lab.b], at(Math.floor(i / cols), i % cols))
  })
  // Lineær ekstrapolasjon, først spøkelseskolonnene og så spøkelsesradene
  // (som da også gir hjørnene): spøkelse = 2·kant − nabo innenfor.
  const extrapolate = (target: number, edge: number, inner: number) => {
    for (let k = 0; k < 3; k++) data[target + k] = 2 * data[edge + k] - data[inner + k]
  }
  for (let r = 0; r < rows; r++) {
    extrapolate(at(r, -1), at(r, 0), at(r, 1))
    extrapolate(at(r, cols), at(r, cols - 1), at(r, cols - 2))
  }
  for (let c = -1; c <= cols; c++) {
    extrapolate(at(-1, c), at(0, c), at(1, c))
    extrapolate(at(rows, c), at(rows - 1, c), at(rows - 2, c))
  }
  return { rows, cols, stride, data }
}

function catmullRomWeights(t: number, out: Float64Array): void {
  const t2 = t * t
  const t3 = t2 * t
  out[0] = 0.5 * (-t3 + 2 * t2 - t)
  out[1] = 0.5 * (3 * t3 - 5 * t2 + 2)
  out[2] = 0.5 * (-3 * t3 + 4 * t2 + t)
  out[3] = 0.5 * (t3 - t2)
}

const WU = new Float64Array(4)
const WV = new Float64Array(4)

/** OKLab-fargen ved rutenettsparametrene (U, V). */
export function sampleColor(grid: ColorGrid, U: number, V: number, interpolation: ColorInterpolation): Oklab {
  const col = Math.min(grid.cols - 2, Math.max(0, Math.floor(U)))
  const row = Math.min(grid.rows - 2, Math.max(0, Math.floor(V)))
  const fu = Math.min(1, Math.max(0, U - col))
  const fv = Math.min(1, Math.max(0, V - row))
  const { data, stride } = grid
  const out = { l: 0, a: 0, b: 0 }
  if (interpolation === 'linear') {
    WU.set([0, 1 - fu, fu, 0])
    WV.set([0, 1 - fv, fv, 0])
  } else {
    catmullRomWeights(fu, WU)
    catmullRomWeights(fv, WV)
  }
  for (let j = 0; j < 4; j++) {
    if (WV[j] === 0) continue
    for (let i = 0; i < 4; i++) {
      const w = WU[i] * WV[j]
      if (w === 0) continue
      // Utvidet indeks: rad (row − 1 + j) + 1 = row + j.
      const k = ((row + j) * stride + (col + i)) * 3
      out.l += w * data[k]
      out.a += w * data[k + 1]
      out.b += w * data[k + 2]
    }
  }
  return out
}

/** Ferdig pikselverdi (0–1, kodet med overføringsfunksjonen) for en OKLab-farge. */
export function shadeOklab(lab: Oklab, gamut: TargetGamut): Rgb {
  const linear = gamutMapOklab(lab, gamut)
  return [encodeTransfer(linear[0]), encodeTransfer(linear[1]), encodeTransfer(linear[2])]
}
