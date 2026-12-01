/**
 * Kontrollverktøy for PDF-eksporten: sammenligner PDF-sider med skjermbilder,
 * og leser hva en PDF faktisk inneholder.
 *
 * Brukes av `pdfParity.test.ts` og av den lokale kjøringen mot ekte dekk som
 * er beskrevet i `docs/PDF_EXPORT.md`. Ingenting i appen eller på serveren
 * bruker det.
 *
 * To spørsmål holdes fra hverandre, fordi bare det ene er en feil:
 *
 *  - **Kantutjevning.** To rasteriserere (Chromium for skjermbildet, Poppler
 *    for PDF-siden) farger kantpiksler litt ulikt. En piksel regnes som
 *    forklart når fargen ligger innenfor fargespennet til nabopikslene i det
 *    andre bildet, innenfor én CSS-piksel. En glyfkant som er halvveis grå i det
 *    ene bildet og tredjedels grå i det andre, er da den samme kanten.
 *  - **Reelle forskjeller.** En linje som brytes annerledes, en tekst i annen
 *    størrelse, et element som er flyttet mer enn én CSS-piksel, eller en flate i
 *    en annen farge, gir piksler som ikke kan forklares slik. De samles i
 *    områder, og områdene rapporteres i slidens egne koordinater.
 */

import { deflateSync, inflateSync } from 'node:zlib'
import type { Bitmap } from './png'

export interface DiffRegion {
  /** I slidens CSS-piksler (1600 × 900). */
  x: number
  y: number
  width: number
  height: number
  /** Antall uforklarte enhetspiksler i området. */
  pixels: number
}

export interface PageDiff {
  /** Andel piksler som ikke er identiske (utover støy). Mest kantutjevning. */
  differingRatio: number
  /** Andel piksler som ikke kan forklares som kantutjevning. */
  unexplainedRatio: number
  unexplainedPixels: number
  /** Sammenhengende områder med reelle forskjeller. Tomt når siden stemmer. */
  regions: DiffRegion[]
  /**
   * Per enhetspiksel: 0 forklart, 1 uforklart, men bare en tynn kant,
   * 2 del av en reell forskjell. Brukes til forskjellsbildet i rapporten.
   */
  mask: Uint8Array
}

export interface CompareOptions {
  /** Enhetspiksler per CSS-piksel i begge bildene. */
  scale: number
  /** Fargeforskjell (per kanal, 0–255) som regnes som ren støy. */
  noise?: number
  /** Toleranse utover nabolagets fargespenn. */
  tolerance?: number
  /** Hvor langt unna (i CSS-piksler) en kant kan ligge og fortsatt være samme kant. */
  radius?: number
  /** Minste antall uforklarte enhetspiksler i en rute før ruten teller. */
  minTilePixels?: number
}

const TILE_CSS_PX = 8

export function compareBitmaps(a: Bitmap, b: Bitmap, options: CompareOptions): PageDiff {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`Bildene har ulik størrelse: ${a.width}×${a.height} og ${b.width}×${b.height}.`)
  }
  const { width, height } = a
  const noise = options.noise ?? 8
  const tolerance = options.tolerance ?? 8
  const radius = Math.max(1, Math.round((options.radius ?? 0.5) * options.scale))
  const tile = TILE_CSS_PX * options.scale
  const minTilePixels = options.minTilePixels ?? 2 * options.scale * options.scale
  const pa = rgbOf(a)
  const pb = rgbOf(b)

  const mask = new Uint8Array(width * height)
  const tilesX = Math.ceil(width / tile)
  const tilesY = Math.ceil(height / tile)
  const tileCounts = new Uint32Array(tilesX * tilesY)
  let differing = 0
  let unexplained = 0

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 3
      let delta = 0
      for (let c = 0; c < 3; c += 1) delta = Math.max(delta, Math.abs(pa[index + c] - pb[index + c]))
      if (delta <= noise) continue
      differing += 1
      if (
        withinNeighbourhood(pa, index, pb, x, y, width, height, radius, tolerance) &&
        withinNeighbourhood(pb, index, pa, x, y, width, height, radius, tolerance)
      ) {
        continue
      }
      unexplained += 1
      mask[y * width + x] = 1
    }
  }

  // Uforklarte piksler som står alene eller i en tynn kant, er kantutjevning
  // som falt utenfor toleransen (typisk rundt en skygge eller en tynn glyf).
  // En reell forskjell – en flyttet linje, en annen farge, en større tekst –
  // er en flate eller en bred stripe. Bare piksler med minst fire uforklarte
  // naboer teller derfor med i områdene.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (mask[y * width + x] !== 1 || neighbours(mask, x, y, width, height) < 8) continue
      mask[y * width + x] = 2
      tileCounts[Math.floor(y / tile) * tilesX + Math.floor(x / tile)] += 1
    }
  }

  return {
    differingRatio: differing / (width * height),
    unexplainedRatio: unexplained / (width * height),
    unexplainedPixels: unexplained,
    regions: regionsOf(tileCounts, tilesX, tilesY, tile, minTilePixels, options.scale, width, height),
    mask,
  }
}

