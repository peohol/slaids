/* Filer ut av nettleseren: SVG, PNG og JSON. */
import { file } from '../render.mjs'
import { toast } from './dom.mjs'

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
 * Laster ned en tegning, og sier fra hvis nettleseren ikke klarer det.
 *
 * @param {import('../render.mjs').Artwork} artwork
 * @param {{ name: string, title: string, format: 'svg' | 'png', color?: string, background: string | null, size: number }} options
 */
export async function downloadArtwork(artwork, { name, title, format, color, background, size }) {
  const svg = file(artwork, { title, color, background })
  const stem = `${name}${background ? '-med-bakgrunn' : ''}`
  try {
    if (format === 'svg') saveFile(new Blob([svg], { type: 'image/svg+xml' }), `${stem}.svg`)
    else saveFile(await toPng(svg, artwork, size), `${stem}-${size}.png`)
  } catch ({ message }) {
    toast(message)
  }
}
