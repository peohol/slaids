/**
 * PROTOTYPE – leser format, størrelse og noen få egenskaper rett av bytene.
 *
 * Bare for sondene. Produksjonskoden har allerede dette i `src/domain/imageBytes.ts`
 * (format) og `src/domain/imageFile.ts` (størrelse); denne lille kopien finnes
 * fordi et `.mjs`-skript ikke kan importere TypeScript-kildene direkte.
 */

function ascii(bytes, start, length) {
  return String.fromCharCode(...bytes.subarray(start, start + length))
}

function u16be(b, i) {
  return (b[i] << 8) | b[i + 1]
}

function u32be(b, i) {
  return ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3]
}

/** JPEG: størrelse fra første SOF-markør, og EXIF-orientering hvis APP1 har den. */
function jpegInfo(b) {
  let i = 2
  let orientation = null
  let hasExif = false
  let hasIcc = false
  while (i + 4 < b.length) {
    if (b[i] !== 0xff) return { orientation, hasExif, hasIcc }
    const marker = b[i + 1]
    const length = u16be(b, i + 2)
    if (marker === 0xe1 && ascii(b, i + 4, 4) === 'Exif') {
      hasExif = true
      orientation = exifOrientation(b.subarray(i + 10, i + 2 + length))
    }
    if (marker === 0xe2 && ascii(b, i + 4, 11) === 'ICC_PROFILE') hasIcc = true
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return {
        height: u16be(b, i + 5),
        width: u16be(b, i + 7),
        progressive: marker === 0xc2,
        orientation,
        hasExif,
        hasIcc,
      }
    }
    i += 2 + length
  }
  return { orientation, hasExif, hasIcc }
}

function exifOrientation(tiff) {
  if (tiff.length < 8) return null
  const little = ascii(tiff, 0, 2) === 'II'
  const r16 = (i) => (little ? tiff[i] | (tiff[i + 1] << 8) : u16be(tiff, i))
  const r32 = (i) => (little ? tiff[i] + (tiff[i + 1] << 8) + (tiff[i + 2] << 16) + tiff[i + 3] * 2 ** 24 : u32be(tiff, i))
  const ifd = r32(4)
  const count = r16(ifd)
  for (let n = 0; n < count; n += 1) {
    const entry = ifd + 2 + n * 12
    if (r16(entry) === 0x0112) return r16(entry + 8)
  }
  return null
}

const PNG_COLOR_TYPES = { 0: 'grå', 2: 'RGB', 3: 'palett', 4: 'grå+alfa', 6: 'RGBA' }

function pngInfo(b) {
  const colorType = b[25]
  let hasTrns = false
  let i = 8
  while (i + 8 < b.length) {
    const length = u32be(b, i)
    const type = ascii(b, i + 4, 4)
    if (type === 'tRNS') hasTrns = true
    if (type === 'IDAT') break
    i += 12 + length
  }
  return {
    width: u32be(b, 16),
    height: u32be(b, 20),
    colorType: PNG_COLOR_TYPES[colorType] ?? String(colorType),
    hasAlphaChannel: colorType === 4 || colorType === 6 || hasTrns,
  }
}

function webpInfo(b) {
  const chunk = ascii(b, 12, 4)
  if (chunk === 'VP8X') {
    return {
      width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)),
      height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)),
      hasAlphaChannel: Boolean(b[20] & 0x10),
    }
  }
  if (chunk === 'VP8L') {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, hasAlphaChannel: Boolean((bits >> 28) & 1) }
  }
  if (chunk === 'VP8 ') return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff, hasAlphaChannel: false }
  return {}
}

/** Hva bytene faktisk er. HTML gjenkjennes så en innloggings- eller feilside ikke tas for et bilde. */
export function describeBytes(bytes) {
  if (bytes.length === 0) return { format: 'tom' }
  if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return { format: 'png', ...pngInfo(bytes) }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { format: 'jpeg', ...jpegInfo(bytes) }
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return { format: 'webp', ...webpInfo(bytes) }
  if (ascii(bytes, 0, 3) === 'GIF') return { format: 'gif', width: bytes[6] | (bytes[7] << 8), height: bytes[8] | (bytes[9] << 8) }
  if (ascii(bytes, 4, 4) === 'ftyp') return { format: `iso-bmff (${ascii(bytes, 8, 4)})` }
  const head = new TextDecoder().decode(bytes.subarray(0, 4096))
  if (/^\s*(<!doctype html|<html)/i.test(head)) {
    const title = /<title>([^<]{0,120})/i.exec(head)?.[1] ?? null
    return { format: 'html', title }
  }
  if (/^\s*\{/.test(head)) {
    try {
      const json = JSON.parse(new TextDecoder().decode(bytes))
      return { format: 'json', error: json.error ? { code: json.error.code, message: json.error.message, reason: json.error.errors?.[0]?.reason ?? json.error.status } : null, keys: Object.keys(json) }
    } catch {
      return { format: 'json?' }
    }
  }
  return { format: 'ukjent', head: head.slice(0, 60) }
}
