/**
 * Pikselarbeidet på serveren: dekod, skaler, se på pikslene, kod.
 *
 * Motstykket til `state/imagePipeline.ts`, for filer som aldri er innom en
 * nettleser. Reglene – når en fil tegnes på nytt, hvilke formater som er lov,
 * om resultatet er verdt å beholde – er de samme og ligger i `domain/`.
 *
 * sharp lastes først når en fil faktisk skal behandles. Biblioteket er innebygd
 * maskinkode, og en installasjon der det ikke lar seg laste, skal fortsatt svare
 * på alt annet; opplastingen lagrer da filen som den er.
 */

import type { Sharp } from 'sharp'
import { rasterFacts } from '../../domain/imageMetadata'
import { encodingChoices, type EncodingChoice } from '../../domain/imageOptimization'
import { readTraits, UnreadableImageError, type RasterProcess } from '../../domain/rasterOptimization'

/**
 * Det største bildet serveren pakker ut. Fire byte per piksel gjør dette til
 * 100 MB, og et bilde kan være langt større utpakket enn filen antyder. Et
 * større bilde lagres som det er, og kan gjøres mindre i editoren.
 */
export const MAX_DECODED_PIXELS = 25_000_000

async function loadSharp() {
  const { default: sharp } = await import('sharp')
  // Ingen fil behandles to ganger, så et mellomlager ville bare holdt på minnet.
  sharp.cache(false)
  return sharp
}

export const sharpRasterProcess: RasterProcess = async (job) => {
  const { natural, source, target } = job
  if (natural.width * natural.height > MAX_DECODED_PIXELS) {
    throw new Error('Bildet er for stort til å behandles på serveren.')
  }
  const sharp = await loadSharp()

  // Retningen fra filen brennes inn først, så `source` og `target` gjelder
  // bildet slik det vises. Fargeprofilen regnes om til sRGB.
  let image = sharp(job.bytes, { limitInputPixels: MAX_DECODED_PIXELS, failOn: 'error' }).autoOrient()
  if (source.width < natural.width || source.height < natural.height) {
    const left = Math.round(source.x)
    const top = Math.round(source.y)
    image = image.extract({
      left,
      top,
      width: Math.min(natural.width - left, Math.max(1, Math.round(source.width))),
      height: Math.min(natural.height - top, Math.max(1, Math.round(source.height))),
    })
  }
  let decoded: { data: Buffer; info: { width: number; height: number } }
  try {
    decoded = await image
      .resize(target.width, target.height, { fit: 'fill' })
      .toColourspace('srgb')
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
  } catch {
    throw new UnreadableImageError()
  }

  const { width, height } = decoded.info
  const pixels = { width, height, data: decoded.data }
  const traits = readTraits(pixels, job.lossySource)
  const drawn = (): Sharp => {
    const raw = sharp(decoded.data, { raw: { width, height, channels: 4 } })
    return traits.hasAlpha ? raw : raw.removeAlpha()
  }

  let best: { bytes: Uint8Array; mimeType: string } | null = null
  for (const choice of encodingChoices(traits, true)) {
    const bytes = new Uint8Array(await encode(drawn(), choice))
    // Et tapsfritt valg skal aldri ende som en tapsgivende fil.
    if (choice.quality === undefined && rasterFacts(bytes, choice.mimeType).lossy) continue
    if (!best || bytes.byteLength < best.bytes.byteLength) best = { bytes, mimeType: choice.mimeType }
  }
  if (!best) throw new Error('Bildet kunne ikke lagres i noe format Slaids bruker.')
  return { ...best, width, height, traits }
}

function encode(image: Sharp, { mimeType, quality }: EncodingChoice): Promise<Buffer> {
  const level = quality === undefined ? undefined : Math.round(quality * 100)
  switch (mimeType) {
    case 'image/webp':
      return level === undefined
        ? image.webp({ lossless: true }).toBuffer()
        : // Fargene langs skarpe kanter holdes skarpe, som i tekst inne i en illustrasjon.
          image.webp({ quality: level, smartSubsample: true }).toBuffer()
    case 'image/jpeg':
      return image.jpeg({ quality: level }).toBuffer()
    default:
      return image.png({ compressionLevel: 9 }).toBuffer()
  }
}