function neighbours(mask: Uint8Array, x: number, y: number, width: number, height: number): number {
  let count = 0
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if ((dx === 0 && dy === 0) || x + dx < 0 || y + dy < 0 || x + dx >= width || y + dy >= height) continue
      if (mask[(y + dy) * width + x + dx] !== 0) count += 1
    }
  }
  return count
}

/** Om fargen i `own` ligger innenfor fargespennet rundt samme punkt i `other`. */
function withinNeighbourhood(
  own: Uint8Array,
  index: number,
  other: Uint8Array,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  tolerance: number,
): boolean {
  for (let c = 0; c < 3; c += 1) {
    let low = 255
    let high = 0
    for (let dy = -radius; dy <= radius; dy += 1) {
      const ny = y + dy
      if (ny < 0 || ny >= height) continue
      for (let dx = -radius; dx <= radius; dx += 1) {
        const nx = x + dx
        if (nx < 0 || nx >= width) continue
        const value = other[(ny * width + nx) * 3 + c]
        if (value < low) low = value
        if (value > high) high = value
      }
    }
    const value = own[index + c]
    if (value < low - tolerance || value > high + tolerance) return false
  }
  return true
}

/** Ruter med nok uforklarte piksler, slått sammen til sammenhengende områder. */
function regionsOf(
  counts: Uint32Array,
  tilesX: number,
  tilesY: number,
  tile: number,
  minTilePixels: number,
  scale: number,
  width: number,
  height: number,
): DiffRegion[] {
  const seen = new Uint8Array(counts.length)
  const regions: DiffRegion[] = []
  for (let start = 0; start < counts.length; start += 1) {
    if (seen[start] || counts[start] < minTilePixels) continue
    let minX = Infinity
    let minY = Infinity
    let maxX = -1
    let maxY = -1
    let pixels = 0
    const queue = [start]
    seen[start] = 1
    while (queue.length > 0) {
      const current = queue.pop()!
      const tx = current % tilesX
      const ty = Math.floor(current / tilesX)
      minX = Math.min(minX, tx)
      minY = Math.min(minY, ty)
      maxX = Math.max(maxX, tx)
      maxY = Math.max(maxY, ty)
      pixels += counts[current]
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = tx + dx
        const ny = ty + dy
        if (nx < 0 || ny < 0 || nx >= tilesX || ny >= tilesY) continue
        const next = ny * tilesX + nx
        if (seen[next] || counts[next] < minTilePixels) continue
        seen[next] = 1
        queue.push(next)
      }
    }
    const x0 = minX * tile
    const y0 = minY * tile
    regions.push({
      x: Math.round(x0 / scale),
      y: Math.round(y0 / scale),
      width: Math.round((Math.min(width, (maxX + 1) * tile) - x0) / scale),
      height: Math.round((Math.min(height, (maxY + 1) * tile) - y0) / scale),
      pixels,
    })
  }
  return regions.sort((first, second) => second.pixels - first.pixels)
}

