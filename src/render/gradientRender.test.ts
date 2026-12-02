// @vitest-environment node
/**
 * Gradientene slik nettleseren faktisk tegner dem (§ 14.1, mesh i § 14.2).
 *
 * `fill.ts` gjør en gradientdefinisjon til CSS uten å kjenne objektets
 * størrelse – en ekte CSS-gradient for objektets egne proporsjoner, et SVG-bilde
 * med `cover` for en flate med egne proporsjoner. `gradientPositionAt` er den
 * samme geometrien regnet ut med størrelsen kjent. Her tegnes mange gradienter
 * i mange boksformer i Chromium, og hver piksel som prøves, skal ha fargen
 * domenet sier: posisjonen på aksen fra `gradientPositionAt`, fargen fra
 * `gradientColorAt`. Da kan ikke rendringen og domenet gli fra hverandre – og
 * kontrastberegningen, som leser domenet, regner på det som faktisk vises.
 */

import { afterAll, describe, expect, it } from 'vitest'
import type { Browser } from 'puppeteer-core'
import { fillCss } from '../domain/fill'
import {
  gradientColorAt,
  gradientPositionAt,
  normalizeGradient,
  transitionWidth,
  type Gradient,
  type GradientInput,
} from '../domain/gradient'
import { builtInMeshGradients } from '../domain/gradientLibrary'
import { renderSoftware } from '../domain/mesh/software'
import { randomlyEditedMesh } from '../domain/mesh/testUtils'
import { meshStillFrame, normalizeMeshFill, type MeshFill } from '../domain/meshFill'
import { sharedBrowser } from './chromium'
import { decodePng } from './png'

const browserProvider = sharedBrowser(process.env as Record<string, string | undefined>)
let opened: Browser | null = null
afterAll(async () => {
  await opened?.close().catch(() => undefined)
})

const TIMEOUT_MS = 120_000
/**
 * 8-biters avrunding, at en piksel dekker et lite område av aksen der kurven
 * kan være bratt, og at et forskjøvet midtpunkt tegnes som rette linjer mellom
 * tette mellomstopp.
 */
const TOLERANCE = 6

function gradient(input: GradientInput): Gradient {
  const result = normalizeGradient(input)
  if (!result.ok) throw new Error(result.message)
  return result.value
}

const stops: GradientInput['stops'] = [
  { color: '#0f172a', start: 0, end: 10 },
  { color: '#f97316', start: 35, end: 45 },
  { color: '#22c55e', start: 70 },
  { color: '#e0f2fe' },
]

const GRADIENTS: Gradient[] = [
  gradient({ type: 'linear', angle: 90, stops, midpoints: [25, 50, 80] }),
  gradient({ type: 'linear', angle: 33, stops, midpoints: [70, 30, 50], aspectRatio: 1 }),
  gradient({ type: 'linear', angle: 200, stops, aspectRatio: 3.5 }),
  gradient({ type: 'linear', angle: 300, stops, midpoints: [10, 90, 50], aspectRatio: 0.2 }),
  gradient({ type: 'radial', stops, midpoints: [25, 50, 80] }),
  gradient({ type: 'radial', center: { x: 15, y: 80 }, stops, aspectRatio: 1 }),
  gradient({ type: 'radial', center: { x: 90, y: 10 }, stops, midpoints: [60, 40, 50], aspectRatio: 2.5 }),
  gradient({ type: 'radial', center: { x: 50, y: 30 }, stops, aspectRatio: 0.4 }),
]

/** Svært brede, svært høye og omtrent kvadratiske objekter. */
const BOXES = [
  { width: 640, height: 80 },
  { width: 90, height: 420 },
  { width: 300, height: 260 },
]

/** Prøvepunkt som ikke ligger tett ved en skarp kant, der kantutjevningen bestemmer. */
function nearSharpEdge(g: Gradient, position: number): boolean {
  return g.stops.slice(0, -1).some((stop, i) => transitionWidth(g, i) === 0 && Math.abs(stop.end - position) < 1.5)
}

