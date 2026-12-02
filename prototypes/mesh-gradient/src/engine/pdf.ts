/**
 * Forberedelse til PDF-eksport (ikke tatt i bruk ennå).
 *
 * PDF har egne mesh-gradienter: skyggelegging type 7 (tensorflater) tar
 * nøyaktig de bikubiske Bézier-flatene denne motoren bruker. Forskjellen er
 * fargene: PDF blander de fire hjørnefargene bilineært i ett fargerom (her
 * sRGB) innenfor hver flate, mens motoren blander bikubisk i OKLab.
 *
 * Funksjonen under deler derfor hver rute i `subdivisions × subdivisions`
 * mindre tensorflater (eksakt, med de Casteljau) og gir hver av dem
 * hjørnefargene motoren beregner der. Med 4–8 inndelinger er forskjellen fra
 * skjermbildet under det synlige, og PDF-en forblir vektorbasert og skarp i
 * alle størrelser. En PDF-skriver (for eksempel i Slaids' PDF-eksport) trenger
 * bare å skrive flatene ut i type 7-rekkefølgen.
 */

import type { MeshFrame } from './animation'
import type { Rgb, TargetGamut } from './color'
import { patchControlPoints } from './geometry'
import type { Vec2 } from './model'
import { buildColorGrid, sampleColor, shadeOklab } from './shading'

export interface PdfTensorPatch {
  /** 4 × 4 kontrollpunkter, `points[j][i]` med i langs u og j langs v, normalisert (y nedover). */
  points: Vec2[][]
  /** Hjørnefargene (kodet sRGB, 0–1) i rekkefølgen (u0,v0), (u1,v0), (u1,v1), (u0,v1). */
  colors: [Rgb, Rgb, Rgb, Rgb]
}

/** Deler en kubisk kurve (fire punkter) og returnerer delen for t i [t0, t1]. */
function subCurve(p: Vec2[], t0: number, t1: number): Vec2[] {
  const split = (q: Vec2[], t: number): [Vec2[], Vec2[]] => {
    const l = (a: Vec2, b: Vec2) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
    const a1 = l(q[0], q[1])
    const b1 = l(q[1], q[2])
    const c1 = l(q[2], q[3])
    const a2 = l(a1, b1)
    const b2 = l(b1, c1)
    const m = l(a2, b2)
    return [[q[0], a1, a2, m], [m, b2, c1, q[3]]]
  }
  const right = t0 > 0 ? split(p, t0)[1] : p
  const span = t1 >= 1 ? 1 : (t1 - t0) / (1 - t0)
  return span >= 1 ? right : split(right, span)[0]
}

export function toPdfTensorPatches(frame: MeshFrame, subdivisions = 4, gamut: TargetGamut = 'srgb'): PdfTensorPatch[] {
  const grid = buildColorGrid(frame.rows, frame.cols, frame.colors)
  const color = (U: number, V: number) => shadeOklab(sampleColor(grid, U, V, frame.interpolation), gamut)
  const out: PdfTensorPatch[] = []
  for (let row = 0; row < frame.rows - 1; row++) {
    for (let col = 0; col < frame.cols - 1; col++) {
      const cp = patchControlPoints(frame, frame.positions, frame.handles, row, col)
      const P: Vec2[][] = [0, 1, 2, 3].map((j) => [0, 1, 2, 3].map((i) => ({ x: cp[(j * 4 + i) * 2], y: cp[(j * 4 + i) * 2 + 1] })))
      for (let sj = 0; sj < subdivisions; sj++) {
        const v0 = sj / subdivisions
        const v1 = (sj + 1) / subdivisions
        // Tensorflaten begrenses først langs v i hver av de fire kolonnene, så langs u.
        const columns = [0, 1, 2, 3].map((i) => subCurve([P[0][i], P[1][i], P[2][i], P[3][i]], v0, v1))
        for (let si = 0; si < subdivisions; si++) {
          const u0 = si / subdivisions
          const u1 = (si + 1) / subdivisions
          const rows = [0, 1, 2, 3].map((j) => subCurve([columns[0][j], columns[1][j], columns[2][j], columns[3][j]], u0, u1))
          out.push({
            points: rows,
            colors: [color(col + u0, row + v0), color(col + u1, row + v0), color(col + u1, row + v1), color(col + u0, row + v1)],
          })
        }
      }
    }
  }
  return out
}

/** Til testene: antall flater en PDF ville fått. */
export function pdfPatchCount(frame: Pick<MeshFrame, 'rows' | 'cols'>, subdivisions: number): number {
  return (frame.rows - 1) * (frame.cols - 1) * subdivisions * subdivisions
}