function rgbOf(bitmap: Bitmap): Uint8Array {
  const out = new Uint8Array(bitmap.width * bitmap.height * 3)
  for (let y = 0; y < bitmap.height; y += 1) {
    for (let x = 0; x < bitmap.width; x += 1) {
      const [r, g, b, alpha] = bitmap.at(x, y)
      const index = (y * bitmap.width + x) * 3
      // Gjennomsiktige piksler legges på hvitt, som en PDF-leser gjør.
      const a = alpha / 255
      out[index] = Math.round(r * a + 255 * (1 - a))
      out[index + 1] = Math.round(g * a + 255 * (1 - a))
      out[index + 2] = Math.round(b * a + 255 * (1 - a))
    }
  }
  return out
}

/**
 * Et bilde for rapporten: skjermbildet til venstre, PDF-siden i midten og
 * forskjellene til høyre over et blekt skjermbilde: reelle forskjeller i rødt,
 * uforklarte tynne kanter i oransje.
 */
export function diffImage(a: Bitmap, b: Bitmap, diff: PageDiff): Uint8Array {
  const { width, height } = a
  const out = new Uint8Array(width * 3 * height * 3)
  const stride = width * 3 * 3
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [ar, ag, ab] = a.at(x, y)
      const [br, bg, bb] = b.at(x, y)
      const row = y * stride
      out.set([ar, ag, ab], row + x * 3)
      out.set([br, bg, bb], row + (width + x) * 3)
      const marked = diff.mask[y * width + x]
      const pale = (value: number) => Math.round(255 - (255 - value) * 0.25)
      out.set(
        marked === 2 ? [220, 20, 60] : marked === 1 ? [245, 170, 60] : [pale(ar), pale(ag), pale(ab)],
        row + (2 * width + x) * 3,
      )
    }
  }
  return encodePng(width * 3, height, out)
}

/** En enkel PNG-koder for 8-biters RGB. */
export function encodePng(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const raw = new Uint8Array((width * 3 + 1) * height)
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 3 + 1)] = 0
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1)
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 2, 0, 0, 0], 8)
  return concatBytes([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', new Uint8Array(deflateSync(raw))),
    chunk('IEND', new Uint8Array()),
  ])
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** Hva en PDF inneholder, lest fra filens egne objekter. */
export interface PdfStructure {
  pageCount: number
  /** Sidestørrelser i punkter, som `[bredde, høyde]`. */
  pageSizes: Array<[number, number]>
  fonts: Array<{ baseFont: string; subtype: string; embedded: boolean; toUnicode: boolean }>
  /** Bilder med fargerom: `DeviceGray` er Chromiums masker for skygger og gjennomsiktighet. */
  images: Array<{ width: number; height: number; filter: string; colorSpace: string }>
  /** Antall tekstobjekter (`BT … ET`) i sidenes innhold. */
  textObjects: number
  /** Antall tegneoperasjoner for vektorstier (fyll og strek). */
  pathPaints: number
  /** Antall bilder og skjemaobjekter som tegnes (`Do`). */
  xobjectPaints: number
}

/**
 * Leser objektene i en PDF slik Chromium (Skia) skriver dem: vanlige objekter
 * med Flate-komprimerte strømmer. Ikke en generell PDF-leser, men nok til å
 * svare på om tekst, fonter, vektorer og bilder faktisk er der.
 */
