/**
 * Sammenligningen i `pdfParity.ts` må skille kantutjevning fra reelle feil.
 *
 * En sammenligning som aldri finner noe, er like verdiløs som en som alltid
 * gjør det. Her tegnes det samme motivet to ganger med kjente forskjeller:
 * kanter som er farget litt ulikt (kantutjevning) skal godtas, mens en flytting
 * over én CSS-piksel, en annen farge på en flate og en større tekst skal gi
 * områder på riktig sted.
 */

import { describe, expect, it } from 'vitest'
import { compareBitmaps, encodePng, inspectPdf } from './pdfParity'
import { decodePng } from './png'
import type { Bitmap } from './png'

const SCALE = 2
const WIDTH = 200 * SCALE
const HEIGHT = 100 * SCALE

type Paint = (x: number, y: number) => [number, number, number]

function bitmap(paint: Paint): Bitmap {
  return {
    width: WIDTH,
    height: HEIGHT,
    at: (x, y) => [...paint(x, y), 255],
  }
}

/**
 * Et kort med «tekst»: mørke streker på hvit flate, der kantpikslene får en
 * mellomfarge som avhenger av `edge` – slik to rasteriserere farger dem ulikt.
 */
function card(options: { offsetX?: number; fill?: [number, number, number]; edge?: number; glyphHeight?: number } = {}): Paint {
  const { offsetX = 0, fill = [255, 255, 255], edge = 0.5, glyphHeight = 12 * SCALE } = options
  return (x, y) => {
    const inCard = x >= 20 * SCALE && x < 180 * SCALE && y >= 10 * SCALE && y < 90 * SCALE
    if (!inCard) return [40, 60, 80]
    const local = x - 30 * SCALE - offsetX
    const top = 40 * SCALE
    const inLine = y >= top && y < top + glyphHeight
    // Strekene er 3 CSS-piksler brede med 3 CSS-piksler mellomrom.
    const column = local >= 0 && local < 120 * SCALE ? local % (6 * SCALE) : -1
    if (inLine && column >= 0 && column < 3 * SCALE) {
      const isEdge = column === 0 || column === 3 * SCALE - 1
      const value = isEdge ? Math.round(255 * edge) : 20
      return [value, value, value]
    }
    return fill
  }
}

describe('sammenligningen av PDF-sider og skjermbilder', () => {
  it('godtar ulik kantutjevning', () => {
    const diff = compareBitmaps(bitmap(card({ edge: 0.3 })), bitmap(card({ edge: 0.7 })), { scale: SCALE })
    expect(diff.differingRatio).toBeGreaterThan(0)
    expect(diff.regions).toEqual([])
  })

  it('godtar en forskyvning under én CSS-piksel', () => {
    const diff = compareBitmaps(bitmap(card()), bitmap(card({ offsetX: 1 })), { scale: SCALE })
    expect(diff.regions).toEqual([])
  })

  it('finner tekst som er flyttet mer enn én CSS-piksel', () => {
    const diff = compareBitmaps(bitmap(card()), bitmap(card({ offsetX: 2 * SCALE })), { scale: SCALE })
    expect(diff.regions.length).toBeGreaterThan(0)
    const [region] = diff.regions
    // Området ligger der strekene står, i slidens egne koordinater.
    expect(region.y).toBeGreaterThanOrEqual(32)
    expect(region.y + region.height).toBeLessThanOrEqual(64)
  })

  it('finner en flate i en annen farge', () => {
    const diff = compareBitmaps(bitmap(card()), bitmap(card({ fill: [235, 235, 255] })), { scale: SCALE })
    expect(diff.regions.length).toBeGreaterThan(0)
    expect(diff.unexplainedRatio).toBeGreaterThan(0.2)
  })

  it('finner tekst i en annen størrelse', () => {
    const diff = compareBitmaps(bitmap(card()), bitmap(card({ glyphHeight: 15 * SCALE })), { scale: SCALE })
    expect(diff.regions.length).toBeGreaterThan(0)
  })

  it('leser PNG-en den selv skriver', () => {
    const rgb = new Uint8Array(4 * 2 * 3).map((_, index) => (index * 37) % 256)
    const decoded = decodePng(encodePng(4, 2, rgb))
    expect(decoded.at(3, 1).slice(0, 3)).toEqual([...rgb.subarray(21, 24)])
  })
})

describe('lesingen av PDF-struktur', () => {
  it('teller sider, fonter, bilder, tekst og stier i en enkel PDF', () => {
    const content = 'BT /F1 12 Tf (Hei) Tj ET 0 0 10 10 re f /Im1 Do'
    const pdf = [
      '%PDF-1.4',
      '1 0 obj << /Type /Page /MediaBox [0 0 1200 675] >> endobj',
      '2 0 obj << /Type /Font /Subtype /Type0 /BaseFont /AAAAAA+Font /ToUnicode 6 0 R >> endobj',
      '3 0 obj << /Type /Font /Subtype /CIDFontType2 /BaseFont /AAAAAA+Font /FontDescriptor 4 0 R >> endobj',
      '4 0 obj << /Type /FontDescriptor /FontFile2 5 0 R >> endobj',
      `7 0 obj << /Length ${content.length} >> stream\n${content}\nendstream endobj`,
      '8 0 obj << /Type /XObject /Subtype /Image /Width 640 /Height 480 /ColorSpace /DeviceRGB /Filter /DCTDecode /Length 0 >> stream\n\nendstream endobj',
      '%%EOF',
    ].join('\n')
    const structure = inspectPdf(new TextEncoder().encode(pdf))
    expect(structure.pageCount).toBe(1)
    expect(structure.pageSizes).toEqual([[1200, 675]])
    expect(structure.fonts).toEqual([{ baseFont: 'AAAAAA+Font', subtype: 'CIDFontType2', embedded: true, toUnicode: true }])
    expect(structure.images).toEqual([{ width: 640, height: 480, filter: 'DCTDecode', colorSpace: 'DeviceRGB' }])
    expect(structure.textObjects).toBe(1)
    expect(structure.pathPaints).toBe(1)
    expect(structure.xobjectPaints).toBe(1)
  })
})
