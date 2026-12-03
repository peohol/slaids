/**
 * Animatoren for mesh-gradientene (IMPLEMENTATION_PLAN.md § 14.2, etappe 3).
 *
 * Alle flater tegner et fyll som en CSS-bakgrunn, og en animert gradient har
 * det samme stillbildet som alle andre (bildet i t = 0, `fillCss`). Der den
 * faktisk spilles – den aktive sliden i presentasjonsmodus og scenen i
 * editoren, som melder seg med `watchMeshAnimation` – legger animatoren et
 * lerret oppå stillbildet, bak innholdet i det samme objektet. Slik får alle
 * flater som har et fyll, animasjonen uten å vite om den, og alt annet
 * (miniatyrer, biblioteket, eksportene) viser stillbildet.
 *
 * - **Én animator**: én WebGL-kontekst (den delte, `appMeshGpu`) og én
 *   `requestAnimationFrame`-løkke for hele appen. Hver ulik definisjon tegnes
 *   én gang per bilde og kopieres til lagene som viser den. Ingen React-
 *   eller dokumenttilstand endres per bilde.
 * - **Felles tidsbase** (`animationTime`): like definisjoner er i fase, og en
 *   side som arver den samme animerte bakgrunnen, fortsetter der forrige
 *   slapp. Et nytt lag tegnes før nettleseren viser det, så stillbildet aldri
 *   blinker fram. Tiden er flyktig og lagres aldri.
 * - **Bare det som vises**: lag utenfor skjermen tegnes ikke, og en skjult fane
 *   stopper løkken. Med «redusert bevegelse» i systemet, eller uten WebGL 2,
 *   lages ingen lag, og stillbildet står.
 * - **Tilpasset kvalitet**: lagene tegnes i skjermens størrelse, men aldri over
 *   en øvre grense per side og et samlet pikselbudsjett per bilde, og
 *   bildefrekvensen senkes når tegningen tar for lang tid.
 *
 * Fyllet finnes bak stillbildets `blob:`-adresse (`animatedMeshStill`), i
 * elementets egen stil eller i en CSS-variabel over det (`animatedHosts`).
 * Et fyll i en tekstlinje, eller i tekst som redigeres, viser stillbildet.
 */

import { clockAt, animatedFrame } from '../../domain/mesh/animation'
import { animatedMeshStill, meshRasterSize, type AnimatedMeshStill } from '../../domain/meshRaster'
import { appMeshGpu, paintMeshFrameOnGpu, type MeshGpu } from './rasterBackend'

/** Lengste side et lag tegnes i. Gradientene er glatte; mer gir ingen synlig forskjell. */
export const ANIMATION_MAX_SIDE = 1024
/** Samlet antall piksler som tegnes per bilde; flere og større fyll deler dem. */
export const ANIMATION_PIXEL_BUDGET = 2_400_000
/** Tegnetid (ms, glidende snitt) over denne halverer bildefrekvensen, over det dobbelte tredeles den. */
const SLOW_FRAME_MS = 12

/** Klassen og attributtene animatoren setter. */
export const LAYER_CLASS = 'mesh-animation-layer'
export const HOST_ATTRIBUTE = 'data-mesh-animated'

const epoch = typeof performance !== 'undefined' ? performance.now() : 0

/** Den felles tidsbasen, i sekunder. */
export function animationTime(now: number = performance.now()): number {
  return (now - epoch) / 1000
}

interface Layer {
  host: HTMLElement
  canvas: HTMLCanvasElement
  url: string
  still: AnimatedMeshStill
  scope: HTMLElement
  visible: boolean
}

/** `url("blob:…")` i en bakgrunn, eller `null`. */
export function blobUrlIn(background: string): string | null {
  const match = /url\(\s*["']?(blob:[^"')\s]+)["']?\s*\)/.exec(background)
  return match ? match[1] : null
}