describe('gradientene i nettleseren', () => {
  it(
    'har fargen domenet sier i hvert prøvepunkt, for begge typer og alle proporsjoner',
    async () => {
      opened = await browserProvider()
      const page = await opened.newPage()
      try {
        await page.setViewport({ width: 700, height: 460, deviceScaleFactor: 1 })
        let checked = 0
        for (const g of GRADIENTS) {
          for (const box of BOXES) {
            await page.setContent(
              `<body style="margin:0"><div style="width:${box.width}px;height:${box.height}px;background:${fillCss(g).replace(/"/g, '&quot;')}"></div></body>`,
            )
            const shot = decodePng(
              (await page.screenshot({ type: 'png', clip: { x: 0, y: 0, ...box } })) as Uint8Array,
            )
            for (let ix = 0; ix < 9; ix++) {
              for (let iy = 0; iy < 9; iy++) {
                const x = Math.floor(((ix + 0.5) / 9) * box.width)
                const y = Math.floor(((iy + 0.5) / 9) * box.height)
                const position = gradientPositionAt(g, box.width, box.height, x + 0.5, y + 0.5)
                if (nearSharpEdge(g, position)) continue
                const expected = gradientColorAt(g, position)
                const actual = shot.at(x, y)
                const label = `${JSON.stringify({ type: g.type, aspect: g.aspectRatio, box, x, y, position })}`
                expect(Math.abs(actual[0] - expected.r), label).toBeLessThanOrEqual(TOLERANCE)
                expect(Math.abs(actual[1] - expected.g), label).toBeLessThanOrEqual(TOLERANCE)
                expect(Math.abs(actual[2] - expected.b), label).toBeLessThanOrEqual(TOLERANCE)
                checked++
              }
            }
          }
        }
        expect(checked).toBeGreaterThan(GRADIENTS.length * BOXES.length * 60)
      } finally {
        await page.close()
      }
    },
    TIMEOUT_MS,
  )

  /*
   * En smal overgang på en svært beskåret flate: med proporsjoner 0,01 blir
   * flaten 100 ganger så høy som siden er bred, og 0,02 % av aksen er titalls
   * synlige piksler. Her må hver posisjon i tegningen beholde presisjonen sin –
   * ellers faller mellomstoppene sammen, og overgangen blir en skarp kant.
   * Prøvd for et forskjøvet midtpunkt og for de ytterste som er lov.
   */
  it(
    'tegner en smal overgang på en svært beskåret flate jevnt, også med ytterste midtpunkter',
    async () => {
      opened ??= await browserProvider()
      const page = await opened.newPage()
      const box = { width: 1600, height: 900 }
      try {
        await page.setViewport({ ...box, deviceScaleFactor: 1 })
        // Lineær: overgangen midt på den 160 000 piksler høye flaten. Radiær: en
        // ring nær sentrum av en ellipse som er langt større enn siden.
        const narrow = [
          { type: 'linear', angle: 180, edges: [49.99, 50.01] },
          { type: 'radial', center: { x: 50, y: 50 }, edges: [0.29, 0.31] },
        ] as const
        const cases = narrow.flatMap((shape) => [10, 50, 0.01, 99.99].map((midpoint) => ({ shape, midpoint })))
        for (const { shape, midpoint } of cases) {
          const [from, to] = shape.edges
          const g = gradient({
            ...shape,
            stops: [
              { color: '#000000', start: 0, end: from },
              { color: '#ffffff', start: to, end: 100 },
            ],
            midpoints: [midpoint],
            aspectRatio: 0.01,
          })
          await page.setContent(
            `<body style="margin:0"><div style="width:${box.width}px;height:${box.height}px;background:${fillCss(g).replace(/"/g, '&quot;')}"></div></body>`,
          )
          const shot = decodePng((await page.screenshot({ type: 'png', clip: { x: 0, y: 0, ...box } })) as Uint8Array)
          const x = box.width / 2
          let inside = 0
          for (let y = 0; y < box.height; y++) {
            const position = gradientPositionAt(g, box.width, box.height, x + 0.5, y + 0.5)
            if (position <= from || position >= to) continue
            inside++
            // En piksel dekker et stykke av aksen; fargen skal ligge innenfor det domenet gir over det
            // stykket. Halvannen piksel, fordi en hundre ganger forstørret flate kan legge en kurve en
            // brøkdel av en piksel forskjøvet.
            const footprint = [-0.25, 0, 0.25, 0.5, 0.75, 1, 1.25].map(
              (f) => gradientColorAt(g, gradientPositionAt(g, box.width, box.height, x + 0.5, y + f)).r,
            )
            const actual = shot.at(x, y)[0]
            const label = JSON.stringify({ type: g.type, midpoint, y, position, footprint, actual })
            expect(actual, label).toBeGreaterThanOrEqual(Math.min(...footprint) - TOLERANCE)
            expect(actual, label).toBeLessThanOrEqual(Math.max(...footprint) + TOLERANCE)
          }
          // Overgangen er synlig over mange piksler, ikke en kant.
          expect(inside, g.type).toBeGreaterThan(15)
        }
      } finally {
        await page.close()
      }
    },
    TIMEOUT_MS,
  )
})

/* ------------------------------------------------------------------ *
 * Mesh-gradienter (§ 14.2)
 * ------------------------------------------------------------------ */

