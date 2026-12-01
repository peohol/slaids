/**
 * The pictures on a page, fetched once and handed over as `data:` URLs.
 *
 * A headless render has no second chance. `renderToStaticMarkup` runs no
 * effects and never re-renders, so anything a component resolves
 * asynchronously is missing from the output — a slide with a figure would come
 * back with a placeholder where the picture should be. So the bytes are
 * collected *before* the markup is built, and the source handed to the
 * renderer answers synchronously.
 *
 * `data:` rather than a URL the browser fetches, for two reasons that are both
 * about the browser being somebody else's process: it has no session and no
 * token, so the authenticated path is closed to it; and a page that fetches
 * nothing cannot be made to fetch something by what is stored in a deck.
 *
 * Which ids a page uses is `deckAssetIds`, the same traversal the shared
 * snapshot narrows its file list with — not a second walk that could miss the
 * inline images inside a card's text.
 */

import { deckAssetIds } from '../domain/commands/assets'
import { pageSlide, type DeckPage } from '../domain/pages'
import { encodeBase64 } from '../agent/binary'
import type { PreviewAssetReader } from '../agent/preview'
import { blobToBytes } from '../persistence/blob'
import type { StoredAsset } from '../persistence/repository'
import type { AssetUrlSource } from '../state/assetSource'
import type { PresentationTheme } from '../domain/types'
import { declaredTextEncoding, probeImageFormat } from '../domain/imageBytes'
import { readRasterImage } from '../domain/imageFile'

export interface PreviewAssets {
  /** Mounted over the renderer, so a picture resolves on the first render. */
  source: AssetUrlSource
  /** A file the store no longer has. The picture shows the gap; this names it. */
  warnings: string[]
}

/**
 * Which files this page draws: what is on the slide, and the theme's logo. The
 * logo is fetched for every slide page, whether or not this one shows it – one
 * small file, and no second copy of the rule for where it stands.
 */
export function pageAssetIds(page: DeckPage, theme: PresentationTheme): string[] {
  const slide = pageSlide(page)
  return slide ? [...deckAssetIds({ theme, slides: [slide] })] : []
}

export async function loadPreviewAssets(
  page: DeckPage,
  theme: PresentationTheme,
  reader: PreviewAssetReader,
): Promise<PreviewAssets> {
  return loadAssets(pageAssetIds(page, theme), reader)
}

/** Filene på flere sider, hver én gang. */
export function deckAssetIdsFor(pages: readonly DeckPage[], theme: PresentationTheme): string[] {
  return [...new Set(pages.flatMap((page) => pageAssetIds(page, theme)))]
}

/** Filene er til sammen større enn kalleren tillot; se `loadDeckAssetFiles`. */
export class AssetBudgetExceededError extends Error {
  /** Det som gikk over, så langt lesingen kom. */
  readonly measure: { assetBytes?: number; imagePixels?: number }

  constructor(measure: AssetBudgetExceededError['measure']) {
    super('Filene i presentasjonen er større enn tillatt.')
    this.name = 'AssetBudgetExceededError'
    this.measure = measure
  }
}

/** Én fil slik den faktisk er, lest og kontrollert. */
export interface AssetFile {
  /** Formatet filens egne bytes har, ikke det oppføringen sier. */
  mimeType: string
  bytes: Uint8Array
  /** Dekodet bildeareal, lest fra filen selv. 0 for vektorbilder. */
  pixels: number
}

export interface AssetFileBudget {
  /** Filene til sammen, i bytes. */
  maxBytes?: number
  /**
   * Bildearealet til sammen. Når den er satt, leses størrelsen på hvert
   * rasterbilde fra filen selv før nettleseren får det, og en fil som ikke kan
   * leses som et bilde, regnes som manglende.
   */
  maxPixels?: number
  /** Stopper lesingen før neste fil hentes. */
  signal?: AbortSignal
}

export interface AssetFiles {
  files: Map<string, AssetFile>
  warnings: string[]
}

/**
 * Filene på flere sider, hver lest og kontrollert én gang. PDF-eksporten tegner
 * hele dekket i ett dokument, og et bilde som står på ti slides skal ikke leses
 * ti ganger.
 *
 * Budsjettet gjelder filene slik de faktisk er, ikke det dekkets oppføringer
 * sier: lesingen stopper før neste fil leses inn når bytene er brukt opp, og
 * før nettleseren får et bilde som er større enn bildearealet tillater.
 */
export function loadDeckAssetFiles(
  pages: readonly DeckPage[],
  theme: PresentationTheme,
  reader: PreviewAssetReader,
  budget: AssetFileBudget = {},
): Promise<AssetFiles> {
  return readAssetFiles(deckAssetIdsFor(pages, theme), reader, budget)
}

async function loadAssets(ids: Iterable<string>, reader: PreviewAssetReader): Promise<PreviewAssets> {
  const { files, warnings } = await readAssetFiles(ids, reader)
  const urls = new Map<string, string>()
  for (const [id, file] of files) urls.set(id, `data:${file.mimeType};base64,${encodeBase64(file.bytes)}`)
  return { source: dataUrlAssetSource(urls), warnings }
}