/** Pikselstørrelsen per definisjon i ett bilde: skjermens størrelse, innenfor grensene og budsjettet. */
export function layerSizes(
  groups: readonly { aspectRatio: number | null; longestCssSide: number }[],
  density: number,
): { width: number; height: number }[] {
  const sides = groups.map((group) => Math.max(1, Math.min(ANIMATION_MAX_SIDE, Math.ceil(group.longestCssSide * density))))
  const sizes = sides.map((side, i) => meshRasterSize(groups[i].aspectRatio, side))
  const area = (list: { width: number; height: number }[]) => list.reduce((sum, size) => sum + size.width * size.height, 0)
  let scaled = sizes
  // Avrundingen av den korte siden kan gi litt mer enn budsjettet; da krympes det litt til.
  for (let scale = Math.sqrt(ANIMATION_PIXEL_BUDGET / area(sizes)); area(scaled) > ANIMATION_PIXEL_BUDGET && scale > 0; scale *= 0.98) {
    scaled = sides.map((side, i) => meshRasterSize(groups[i].aspectRatio, Math.max(1, Math.floor(side * Math.min(1, scale)))))
  }
  return scaled
}

/** Hvor mange skjermbilder som går mellom hver tegning, etter tegnetiden. */
export function frameInterval(averageMs: number): number {
  if (averageMs > 2 * SLOW_FRAME_MS) return 3
  if (averageMs > SLOW_FRAME_MS) return 2
  return 1
}

export class MeshAnimator {
  private readonly scopes = new Map<HTMLElement, MutationObserver>()
  private readonly layers = new Map<HTMLElement, Layer>()
  private readonly visibility: IntersectionObserver | null
  private readonly motion: MediaQueryList | null
  private handle = 0
  private skipped = 0
  private averageMs = 0
  private failed = false

