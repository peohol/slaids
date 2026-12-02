import { describe, expect, it } from 'vitest'
import { staticFrame } from './animation'
import { evaluatePatch, patchControlPoints } from './geometry'
import { pdfPatchCount, toPdfTensorPatches } from './pdf'
import { buildColorGrid, sampleColor, shadeOklab } from './shading'
import { randomlyEditedMesh } from './testUtils'

describe('PDF-flater', () => {
  it('deler hver rute i eksakte delflater med motorens hjørnefarger', () => {
    const mesh = randomlyEditedMesh(3, 4, 6)
    const frame = staticFrame(mesh)
    const n = 3
    const patches = toPdfTensorPatches(frame, n)
    expect(patches).toHaveLength(pdfPatchCount(frame, n))
    const grid = buildColorGrid(frame.rows, frame.cols, frame.colors)
    // Delflate (rute 1, 2; del 1, 2) skal være nøyaktig samme flate som originalen på sitt område.
    const row = 1
    const col = 2
    const si = 1
    const sj = 2
    const patch = patches[(row * (frame.cols - 1) + col) * n * n + sj * n + si]
    const cp = patchControlPoints(frame, frame.positions, frame.handles, row, col)
    const flat = new Float64Array(patch.points.flatMap((r) => r.flatMap((p) => [p.x, p.y])))
    for (const [u, v] of [[0, 0], [0.3, 0.8], [1, 1]]) {
      const sub = evaluatePatch(flat, u, v)
      const orig = evaluatePatch(cp, (si + u) / n, (sj + v) / n)
      expect(sub.x).toBeCloseTo(orig.x, 12)
      expect(sub.y).toBeCloseTo(orig.y, 12)
    }
    const want = shadeOklab(sampleColor(grid, col + si / n, row + sj / n, frame.interpolation), 'srgb')
    expect(patch.colors[0]).toEqual(want)
  })
})
