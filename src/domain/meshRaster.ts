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
 *   bildet ligger i minnet) og en `data:`-adresse ellers (statisk HTML). Et
 *   dokument som leveres med egne filer (PDF-eksporten), får i stedet én
 *   kort adresse per bilde og bildet som egen fil (`tallyMeshImages` med
 *   `serve`), så et arvet fyll ikke skrives inn på nytt på hver side.
 * - **Animerte gradienter** (etappe 3) får det samme stillbildet, bildet i
 *   t = 0. Der de spilles av, legger animatoren (`src/ui/mesh/meshAnimator.ts`)
 *   et lerret oppå stillbildet; den finner fyllet bak en `blob:`-adresse med
 *   `animatedMeshStill`.
 * - **En utlevert adresse slutter aldri å virke mens den brukes.** Et bilde som
 *   faller ut av hurtiglageret, legges til side i stedet for å frigis. Litt
 *   senere – etter at siden er tegnet – frigis bare de adressene ingen flate
 *   lenger viser (`retain`, i nettleseren et søk i dokumentet). Ber noen om
 *   et bilde som er lagt til side, får de den samme adressen igjen. Minnet
 *   holdes dermed til hurtiglagerets grenser pluss bildene som faktisk vises.
 */

import { meshStillFrame, stableJson, BoundedCache, type MeshFill } from './meshFill'
import type { MeshFrame } from './mesh/animation'
import type { AnimationSettings, MeshGradient } from './mesh/model'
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
  /** Størrelsen til PNG-filen. */
  bytes: number
  /** `blob:`-adressen, eller `data:`-adressen når noen har bedt om den. */
  url?: string
  /** Selve filen, der adressen er en `data:`-adresse: den lages først når den trengs. */
  png?: Uint8Array
}

/** Et stillbilde som egen fil i et dokument (`tallyMeshImages` med `serve`). */
export interface ServedMeshImage {
  mimeType: 'image/png'
  bytes: Uint8Array
  /** Bildepunktene nettleseren dekoder. */
  pixels: number
}

/** Adressene de egne filene får i dokumentet. */
const SERVED_PREFIX = '/mesh/'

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
    if (!entry.url?.startsWith('blob:')) return
    retired.set(entry.key, entry)
    scheduleSweep()
  },
})

function scheduleSweep(): void {
  if (sweepPending) return
  sweepPending = true
  config.schedule(sweepMeshImages)
}

/**
 * Frigi adressene som er lagt til side og ikke lenger vises. Kjøres av seg
 * selv litt etter at noe har falt ut av hurtiglageret, og igjen så lenge noe
 * av det som er lagt til side, fortsatt vises – så det frigis også når flaten
 * som viste det, lukkes senere.
 */
export function sweepMeshImages(): void {
  sweepPending = false
  for (const [key, entry] of retired) {
    if (entry.url && config.retain(entry.url)) continue
    retired.delete(key)
    revoke(entry)
  }
  if (retired.size > 0) scheduleSweep()
}

/**
 * Velg bakside og adresseform (nettleseren, ved oppstart). Tømmer hurtiglageret
 * og frigir alle adresser: kalles før noe er tegnet (og mellom tester).
 */
export function configureMeshRaster(next: Partial<RasterConfig>): void {
  images.clear()
  animatedStills.clear()
  config = { ...DEFAULT_CONFIG, ...config, ...next }
  for (const entry of retired.values()) revoke(entry)
  retired.clear()
  sweepPending = false
}

function revoke(entry: Entry): void {
  if (!entry.url) return
  animatedStills.delete(entry.url)
  URL.revokeObjectURL(entry.url)
}

/**
 * Et animert fyll bak et stillbilde: det adressen alene avgjør – definisjonen
 * av bevegelsen, dekkevnen som er bakt inn, og bildets pikselstørrelse.
 * Proporsjonene i fyllet står ikke her: like definisjoner med ulike
 * proporsjoner kan dele bildet (`null` og 1 gir det samme kvadratet), så
 * hvordan bildet legges på en flate, leses fra flatens egen bakgrunn.
 */
export interface AnimatedMeshStill {
  mesh: MeshGradient
  animation: AnimationSettings
  opacity: number
  width: number
  height: number
}

/** De animerte fyllene bak `blob:`-adressene som er delt ut, så lenge adressen virker. */
const animatedStills = new Map<string, AnimatedMeshStill>()

/** Det animerte fyllet bak en `blob:`-adresse fra `meshImageUrl`, eller `null`. */
export function animatedMeshStill(url: string): AnimatedMeshStill | null {
  return animatedStills.get(url) ?? null
}

/** Om noe animert fyll har et stillbilde nå. Uten det har en side ingenting å animere. */
export function hasAnimatedMeshStills(): boolean {
  return animatedStills.size > 0
}

