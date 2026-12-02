// @vitest-environment node
/**
 * Gradientene slik nettleseren faktisk tegner dem (§ 14.1).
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