async function readAssetFiles(
  ids: Iterable<string>,
  reader: PreviewAssetReader,
  budget: AssetFileBudget = {},
): Promise<AssetFiles> {
  const maxBytes = budget.maxBytes ?? Number.POSITIVE_INFINITY
  const files = new Map<string, AssetFile>()
  const warnings: string[] = []
  let totalBytes = 0
  let totalPixels = 0

  for (const id of ids) {
    budget.signal?.throwIfAborted()
    let stored: StoredAsset | null
    try {
      stored = await reader.getAsset(id)
    } catch (error) {
      warnings.push(`Kunne ikke lese filen ${id}: ${messageOf(error)}`)
      continue
    }
    if (!stored) {
      // Exactly what `validate_slide` reports as `ASSET_NOT_FOUND`, said again
      // here because the picture is the thing being explained: a renderer that
      // silently drew a placeholder would look like a rendering bug.
      warnings.push(`Filen ${id} finnes ikke i lageret, så den vises ikke i previewet.`)
      continue
    }
    totalBytes += stored.blob.size
    if (totalBytes > maxBytes) throw new AssetBudgetExceededError({ assetBytes: totalBytes })
    const bytes = await blobToBytes(stored.blob)
    const format = probeImageFormat(bytes)
    let pixels = 0
    if (budget.maxPixels !== undefined) {
      const decoded = format ? decodedPixels(bytes, format.isVector) : null
      if (decoded === null) {
        warnings.push(`Filen ${id} kunne ikke kontrolleres som et bilde Slaids kan skrive ut.`)
        continue
      }
      pixels = decoded
      totalPixels += pixels
      if (totalPixels > budget.maxPixels) throw new AssetBudgetExceededError({ imagePixels: totalPixels })
    }
    files.set(id, { mimeType: format?.mimeType ?? stored.ref.mimeType, bytes, pixels })
  }

  return { files, warnings }
}

/**
 * Hvor mange bildepunkter nettleseren dekoder for filen, lest fra filen selv,
 * eller `null` når det ikke kan avgjøres.
 *
 * Et rasterbilde er bredde × høyde (`readRasterImage`, som går gjennom hele
 * filen). En SVG er vektorer, men kan ha rasterbilder innebygd som
 * `data:image/…;base64` (`svg.ts` tillater det i `image` og `feImage`), og de
 * dekodes i full størrelse uansett hvor lite SVG-en vises. De telles derfor
 * med. En `data:`-adresse som ikke er et slikt bilde, eller et innebygd bilde
 * som ikke kan leses (også AVIF, som ikke kan måles ennå), gir `null`.
 */
function decodedPixels(bytes: Uint8Array, isVector: boolean): number | null {
  const rasterPixels = (raster: Uint8Array) => {
    const size = readRasterImage(raster)
    return size.ok ? size.value.width * size.value.height : null
  }
  if (!isVector) return rasterPixels(bytes)

  let text: string
  try {
    text = new TextDecoder(declaredTextEncoding(bytes)).decode(bytes)
  } catch {
    return null
  }
  // Tegnreferanser (`&#100;ata:`) er det samme for nettleseren.
  text = text.replace(/&#(x[0-9a-f]+|\d+);/gi, (reference, code: string) => {
    const point = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code)
    return point <= 0x10ffff ? String.fromCodePoint(point) : reference
  })
  const all = text.match(/data:/gi)?.length ?? 0
  const embedded = [...text.matchAll(/data:image\/(?:png|jpeg|gif|webp|avif);base64,([a-z0-9+/=\s]*)/gi)]
  if (embedded.length !== all) return null
  let pixels = 0
  for (const payload of new Set(embedded.map((match) => match[1].replace(/\s+/g, '')))) {
    let raster: Uint8Array
    try {
      raster = decodeBase64(payload)
    } catch {
      return null
    }
    const counted = rasterPixels(raster)
    if (counted === null) return null
    pixels += counted
  }
  return pixels
}

function decodeBase64(text: string): Uint8Array {
  const binary = atob(text)
  const out = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index)
  return out
}

/**
 * Filene som egne adresser i dokumentet, i stedet for innbakt i det.
 *
 * Et bilde som står på førti slides, ville ellers stått førti ganger i
 * dokumentet som en `data:`-adresse. Her får hver fil én kort adresse
 * (`/files/<id>`), og nettleseren henter den én gang fra kartet som følger med
 * dokumentet (`DocumentFile` i `rasterize.ts`). Dokumentet er da bare markup,
 * og filene er regnet med før de ble lest.
 */
export function servedAssets(files: ReadonlyMap<string, AssetFile>): {
  source: AssetUrlSource
  served: Map<string, AssetFile>
} {
  const urls = new Map<string, string>()
  const served = new Map<string, AssetFile>()
  for (const [id, file] of files) {
    const path = `/files/${encodeURIComponent(id)}`
    urls.set(id, path)
    served.set(path, file)
  }
  return { source: dataUrlAssetSource(urls), served }
}

/**
 * The third asset source (see `state/assetSource.tsx`): one that already holds
 * every URL it will ever be asked for.
 */
export function dataUrlAssetSource(urls: ReadonlyMap<string, string>): AssetUrlSource {
  return {
    id: 'preview',
    resolveSync: (assetId) => urls.get(assetId) ?? null,
    resolve: (assetId) => {
      const url = urls.get(assetId)
      return Promise.resolve(url ? { url } : null)
    },
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'ukjent feil'
}
