/**
 * Stillbildet av en mesh-gradient som bilde, til `fillCss` (§ 14.2).
 *
 * Alle flater i Slaids tegner fyll som CSS-bakgrunner – også statisk HTML på
 * serveren (PDF, agentenes forhåndsvisninger) uten skript. En mesh-gradient
 * kan ikke skrives som CSS eller SVG, så stillbildet tegnes én gang per
 * definisjon til et PNG-bilde og gis videre som en adresse.
 *
 * - **Tegningen** gjøres av en utskiftbar «bakside»: i nettleseren én delt
 *   WebGL 2-kontekst for hele appen (`src/ui/mesh/rasterBackend.ts`), ellers
 *   motorens programvaretegner. Begge tegner det samme trekantnettet med den
 *   samme fargeformelen og dithering, i sRGB.
 * - **Én gang per definisjon**: hurtiglageret har definisjonen (ikke objektet)
 *   som nøkkel, så alle like fyll – den arvede bakgrunnen på hver side i en
 *   inndeling, alle miniatyrene – deler ett bilde. Det er begrenset i antall
 *   og byte.
 * - **Adressen** er en `blob:`-adresse i nettleseren (kort tekst i stilen,
 *   bildet ligger i minnet) og en `data:`-adresse ellers (statisk HTML).
 * - **En utlevert adresse slutter aldri å virke mens den brukes.** Et bilde som
 *   faller ut av hurtiglageret, legges til side i stedet for å frigis. Litt
 *   senere – etter at siden er tegnet – frigis bare de adressene ingen flate
 *   lenger viser (`retain`, i nettleseren et søk i dokumentet). Ber noen om
 *   et bilde som er lagt til side, får de den samme adressen igjen. Minnet
 *   holdes dermed til hurtiglagerets grenser pluss bildene som faktisk vises.
 */

import { meshStillFrame, stableJson, BoundedCache, type MeshFill } from './meshFill'
import type { MeshFrame } from './mesh/animation'
import { encodePng, toBase64 } from './mesh/png'
import { renderSoftware } from './mesh/software'

/** Det som tegner et stillbilde til piksler. */
export interface MeshRasterBackend {
  /** Lengste side bildet tegnes med. Bestemmer oppløsningen, ikke hvor stort det vises. */
  readonly maxSide: number
  /** `width × height` RGBA-piksler, radvis ovenfra. Kan kaste; da brukes programvaretegneren. */
  render(frame: MeshFrame, width: number, height: number): Uint8Array | Uint8ClampedArray
}

/** Motorens programvaretegner, med dithering mot trappetrinn i 8 bit. */
export function softwareRasterBackend(maxSide: number): MeshRasterBackend {
  return { maxSide, render: (frame, width, height) => renderSoftware(frame, width, height, { dither: true }).pixels }
}

/**
 * Lengste side på serveren og med WebGL. En mesh-gradient er glatt; skalert
 * opp til en full skjerm er avviket fra en tegning i full oppløsning i snitt
 * under 0,2 av 255 nivåer (se § 14.2).
 */
export const MESH_RASTER_SIDE = 1024
/** Lengste side med programvaretegneren i nettleseren, der tegningen tar tid på hovedtråden. */
export const MESH_SOFTWARE_SIDE = 512

interface RasterConfig {
  backend: MeshRasterBackend
  /** `blob` i nettleseren, `data` der bildet må stå i selve teksten (statisk HTML). */
  url: 'data' | 'blob'
  /**
   * PNG-komprimering, 0–9. I nettleseren 0 (raskest; et `blob:`-bilde ligger i
   * minnet uansett), ellers 1: en tredjedel av størrelsen på en brøkdel av
   * tiden nivå 6 tar, og nesten like lite.
   */
  level: number
  /**
   * Om en `blob:`-adresse som er lagt til side, fortsatt vises et sted. Uten
   * den (Node, tester) frigis den ved neste opprydding.
   */
  retain: (url: string) => boolean
  /** Kjører oppryddingen litt senere, etter at det som ble tegnet, er på plass. */
  schedule: (task: () => void) => void
}

interface Entry {
  key: string
  url: string
  bytes: number
}

/** Grensene for hurtiglageret: nok til en stor presentasjon, men aldri ubegrenset minne. */
const MAX_ENTRIES = 48
const MAX_BYTES = 96 * 1024 * 1024

/** Hvor lenge oppryddingen venter, så det som nettopp ble tegnet, rekker å komme på plass. */
const SWEEP_DELAY_MS = 2000

const DEFAULT_CONFIG: RasterConfig = {
  backend: softwareRasterBackend(MESH_RASTER_SIDE),
  url: 'data',
  level: 1,
  retain: () => false,
  schedule: (task) => void setTimeout(task, SWEEP_DELAY_MS),
}

let config: RasterConfig = DEFAULT_CONFIG

/** Bilder som har falt ut av hurtiglageret, men kanskje fortsatt vises. */
const retired = new Map<string, Entry>()
let sweepPending = false

const images = new BoundedCache<Entry>({
  maxEntries: MAX_ENTRIES,
  maxWeight: MAX_BYTES,
  weight: (entry) => entry.bytes,
  onEvict: (entry) => {
    if (!entry.url.startsWith('blob:')) return
    retired.set(entry.key, entry)
    if (sweepPending) return
    sweepPending = true
    config.schedule(sweepMeshImages)
  },
})

/**
 * Frigi adressene som er lagt til side og ikke lenger vises. Kjøres av seg
 * selv litt etter at noe har falt ut av hurtiglageret.
 */