  constructor(
    private readonly gpu: MeshGpu = appMeshGpu,
    private readonly win: Window = window,
  ) {
    this.visibility =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            for (const entry of entries) {
              const layer = this.layers.get(entry.target as HTMLElement)
              if (layer) layer.visible = entry.isIntersecting
            }
            this.update()
          })
    this.motion = typeof win.matchMedia === 'function' ? win.matchMedia('(prefers-reduced-motion: reduce)') : null
    this.motion?.addEventListener('change', () => this.refreshAll())
    win.document.addEventListener('visibilitychange', () => this.update())
  }

  /** Om noe kan animeres nå: ikke «redusert bevegelse», og GPU-en har ikke sviktet. */
  get enabled(): boolean {
    return !this.failed && !this.motion?.matches
  }

  /** Animer fyllene i `scope` så lenge den vises. Gir tilbake funksjonen som stopper det. */
  watch(scope: HTMLElement): () => void {
    if (!this.scopes.has(scope)) {
      const observer = new MutationObserver((records) => {
        // Animatorens egne endringer (lagene) utløser ingen ny gjennomgang.
        if (records.every((record) => isOwnMutation(record))) return
        this.refresh(scope)
      })
      observer.observe(scope, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] })
      this.scopes.set(scope, observer)
    }
    this.refresh(scope)
    return () => this.unwatch(scope)
  }

  private unwatch(scope: HTMLElement): void {
    this.scopes.get(scope)?.disconnect()
    this.scopes.delete(scope)
    for (const layer of [...this.layers.values()]) if (layer.scope === scope) this.removeLayer(layer)
    this.update()
  }

  private refreshAll(): void {
    for (const scope of this.scopes.keys()) this.refresh(scope)
  }

  /** Finn fyllene i `scope` på nytt: nye lag tegnes med en gang, lag som ikke trengs lenger, fjernes. */
  refresh(scope: HTMLElement): void {
    const found = new Set<HTMLElement>()
    if (this.enabled) {
      for (const [host, url] of animatedHosts(scope, this.win)) {
        const still = animatedMeshStill(url)
        if (!still || !canHost(host, this.win)) continue
        found.add(host)
        const existing = this.layers.get(host)
        if (existing && existing.url === url && existing.canvas.parentElement === host) continue
        if (existing) this.removeLayer(existing)
        this.addLayer(host, url, still, scope)
      }
    }
    const fresh: Layer[] = []
    for (const layer of [...this.layers.values()]) {
      if (layer.scope !== scope) continue
      if (!found.has(layer.host)) this.removeLayer(layer)
      else if (!layer.canvas.width) fresh.push(layer)
    }
    // Nye lag får bildet for nå med en gang, før nettleseren viser dem.
    if (fresh.length > 0) this.draw(fresh)
    this.update()
  }

  private addLayer(host: HTMLElement, url: string, still: AnimatedMeshStill, scope: HTMLElement): void {
    const canvas = this.win.document.createElement('canvas')
    canvas.className = LAYER_CLASS
    canvas.setAttribute('aria-hidden', 'true')
    canvas.width = 0
    canvas.height = 0
    canvas.style.objectFit = still.fill.aspectRatio === null ? 'fill' : 'cover'
    if (still.opacity < 1) canvas.style.opacity = String(still.opacity)
    host.setAttribute(HOST_ATTRIBUTE, this.win.getComputedStyle(host).position === 'static' ? 'static' : '')
    host.prepend(canvas)
    // Synlig til observatøren sier noe annet; det første bildet tegnes med en gang.
    const layer: Layer = { host, canvas, url, still, scope, visible: true }
    this.layers.set(host, layer)
    this.visibility?.observe(host)
  }

  private removeLayer(layer: Layer): void {
    this.visibility?.unobserve(layer.host)
    layer.canvas.remove()
    layer.host.removeAttribute(HOST_ATTRIBUTE)
    this.layers.delete(layer.host)
  }

  /** Start eller stopp løkken etter om noe skal tegnes. */
  private update(): void {
    const running = this.enabled && this.win.document.visibilityState !== 'hidden' && [...this.layers.values()].some((layer) => layer.visible)
    if (running && !this.handle) this.handle = this.win.requestAnimationFrame(this.tick)
    if (!running && this.handle) {
      this.win.cancelAnimationFrame(this.handle)
      this.handle = 0
    }
  }

  private readonly tick = (now: number) => {
    this.handle = 0
    const interval = frameInterval(this.averageMs)
    if (++this.skipped >= interval) {
      this.skipped = 0
      const started = performance.now()
      this.draw([...this.layers.values()].filter((layer) => layer.visible && layer.host.isConnected), now)
      this.averageMs = this.averageMs * 0.9 + (performance.now() - started) * 0.1
    }
    this.update()
  }

  /** Tegn bildet for tidspunktet `now` på lagene: hver ulik definisjon én gang. */
  private draw(layers: readonly Layer[], now: number = performance.now()): void {
    if (layers.length === 0) return
    const groups = new Map<string, Layer[]>()
    for (const layer of layers) groups.set(layer.url, [...(groups.get(layer.url) ?? []), layer])
    const entries = [...groups.values()]
    const sizes = layerSizes(
      entries.map((group) => {
        const rects = group.map((layer) => layer.host.getBoundingClientRect())
        return {
          // Uten egne proporsjoner strekkes fyllet over flaten; da tegnes det i flatens proporsjoner.
          aspectRatio: group[0].still.fill.aspectRatio ?? aspectOf(rects[0]),
          longestCssSide: Math.max(...rects.map((rect) => Math.max(rect.width, rect.height))),
        }
      }),
      this.win.devicePixelRatio || 1,
    )
    const t = animationTime(now)
    entries.forEach((group, i) => {
      const { fill } = group[0].still
      const canvases = group.map((layer) => layer.canvas)
      for (const canvas of canvases) {
        if (canvas.width !== sizes[i].width) canvas.width = sizes[i].width
        if (canvas.height !== sizes[i].height) canvas.height = sizes[i].height
      }
      const frame = animatedFrame(fill.mesh, fill.animation!, clockAt(fill.animation!, t))
      if (!paintMeshFrameOnGpu(canvases, frame, this.gpu)) this.fail()
    })
  }

  /** GPU-en kan ikke tegne: alle lag fjernes, og stillbildet står. */
  private fail(): void {
    if (this.failed) return
    this.failed = true
    console.warn('Mesh-gradientene animeres ikke: GPU-en kan ikke tegne dem. Stillbildet vises.')
    for (const layer of [...this.layers.values()]) this.removeLayer(layer)
  }

  /** Lagene som finnes nå, for testene. */
  get layerCount(): number {
    return this.layers.size
  }
}