/**
 * En mesh-gradient tegnes som et ferdig stillbilde med `cover` eller strukket
 * til objektet. Hver piksel skal ha fargen motorens egen tegning av flaten gir
 * på det stedet: flaten tegnet direkte i full størrelse, lagt over objektet
 * etter den samme regelen (sentrert, dekker, beskjæres). Avviket er
 * oppskaleringen av et glatt bilde og ditheringen.
 */
const MESH_TOLERANCE = 8
const MESH_MEAN_TOLERANCE = 1.5

function meshOf(input: unknown): MeshFill {
  const result = normalizeMeshFill(input)
  if (!result.ok) throw new Error(result.message)
  return result.value
}

describe('mesh-gradientene i nettleseren', () => {
  it(
    'har fargen motoren gir i hvert prøvepunkt, for alle proporsjoner og med gjennomsiktighet',
    async () => {
      const [pastell, , , aurora] = builtInMeshGradients().map((entry) => entry.gradient as MeshFill)
      const edited = meshOf({ type: 'mesh', mesh: randomlyEditedMesh(5, 6, 4) })
      const fills = [
        pastell,
        meshOf({ ...aurora, aspectRatio: 1 }),
        meshOf({ ...edited, aspectRatio: 2.5 }),
        meshOf({ ...edited, aspectRatio: 0.4 }),
        meshOf({ ...aurora, mesh: { ...aurora.mesh, interpolation: 'linear' } }),
      ]
      opened ??= await browserProvider()
      const page = await opened.newPage()
      try {
        await page.setViewport({ width: 700, height: 460, deviceScaleFactor: 1 })
        let checked = 0
        for (const fill of fills) {
          for (const box of BOXES) {
            for (const opacity of [1, 0.6]) {
              await page.setContent(
                `<body style="margin:0;background:#ffffff"><div style="width:${box.width}px;height:${box.height}px;background:${fillCss(fill, { opacity }).replace(/"/g, '&quot;')}"></div></body>`,
              )
              const shot = decodePng((await page.screenshot({ type: 'png', clip: { x: 0, y: 0, ...box } })) as Uint8Array)
              const surface =
                fill.aspectRatio === null
                  ? { width: box.width, height: box.height }
                  : {
                      width: Math.max(box.width, box.height * fill.aspectRatio),
                      height: Math.max(box.width, box.height * fill.aspectRatio) / fill.aspectRatio,
                    }
              const w = Math.round(surface.width)
              const h = Math.round(surface.height)
              const { pixels } = renderSoftware(meshStillFrame(fill), w, h)
              const offset = { x: (w - box.width) / 2, y: (h - box.height) / 2 }
              let total = 0
              let count = 0
              for (let ix = 0; ix < 9; ix++) {
                for (let iy = 0; iy < 9; iy++) {
                  const x = Math.floor(((ix + 0.5) / 9) * box.width)
                  const y = Math.floor(((iy + 0.5) / 9) * box.height)
                  const sx = Math.min(w - 1, Math.max(0, Math.floor(x + offset.x)))
                  const sy = Math.min(h - 1, Math.max(0, Math.floor(y + offset.y)))
                  const actual = shot.at(x, y)
                  for (let c = 0; c < 3; c++) {
                    // Over hvitt: fargen blandet med hvitt etter dekkevnen.
                    const expected = pixels[(sy * w + sx) * 4 + c] * opacity + 255 * (1 - opacity)
                    const label = JSON.stringify({ aspect: fill.aspectRatio, box, opacity, x, y, c, expected, actual: actual[c] })
                    expect(Math.abs(actual[c] - expected), label).toBeLessThanOrEqual(MESH_TOLERANCE)
                    total += Math.abs(actual[c] - expected)
                    count++
                  }
                  checked++
                }
              }
              expect(total / count).toBeLessThanOrEqual(MESH_MEAN_TOLERANCE)
            }
          }
        }
        expect(checked).toBe(fills.length * BOXES.length * 2 * 81)
      } finally {
        await page.close()
      }
    },
    TIMEOUT_MS,
  )

  it(
    'følger objektets avrundede hjørner',
    async () => {
      const fill = builtInMeshGradients()[3].gradient as MeshFill
      opened ??= await browserProvider()
      const page = await opened.newPage()
      try {
        await page.setViewport({ width: 300, height: 200, deviceScaleFactor: 1 })
        await page.setContent(
          `<body style="margin:0;background:#ffffff"><div style="width:300px;height:200px;border-radius:60px;background:${fillCss(fill).replace(/"/g, '&quot;')}"></div></body>`,
        )
        const shot = decodePng((await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 300, height: 200 } })) as Uint8Array)
        expect(shot.at(2, 2).slice(0, 3)).toEqual([255, 255, 255])
        expect(shot.at(150, 100).slice(0, 3)).not.toEqual([255, 255, 255])
      } finally {
        await page.close()
      }
    },
    TIMEOUT_MS,
  )
})
