/**
 * Inngangen `meshBrowser.test.ts` bygger og laster i en ekte Chromium: den
 * delte WebGL-tegneren, hurtiglageret for stillbildene og programvaretegneren,
 * slik appen bruker dem, og verktøyene testene måler dem med. Ikke en del av
 * appen.
 */

import { meshStillFrame, type MeshFill } from '../../domain/meshFill'
import type { MeshRasterBackend } from '../../domain/meshRaster'
import { renderSoftware } from '../../domain/mesh/software'

export {
  configureMeshRaster,
  meshImageUrl,
  meshRasterCacheStats,
  softwareRasterBackend,
  sweepMeshImages,
} from '../../domain/meshRaster'
export { shownInDocument, webglRasterBackend } from './rasterBackend'
export { toCanvas } from 'html-to-image'

/** En bakside som teller tegningene som lyktes og feilet, så en test vet hvem som laget pikslene. */
export function counted(backend: MeshRasterBackend): MeshRasterBackend & { rendered: number; failed: number } {
  const wrapped = {
    rendered: 0,
    failed: 0,
    get maxSide() {
      return backend.maxSide
    },
    render(...args: Parameters<MeshRasterBackend['render']>) {
      try {
        const pixels = backend.render(...args)
        wrapped.rendered++
        return pixels
      } catch (error) {
        wrapped.failed++
        throw error
      }
    },
  }
  return wrapped
}

/**
 * Bildet bak adressen mot programvaretegningen av det samme fyllet i samme
 * størrelse: største og gjennomsnittlige avvik per kanal, avviket mot den
 * speilvendte tegningen (som avslører en snudd lesing), og piksler med feil
 * dekkevne.
 */
export async function compareWithSoftware(url: string, fill: MeshFill, opacity = 1) {
  const bitmap = await createImageBitmap(await (await fetch(url)).blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  })
  const { width, height } = bitmap
  const context = new OffscreenCanvas(width, height).getContext('2d', { colorSpace: 'srgb' })!
  context.drawImage(bitmap, 0, 0)
  const actual = context.getImageData(0, 0, width, height).data
  const expected = renderSoftware(meshStillFrame(fill), width, height, { dither: true }).pixels
  const alpha = Math.round(opacity * 255)
  let max = 0
  let sum = 0
  let flipped = 0
  let alphaOff = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const mirror = ((height - 1 - y) * width + x) * 4
      for (let c = 0; c < 3; c++) {
        const difference = Math.abs(actual[i + c] - expected[i + c])
        max = Math.max(max, difference)
        sum += difference
        flipped += Math.abs(actual[i + c] - expected[mirror + c])
      }
      if (actual[i + 3] !== alpha) alphaOff++
    }
  }
  const channels = width * height * 3
  return { width, height, opacity, max, mean: sum / channels, flippedMean: flipped / channels, alphaOff }
}