/** De animerte stillbildene i en stils egne CSS-variabler. */
function animatedVariables(style: CSSStyleDeclaration): string[] {
  const urls: string[] = []
  for (let i = 0; i < style.length; i++) {
    const name = style[i]
    if (!name.startsWith('--')) continue
    const url = blobUrlIn(style.getPropertyValue(name))
    if (url && animatedMeshStill(url)) urls.push(url)
  }
  return urls
}

/**
 * Elementene i `scope` som viser et animert fylls stillbilde, med adressen.
 * Et fyll står enten i elementets egen bakgrunn, eller i en CSS-variabel på
 * et element over (overskriftenes og bildetekstenes standardfarge,
 * `--slaids-heading-pill`) som stilarket gir til bakgrunnen. Det siste krever
 * den beregnede stilen, så den leses bare under elementer som har en slik
 * variabel.
 */
function animatedHosts(scope: HTMLElement, win: Window): Map<HTMLElement, string> {
  const hosts = new Map<HTMLElement, string>()
  const holders = new Set<HTMLElement>()
  for (const element of [scope, ...scope.querySelectorAll<HTMLElement>('[style*="blob:"]')]) {
    const url = blobUrlIn(element.style.backgroundImage || element.style.background)
    if (url && animatedMeshStill(url)) hosts.set(element, url)
    if (animatedVariables(element.style).length > 0) holders.add(element)
  }
  // En variabel satt over `scope` arves av alt i den.
  for (let parent = scope.parentElement; parent; parent = parent.parentElement) {
    if (animatedVariables(parent.style).length > 0) holders.add(scope)
  }
  for (const holder of holders) {
    for (const element of [holder, ...holder.querySelectorAll<HTMLElement>('*')]) {
      if (hosts.has(element) || element.classList.contains(LAYER_CLASS)) continue
      const url = blobUrlIn(win.getComputedStyle(element).backgroundImage)
      if (url && animatedMeshStill(url)) hosts.set(element, url)
    }
  }
  return hosts
}

/** En endring animatoren selv har gjort: et lag lagt til eller fjernet, eller lagets stil. */
function isOwnMutation(record: MutationRecord): boolean {
  const isLayer = (node: Node) => node instanceof HTMLElement && node.classList.contains(LAYER_CLASS)
  if (record.type === 'attributes') return isLayer(record.target)
  return [...record.addedNodes, ...record.removedNodes].every(isLayer) && record.addedNodes.length + record.removedNodes.length > 0
}

/** Om et element kan få et lag: ikke tekst som redigeres, og ikke en tekstlinje. */
function canHost(host: HTMLElement, win: Window): boolean {
  if (host.isContentEditable || host.closest('[contenteditable="true"]')) return false
  return win.getComputedStyle(host).display !== 'inline'
}

/** Proporsjonene til en flate, eller `null` når den ikke har noen størrelse ennå. */
function aspectOf(rect: DOMRect): number | null {
  return rect.width > 0 && rect.height > 0 ? rect.width / rect.height : null
}

let shared: MeshAnimator | null = null

/** Appens ene animator, laget første gang noe skal animeres. */
export function meshAnimator(): MeshAnimator {
  shared ??= new MeshAnimator()
  return shared
}

/** Animer de animerte fyllene i `scope` så lenge den vises. Gir tilbake funksjonen som stopper det. */
export function watchMeshAnimation(scope: HTMLElement): () => void {
  return meshAnimator().watch(scope)
}
