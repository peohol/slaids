import { describe, expect, it } from 'vitest'
import { animatedFrame, staticFrame } from './animation'
import { oklchToOklab, oklchToSrgb8 } from './color'
import { defaultAnimation } from './model'
import { buildColorGrid, sampleColor } from './shading'
import { renderSoftware, tileRegions } from './software'
import { randomColorMesh, randomlyEditedMesh } from './testUtils'

describe('fargeblanding', () => {
  it('treffer hvert knutepunkts farge nøyaktig, i begge blandingsmåter', () => {
    const mesh = randomColorMesh(4, 5, 3)
    const grid = buildColorGrid(4, 5, mesh.nodes.map((n) => n.color))
    for (const mode of ['smooth', 'linear'] as const) {
      mesh.nodes.forEach((node, i) => {
        const lab = sampleColor(grid, i % 5, Math.floor(i / 5), mode)
        const want = oklchToOklab(node.color)
        expect(lab.l).toBeCloseTo(want.l, 5)
        expect(lab.a).toBeCloseTo(want.a, 5)
        expect(lab.b).toBeCloseTo(want.b, 5)
      })
    }
  })

  it('blander i OKLab: midt mellom to komplementærfarger er nøytralt, ikke en tredje tone', () => {
    const grid = buildColorGrid(2, 2, [
      { l: 0.7, c: 0.15, h: 250 },
      { l: 0.7, c: 0.15, h: 70 },
      { l: 0.7, c: 0.15, h: 250 },
      { l: 0.7, c: 0.15, h: 70 },
    ])
    const mid = sampleColor(grid, 0.5, 0.5, 'smooth')
    expect(Math.hypot(mid.a, mid.b)).toBeLessThan(1e-6)
  })

  it('myk blanding er kontinuerlig deriverbar over rutegrensene', () => {
    const mesh = randomColorMesh(3, 4, 8)
    const grid = buildColorGrid(3, 4, mesh.nodes.map((n) => n.color))
    const h = 1e-4
    for (const V of [0.2, 1.4]) {
      for (const U of [1, 2]) {
        const left = (sampleColor(grid, U, V, 'smooth').l - sampleColor(grid, U - h, V, 'smooth').l) / h
        const right = (sampleColor(grid, U + h, V, 'smooth').l - sampleColor(grid, U, V, 'smooth').l) / h
        expect(Math.abs(left - right)).toBeLessThan(1e-2)
      }
    }
  })
})

describe('programvaretegning', () => {
  it('dekker hver piksel, uten hull, for tilfeldig deformerte gradienter', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const mesh = randomlyEditedMesh(2 + (seed % 5), 2 + ((seed * 3) % 5), seed)
      const { uncovered } = renderSoftware(staticFrame(mesh), 97, 61, { segments: 12 })
      expect(uncovered).toBe(0)
    }
  })

  it('dekker hver piksel også i animerte bilder', () => {
    const mesh = randomlyEditedMesh(3, 3, 5, 8)
    const animation = { ...defaultAnimation(99), motion: { ...defaultAnimation().motion, amplitudeX: 1, amplitudeY: 1 } }
    for (const t of [0, 3.3, 17, 101]) {
      const { uncovered } = renderSoftware(animatedFrame(mesh, animation, { motion: t, color: t }), 80, 45, { segments: 12 })
      expect(uncovered).toBe(0)
    }
  })

  it('gir nøyaktig samme bilde flis for flis som i ett stykke', () => {
    const frame = staticFrame(randomlyEditedMesh(4, 3, 21))
    const [width, height] = [83, 57]
    const whole = renderSoftware(frame, width, height, { dither: true }).pixels
    const tiles = tileRegions(width, height, 20)
    expect(tiles.reduce((sum, t) => sum + t.width * t.height, 0)).toBe(width * height)
    for (const region of tiles) {
      const { pixels, uncovered } = renderSoftware(frame, width, height, { dither: true, region })
      expect(uncovered).toBe(0)
      for (let y = 0; y < region.height; y++) {
        const row = pixels.subarray(y * region.width * 4, (y + 1) * region.width * 4)
        const start = ((region.y + y) * width + region.x) * 4
        expect(Array.from(row)).toEqual(Array.from(whole.subarray(start, start + region.width * 4)))
      }
    }
  })

  it('viser knutepunktets farge der punktet ligger', () => {
    const mesh = randomColorMesh(3, 3, 12)
    const { pixels } = renderSoftware(staticFrame(mesh), 101, 101)
    const center = (50 * 101 + 50) * 4
    const want = oklchToSrgb8(mesh.nodes[4].color)
    for (let ch = 0; ch < 3; ch++) expect(Math.abs(pixels[center + ch] - want[ch])).toBeLessThanOrEqual(2)
  })
})