export function inspectPdf(bytes: Uint8Array): PdfStructure {
  const text = latin1(bytes)
  const objects = [...text.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)]
  const structure: PdfStructure = {
    pageCount: 0,
    pageSizes: [],
    fonts: [],
    images: [],
    textObjects: 0,
    pathPaints: 0,
    xobjectPaints: 0,
  }
  const descriptors = new Map<string, boolean>()
  const fontEntries: Array<{ dict: string }> = []

  for (const match of objects) {
    const body = match[2]
    const streamAt = body.indexOf('stream')
    const dict = streamAt >= 0 ? body.slice(0, streamAt) : body
    if (/\/Type\s*\/Page\b/.test(dict)) {
      structure.pageCount += 1
      const box = /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(dict)
      if (box) structure.pageSizes.push([roundPt(Number(box[3]) - Number(box[1])), roundPt(Number(box[4]) - Number(box[2]))])
    }
    if (/\/Type\s*\/FontDescriptor\b/.test(dict)) {
      descriptors.set(match[1], /\/FontFile[23]?\b/.test(dict))
    }
    if (/\/Type\s*\/Font\b/.test(dict)) fontEntries.push({ dict })
    if (/\/Subtype\s*\/Image\b/.test(dict)) {
      structure.images.push({
        width: Number(/\/Width\s+(\d+)/.exec(dict)?.[1] ?? 0),
        height: Number(/\/Height\s+(\d+)/.exec(dict)?.[1] ?? 0),
        filter: /\/Filter\s*\/(\w+)/.exec(dict)?.[1] ?? 'none',
        colorSpace: /\/ColorSpace\s*\/(\w+)/.exec(dict)?.[1] ?? (/\/ColorSpace\b/.test(dict) ? 'indirect' : 'none'),
      })
      continue
    }
    if (streamAt < 0 || /\/Subtype\s*\/(Type1C|CIDFontType0C|OpenType)|\/Length1\b/.test(dict)) continue
    const content = streamContent(bytes, match.index! + match[0].indexOf('stream'), dict)
    if (content === null) continue
    structure.textObjects += (content.match(/(^|\s)BT(\s|$)/g) ?? []).length
    structure.pathPaints += (content.match(/(^|\s)(f\*?|S|B\*?|b\*?)(?=\s|$)/g) ?? []).length
    structure.xobjectPaints += (content.match(/\/[\w.-]+\s+Do\b/g) ?? []).length
  }

  for (const { dict } of fontEntries) {
    const subtype = /\/Subtype\s*\/(\w+)/.exec(dict)?.[1] ?? ''
    // En sammensatt font (Type0) har selve fonten i en etterkommer.
    if (subtype === 'Type0') continue
    const descriptor = /\/FontDescriptor\s+(\d+)\s+0\s+R/.exec(dict)?.[1]
    structure.fonts.push({
      baseFont: /\/BaseFont\s*\/([^\s/>]+)/.exec(dict)?.[1] ?? '',
      subtype,
      // En Type 3-font har glyfene som tegneprosedyrer i selve fontobjektet.
      embedded: subtype === 'Type3' || (descriptor ? descriptors.get(descriptor) === true : false),
      toUnicode: false,
    })
  }
  // ToUnicode står på toppnivåfonten (Type0 eller enkel font). Er alle
  // toppnivåfontene utstyrt med den, kan tekst kopieres og søkes i.
  const topLevel = fontEntries.filter(({ dict }) => !/\/Subtype\s*\/CIDFontType/.test(dict))
  const allMapped = topLevel.length > 0 && topLevel.every(({ dict }) => /\/ToUnicode\b/.test(dict))
  for (const font of structure.fonts) font.toUnicode = allMapped
  return structure
}

function streamContent(bytes: Uint8Array, streamKeyword: number, dict: string): string | null {
  let start = streamKeyword + 'stream'.length
  if (bytes[start] === 0x0d) start += 1
  if (bytes[start] === 0x0a) start += 1
  const length = Number(/\/Length\s+(\d+)(?!\s+0\s+R)/.exec(dict)?.[1] ?? NaN)
  if (!Number.isFinite(length)) return null
  const data = bytes.subarray(start, start + length)
  try {
    return latin1(/\/FlateDecode\b/.test(dict) ? new Uint8Array(inflateSync(data)) : data)
  } catch {
    return null
  }
}

function latin1(bytes: Uint8Array): string {
  let out = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    out += String.fromCharCode(...bytes.subarray(i, i + step))
  }
  return out
}

function roundPt(value: number): number {
  return Math.round(value * 1000) / 1000
}
