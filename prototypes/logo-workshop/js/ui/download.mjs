/* Filer ut av nettleseren: SVG, PNG og JSON. */
import { file } from '../render.mjs'

export function saveFile(blob, name) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Tegner en SVG-tekst til PNG med gitt lengste side. */
export async function toPng(svg, { width, height }, longest) {
  const scale = longest / Math.max(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const image = new Image(canvas.width, canvas.height)
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await image.decode()
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Nettleseren kunne ikke lage PNG-filen.'))), 'image/png'))
}

/**
 * Laster ned en tegning.
 *
 * @param {import('../render.mjs').Artwork} artwork
 * @param {{ name: string, title: string, format: 'svg' | 'png', white: boolean, filled: boolean, size: number }} options
 */
export async function downloadArtwork(artwork, { name, title, format, white, filled, size }) {
  const background = filled ? (white ? '#000000' : '#ffffff') : null
  const svg = file(artwork, { title, color: white ? '#ffffff' : '#000000', background })
  const suffix = `${white ? 'hvit' : 'svart'}${filled ? '-med-bakgrunn' : ''}`
  if (format === 'svg') saveFile(new Blob([svg], { type: 'image/svg+xml' }), `${name}-${suffix}.svg`)
  else saveFile(await toPng(svg, artwork, size), `${name}-${suffix}-${size}.png`)
}