interface Tally {
  /** Bildepunktene i hver variant dokumentet bruker selv, etter nøkkel. */
  counted: Map<string, number>
  draw: boolean
  /** Bildene som egne filer, etter nøkkel, eller `null` når adressene skrives inn. */
  served: Map<string, { path: string; file: ServedMeshImage }> | null
}

/** Opptellingen som pågår (`tallyMeshImages`). */
let tally: Tally | null = null

export interface MeshTallyOptions {
  /**
   * `false`: tegn ingenting. `meshImageUrl` gir `null` (fyllets representative
   * farge), så en hel prøvegjennomgang av et dokument bare teller. Det er
   * PDF-eksportens tidlige kontroll, før noe tungt gjøres.
   */
  draw?: boolean
  /**
   * Gi hvert bilde en kort adresse (`/mesh/1.png`) og bildet som egen fil i
   * `files`, i stedet for å skrive det inn der det brukes. Samme bilde får
   * samme adresse, så det sendes nettleseren én gang uansett hvor mange sider
   * og variabler som viser det.
   */
  serve?: boolean
}

/**
 * Kjør `render` og tell bildepunktene i de ulike stillbildene den bruker –
 * hver variant (størrelse og dekkevne) for seg, slik nettleseren må dekode dem.
 *
 * Et bilde som bare settes i en CSS-variabel (`meshImageUrl` med `variable`),
 * telles ikke: om noe faktisk viser det, avgjør stilarket, og det vet først
 * nettleseren (`requireImages` teller bakgrunnene den dekoder). Tallet er
 * dermed en nedre grense for det nettleseren må dekode.
 */
export function tallyMeshImages<T>(
  render: () => T,
  options: MeshTallyOptions = {},
): { value: T; pixels: number; files: Map<string, ServedMeshImage> } {
  const outer = tally
  const counted = new Map<string, number>()
  const served = options.serve ? (outer?.served ?? new Map()) : (outer?.served ?? null)
  tally = { counted, draw: (options.draw ?? true) && (outer?.draw ?? true), served }
  try {
    const value = render()
    let pixels = 0
    for (const size of counted.values()) pixels += size
    const files = new Map([...(served?.values() ?? [])].map(({ path, file }) => [path, file]))
    return { value, pixels, files }
  } finally {
    tally = outer
    if (outer) for (const [key, value] of counted) outer.counted.set(key, value)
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

export interface MeshImageOptions {
  /** Dekkevnen 0–1 som bakes inn i bildet. */
  opacity?: number
  /**
   * Adressen settes i en CSS-variabel som kanskje ingen leser. Bildet lages
   * som vanlig, men telles ikke av `tallyMeshImages` (se der).
   */
  variable?: boolean
}

/**
 * Adressen til stillbildet av fyllet, eller `null` når det ikke lot seg tegne
 * – da tegner `fillCss` fyllets representative farge, så resten av sliden
 * aldri forsvinner.
 */
export function meshImageUrl(fill: MeshFill, options: MeshImageOptions = {}): string | null {
  const { width, height } = meshRasterSize(fill.aspectRatio, config.backend.maxSide)
  const alpha = Math.round(Math.max(0, Math.min(1, options.opacity ?? 1)) * 255)
  const key = `${stableJson([fill.mesh, fill.animation])}|${width}x${height}|${alpha}`
  if (!options.variable) tally?.counted.set(key, width * height)
  if (tally?.draw === false) return null
  const entry = images.get(key) ?? revive(key) ?? draw(key, fill, width, height, alpha)
  if (!entry) return null
  if (tally?.served && entry.png) return servedPath(tally.served, key, entry.png, width * height)
  // Et `data:`-bilde får adressen sin første gang noen ber om den.
  entry.url ??= `data:image/png;base64,${toBase64(entry.png!)}`
  return entry.url
}

function draw(key: string, fill: MeshFill, width: number, height: number, alpha: number): Entry | undefined {
  try {
    const png = encodePng(pixelsFor(meshStillFrame(fill), width, height), width, height, {
      alpha,
      level: config.level,
    })
    const entry: Entry =
      config.url === 'blob'
        ? { key, bytes: png.length, url: URL.createObjectURL(new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' })) }
        : { key, bytes: png.length, png }
    if (entry.url && fill.animation) animatedStills.set(entry.url, { mesh: fill.mesh, animation: fill.animation, opacity: alpha / 255, width, height })
    images.set(key, entry)
    return entry
  } catch (error) {
    console.error('Mesh-gradienten kunne ikke tegnes:', error)
    return undefined
  }
}

/** Adressen bildet har som egen fil i dokumentet: samme bilde, samme adresse. */
function servedPath(served: NonNullable<Tally['served']>, key: string, bytes: Uint8Array, pixels: number): string {
  const known = served.get(key)
  if (known) return known.path
  const path = `${SERVED_PREFIX}${served.size + 1}.png`
  served.set(key, { path, file: { mimeType: 'image/png', bytes, pixels } })
  return path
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