export function sweepMeshImages(): void {
  sweepPending = false
  for (const [key, entry] of retired) {
    if (config.retain(entry.url)) continue
    retired.delete(key)
    URL.revokeObjectURL(entry.url)
  }
}

/**
 * Velg bakside og adresseform (nettleseren, ved oppstart). Tømmer hurtiglageret
 * og frigir alle adresser: kalles før noe er tegnet (og mellom tester).
 */
export function configureMeshRaster(next: Partial<RasterConfig>): void {
  images.clear()
  config = { ...DEFAULT_CONFIG, ...config, ...next }
  for (const entry of retired.values()) URL.revokeObjectURL(entry.url)
  retired.clear()
  sweepPending = false
}

/** Nøklene som er bedt om mens en opptelling pågår (`tallyMeshImages`). */
let tally: Map<string, number> | null = null

/**
 * Kjør `render` og tell bildepunktene i de ulike stillbildene den ba om – hver
 * variant (størrelse og dekkevne) for seg, slik nettleseren må dekode dem.
 */
export function tallyMeshImages<T>(render: () => T): { value: T; pixels: number } {
  const outer = tally
  const counted = new Map<string, number>()
  tally = counted
  try {
    const value = render()
    let pixels = 0
    for (const size of counted.values()) pixels += size
    return { value, pixels }
  } finally {
    tally = outer
    if (outer) for (const [key, value] of counted) outer.set(key, value)
  }
}

/** Bildets størrelse i piksler for gradientflatens proporsjoner. Objektets egne (`null`) tegnes kvadratisk og strekkes. */
export function meshRasterSize(aspectRatio: number | null, maxSide: number): { width: number; height: number } {
  if (aspectRatio === null || aspectRatio === 1) return { width: maxSide, height: maxSide }
  return aspectRatio > 1
    ? { width: maxSide, height: Math.max(1, Math.round(maxSide / aspectRatio)) }
    : { width: Math.max(1, Math.round(maxSide * aspectRatio)), height: maxSide }
}

function pixelsFor(frame: MeshFrame, width: number, height: number): Uint8Array | Uint8ClampedArray {
  try {
    return config.backend.render(frame, width, height)
  } catch (error) {
    console.warn('Mesh-gradienten tegnes med programvaretegneren:', error)
    return softwareRasterBackend(config.backend.maxSide).render(frame, width, height)
  }
}

/**
 * Adressen til stillbildet av fyllet, med dekkevnen `opacity` (0–1) bakt inn,
 * eller `null` når det ikke lot seg tegne – da tegner `fillCss` fyllets
 * representative farge, så resten av sliden aldri forsvinner.
 */
export function meshImageUrl(fill: MeshFill, opacity = 1): string | null {
  const { width, height } = meshRasterSize(fill.aspectRatio, config.backend.maxSide)
  const alpha = Math.round(Math.max(0, Math.min(1, opacity)) * 255)
  const key = `${stableJson([fill.mesh, fill.animation])}|${width}x${height}|${alpha}`
  tally?.set(key, width * height)
  const cached = images.get(key) ?? revive(key)
  if (cached) return cached.url
  try {
    const png = encodePng(pixelsFor(meshStillFrame(fill), width, height), width, height, {
      alpha,
      level: config.level,
    })
    const url =
      config.url === 'blob'
        ? URL.createObjectURL(new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }))
        : `data:image/png;base64,${toBase64(png)}`
    images.set(key, { key, url, bytes: png.length })
    return url
  } catch (error) {
    console.error('Mesh-gradienten kunne ikke tegnes:', error)
    return null
  }
}

/** Et bilde som er lagt til side, tilbake i hurtiglageret med samme adresse. */
function revive(key: string): Entry | undefined {
  const entry = retired.get(key)
  if (!entry) return undefined
  retired.delete(key)
  images.set(key, entry)
  return entry
}

/** Hurtiglagerets omfang og bildene som er lagt til side, for testene. */
export function meshRasterCacheStats(): { entries: number; bytes: number; retired: number } {
  return { entries: images.size, bytes: images.weight, retired: retired.size }
}

/**
 * Bildepunktene stillbildene av mesh-gradientene i et dokument minst bruker på
 * serveren: hver ulik definisjon ett bilde med serverens oppløsning. Det er en
 * nedre grense, til PDF-eksportens tidlige kontroll (§ 33.2) før noe tungt
 * gjøres: det samme fyllet med gjennomsiktighet (en bildetekst) er et eget
 * bilde. Det nøyaktige tallet telles når dokumentet bygges (`tallyMeshImages`),
 * og nettleseren teller bakgrunnsbildene igjen før utskrift.
 */
export function meshFillPixels(document: unknown, maxSide = MESH_RASTER_SIDE): number {
  const seen = new Set<string>()
  let pixels = 0
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry)
      return
    }
    if (typeof value !== 'object' || value === null) return
    const record = value as Record<string, unknown>
    if (record.type === 'mesh' && typeof record.mesh === 'object' && record.mesh !== null) {
      const key = stableJson(record)
      if (!seen.has(key)) {
        seen.add(key)
        const aspect = typeof record.aspectRatio === 'number' ? record.aspectRatio : null
        const { width, height } = meshRasterSize(aspect, maxSide)
        pixels += width * height
      }
      return
    }
    for (const entry of Object.values(record)) walk(entry)
  }
  walk(document)
  return pixels
}
