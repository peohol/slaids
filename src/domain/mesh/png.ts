/**
 * PNG-koding av et RGBA-bilde, synkront og likt overalt (nettleser, server,
 * tester): stillbildet av en mesh-gradient (§ 14.2) må kunne lages uten
 * lerret og uten å vente, også i statisk HTML på serveren.
 *
 * Radene filtreres med «Up» (forskjellen fra raden over), som gjør et glatt
 * fargeforløp til nesten bare små tall; `fflate` komprimerer.
 */

import { zlibSync } from 'fflate'

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

const SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

export interface PngOptions {
  /**
   * Dekkevne for hele bildet, 0–255. Med 255 (standard) lagres bildet uten
   * alfakanal; ellers får hver piksel denne dekkevnen.
   */
  alpha?: number
  /** Komprimeringsnivå 0–9 (0 = ingen, raskest). */
  level?: number
}

/** `rgba` er `width × height` piksler, radvis ovenfra, fire byte per piksel. */
export function encodePng(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: PngOptions = {},
): Uint8Array {
  const alpha = Math.max(0, Math.min(255, Math.round(options.alpha ?? 255)))
  const channels = alpha === 255 ? 3 : 4
  const stride = width * channels + 1
  const raw = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const row = y * stride
    raw[row] = 2 // Up
    for (let x = 0; x < width; x++) {
      const source = (y * width + x) * 4
      const above = source - width * 4
      const target = row + 1 + x * channels
      for (let c = 0; c < 3; c++) raw[target + c] = (rgba[source + c] - (y > 0 ? rgba[above + c] : 0)) & 0xff
      // Dekkevnen er den samme i hver rad, så forskjellen fra raden over er 0.
      if (channels === 4) raw[target + 3] = y > 0 ? 0 : alpha
    }
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = 8 // bit per kanal
  header[9] = channels === 4 ? 6 : 2 // RGBA eller RGB
  const level = Math.max(0, Math.min(9, Math.round(options.level ?? 6))) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
  const parts = [SIGNATURE, chunk('IHDR', header), chunk('IDAT', zlibSync(raw, { level })), chunk('IEND', new Uint8Array(0))]
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** Bytene som base64, i biter så ingen streng blir for lang for `String.fromCharCode`. */
export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}
