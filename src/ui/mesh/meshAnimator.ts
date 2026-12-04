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
 * - **Tilpasset kvalitet** (`layerPlan`): hvert lag tegnes i sin egen flates
 *   størrelse på skjermen, men aldri over en øvre grense per side, og alt som
 *   tegnes og kopieres i ett bilde – én tegning per definisjon og hvert lag –
 *   holdes innenfor et samlet pikselbudsjett. Bildefrekvensen senkes når
 *   tegningen tar for lang tid. Et lag utenfor skjermen gir fra seg pikslene
 *   sine og viser stillbildet til det synes igjen.
 *
 * Fyllet finnes bak stillbildets `blob:`-adresse (`animatedMeshStill`), i
 * elementets egen stil eller i en CSS-variabel over det (`animatedHosts`).
 * Hvordan det legges på flaten – strukket over den, eller dekkende med sine
 * egne proporsjoner –, leses fra flatens egen bakgrunn, ikke fra adressen,
 * som like definisjoner med ulike proporsjoner kan dele. Mens laget er tegnet,
 * skjules stillbildet under det (`DRAWN_ATTRIBUTE`), så et fyll med innbakt
 * dekkevne ikke legges dobbelt. Et fyll i en tekstlinje, eller i tekst som
 * redigeres, viser stillbildet.
 *
 * En aksentpille med bakgrunnseffekt (§ 14.4) har fyllet på `::after`, over
 * filteret på `::before` (`slide.css`). Da leses fyllet derfra
 * (`fillPseudo`), og lerretet – første barn, altså mellom de to – får
 * pillens dekkevne i tillegg til fyllets egen (`ACCENT_LAYER_OPACITY`). Mens
 * det er tegnet, skjules stillbildet på `::after`. Teksten står over, som før.
 */

import { clockAt, animatedFrame } from '../../domain/mesh/animation'
import { animatedMeshStill, hasAnimatedMeshStills, type AnimatedMeshStill } from '../../domain/meshRaster'
import { appMeshGpu, paintMeshFrameOnGpu, type MeshGpu } from './rasterBackend'

/** Lengste side et lag tegnes i. Gradientene er glatte; mer gir ingen synlig forskjell. */
export const ANIMATION_MAX_SIDE = 1024
/** Samlet antall piksler som tegnes og kopieres per bilde; flere og større fyll deler dem. */
export const ANIMATION_PIXEL_BUDGET = 2_400_000
/** Tegnetid (ms, glidende snitt) over denne halverer bildefrekvensen, over det dobbelte tredeles den. */
const SLOW_FRAME_MS = 12

/** Klassen og attributtene animatoren setter. */
export const LAYER_CLASS = 'mesh-animation-layer'
export const HOST_ATTRIBUTE = 'data-mesh-animated'
/** Satt mens laget har et bilde: stillbildet under skjules da (`global.css`). */
export const DRAWN_ATTRIBUTE = 'data-mesh-drawn'

/** Overskriftene som tegnes som aksentpille med lag (`slide.css`): fyllet står på `::after`. */
const ACCENT_PILL = '[data-accent-surface] .rich-doc :is(h1, .rd-heading)'

/** Pillens dekkevne, som fyllaget (`::after`) har den. */
const ACCENT_LAYER_OPACITY = 'var(--slaids-accent-opacity, 1)'

/** Hvor elementets fyll tegnes: på `::after` i en aksentpille med lag, ellers på elementet selv. */
function fillPseudo(element: Element): '::after' | undefined {
  return element.matches(ACCENT_PILL) ? '::after' : undefined
}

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
  /** Bildet dekker flaten med sine egne proporsjoner (`cover`); ellers strekkes det over den. */
  cover: boolean
  /** Dekkevnen satt på lerretet (`setLayerOpacity`), som den ble skrevet. */
  opacity: string
}

export interface Size {
  width: number
  height: number
}

/** Lagene som viser én definisjon: stillbildets størrelse, hvordan det legges på, og flatene (CSS-piksler). */
export interface PlanGroup {
  raster: Size
  cover: boolean
  hosts: Size[]
}

/** Hva som tegnes for én definisjon: bildet én gang (`source`), og hvert lag i sin størrelse. */
export interface GroupPlan {
  source: Size
  canvases: Size[]
}

/** `url("blob:…")` i en bakgrunn, eller `null`. */
export function blobUrlIn(background: string): string | null {
  const match = /url\(\s*["']?(blob:[^"')\s]+)["']?\s*\)/.exec(background)
  return match ? match[1] : null
}

/** Lagets ønskede størrelse i skjermpiksler: flaten, eller bildet skalert til å dekke den – innenfor grensen per side. */
function wantedCanvas({ raster, cover }: PlanGroup, host: Size, density: number): Size {
  const scale = cover ? Math.max(host.width / raster.width, host.height / raster.height) : 0
  const width = (cover ? raster.width * scale : host.width) * density
  const height = (cover ? raster.height * scale : host.height) * density
  const capped = Math.min(1, ANIMATION_MAX_SIDE / Math.max(width, height, 1))
  return { width: width * capped, height: height * capped }
}

const area = ({ width, height }: Size) => width * height

/**
 * Størrelsene i ett bilde: hvert lag i sin flates størrelse, og hver
 * definisjon tegnet én gang så stor som det største laget trenger. Summen av
 * alt som tegnes og kopieres holdes innenfor `ANIMATION_PIXEL_BUDGET`; går
 * den over, krympes alt likt.
 */
export function layerPlan(groups: readonly PlanGroup[], density: number): GroupPlan[] {
  const wanted = groups.map((group) => group.hosts.map((host) => wantedCanvas(group, host, density)))
  const build = (scale: number): GroupPlan[] =>
    wanted.map((sizes) => {
      const canvases = sizes.map((size) => ({
        width: Math.max(1, Math.floor(size.width * scale)),
        height: Math.max(1, Math.floor(size.height * scale)),
      }))
      const source = {
        width: Math.max(...canvases.map((size) => size.width)),
        height: Math.max(...canvases.map((size) => size.height)),
      }
      return { source, canvases }
    })
  const cost = (plan: GroupPlan[]) => plan.reduce((sum, group) => sum + area(group.source) + group.canvases.reduce((all, size) => all + area(size), 0), 0)
  let plan = build(1)
  // Avrundingen gir litt mer eller mindre enn skaleringen sier; da krympes det litt til.
  for (let scale = Math.sqrt(ANIMATION_PIXEL_BUDGET / cost(plan)); cost(plan) > ANIMATION_PIXEL_BUDGET && scale > 1e-3; scale *= 0.98) {
    plan = build(Math.min(1, scale))
  }
  return plan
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
            let shown = false
            for (const entry of entries) {
              const layer = this.layers.get(entry.target as HTMLElement)
              if (!layer || layer.visible === entry.isIntersecting) continue
              layer.visible = entry.isIntersecting
              // Utenfor skjermen gir laget fra seg pikslene, og stillbildet vises.
              if (!layer.visible) release(layer)
              shown ||= layer.visible
            }
            if (shown) this.drawVisible()
            this.update()
          })
    this.motion = typeof win.matchMedia === 'function' ? win.matchMedia('(prefers-reduced-motion: reduce)') : null
    this.motion?.addEventListener('change', () => this.refreshAll())
    win.document.addEventListener('visibilitychange', () => {
      // Vises fanen igjen, får lagene bildet for nå før nettleseren viser dem.
      this.drawVisible()
      this.update()
    })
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
      // `data-accent-surface` flytter fyllet i overskriftene mellom elementet og `::after`.
      observer.observe(scope, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'data-accent-surface'] })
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
    // Uten animerte fyll noe sted er det ingenting å lete etter: en vanlig side koster bare denne sjekken.
    if (this.enabled && hasAnimatedMeshStills()) {
      for (const [host, url] of animatedHosts(scope, this.win)) {
        const still = animatedMeshStill(url)
        if (!still || !canHost(host, this.win)) continue
        found.add(host)
        const cover = coversHost(host, this.win)
        const existing = this.layers.get(host)
        if (existing && existing.url === url && existing.canvas.parentElement === host) {
          // Samme bilde kan legges på annerledes (proporsjonene i fyllet er endret, eller
          // overskriften er blitt eller er ikke lenger en aksentpille med lag); fasen beholdes.
          if (existing.cover !== cover) setCover(existing, cover)
          setLayerOpacity(existing)
          continue
        }
        if (existing) this.removeLayer(existing)
        this.addLayer(host, url, still, scope, cover)
      }
    }
    let fresh = false
    for (const layer of [...this.layers.values()]) {
      if (layer.scope !== scope) continue
      if (!found.has(layer.host)) this.removeLayer(layer)
      else fresh ||= layer.visible && !layer.host.hasAttribute(DRAWN_ATTRIBUTE)
    }
    // Nye lag får bildet for nå med en gang, før nettleseren viser dem; budsjettet
    // deles med lagene som alt vises, så de tegnes på nytt sammen.
    if (fresh) this.drawVisible()
    this.update()
  }

  private addLayer(host: HTMLElement, url: string, still: AnimatedMeshStill, scope: HTMLElement, cover: boolean): void {
    const canvas = this.win.document.createElement('canvas')
    canvas.className = LAYER_CLASS
    canvas.setAttribute('aria-hidden', 'true')
    canvas.width = 0
    canvas.height = 0
    host.setAttribute(HOST_ATTRIBUTE, this.win.getComputedStyle(host).position === 'static' ? 'static' : '')
    host.prepend(canvas)
    // Synlig til observatøren sier noe annet; det første bildet tegnes med en gang.
    const layer: Layer = { host, canvas, url, still, scope, visible: true, cover, opacity: '' }
    setCover(layer, cover)
    setLayerOpacity(layer)
    this.layers.set(host, layer)
    this.visibility?.observe(host)
  }

  private removeLayer(layer: Layer): void {
    this.visibility?.unobserve(layer.host)
    layer.canvas.remove()
    layer.host.removeAttribute(HOST_ATTRIBUTE)
    layer.host.removeAttribute(DRAWN_ATTRIBUTE)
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
    // «Redusert bevegelse» slått på uten at `change` kom fram – Chromium lar den av og
    // til utebli for denne lytteren. Løkken ser det selv og gir stillbildet tilbake.
    if (!this.enabled) {
      this.refreshAll()
      return
    }
    const interval = frameInterval(this.averageMs)
    if (++this.skipped >= interval) {
      this.skipped = 0
      const started = performance.now()
      this.drawVisible(now)
      this.averageMs = this.averageMs * 0.9 + (performance.now() - started) * 0.1
    }
    this.update()
  }

  /** Tegn bildet for tidspunktet `now` på alle lag som vises: hver ulik definisjon én gang, innenfor budsjettet. */
  private drawVisible(now: number = performance.now()): void {
    // En skjult fane tegner ingenting; når den vises igjen, tegnes bildet for da.
    if (this.win.document.visibilityState === 'hidden') return
    const layers = [...this.layers.values()].filter((layer) => layer.visible && layer.host.isConnected)
    if (layers.length === 0) return
    // Én tegning per bilde og per måte det legges på: strukket eller dekkende.
    const groups = new Map<string, Layer[]>()
    for (const layer of layers) {
      const key = `${layer.cover ? 'cover' : 'fill'} ${layer.url}`
      groups.set(key, [...(groups.get(key) ?? []), layer])
    }
    const entries = [...groups.values()]
    const plan = layerPlan(
      entries.map((group) => ({
        raster: { width: group[0].still.width, height: group[0].still.height },
        cover: group[0].cover,
        hosts: group.map((layer) => layer.host.getBoundingClientRect()),
      })),
      this.win.devicePixelRatio || 1,
    )
    const t = animationTime(now)
    for (const [i, group] of entries.entries()) {
      const { mesh, animation } = group[0].still
      group.forEach((layer, k) => {
        const size = plan[i].canvases[k]
        if (layer.canvas.width !== size.width) layer.canvas.width = size.width
        if (layer.canvas.height !== size.height) layer.canvas.height = size.height
      })
      const frame = animatedFrame(mesh, animation, clockAt(animation, t))
      const painted = paintMeshFrameOnGpu(group.map((layer) => layer.canvas), plan[i].source, frame, this.gpu)
      if (!painted) return this.fail()
      // Bare et lag som faktisk fikk bildet, skjuler stillbildet; de andre gir fra seg pikslene.
      for (const layer of group) {
        if (painted.includes(layer.canvas)) layer.host.setAttribute(DRAWN_ATTRIBUTE, '')
        else release(layer)
      }
    }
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
  if (holders.size === 0) return hosts
  // Under et tegnet lag er stillbildet skjult (`DRAWN_ATTRIBUTE`), og den beregnede
  // bakgrunnen er da `none`. For å lese det flaten faktisk har nå – samme fyll, et
  // annet, eller en farge –, tas skjulingen bort mens det leses, og settes tilbake
  // før nettleseren viser noe. `refresh` bestemmer så hva laget skal vise.
  const drawn = [...(scope.hasAttribute(DRAWN_ATTRIBUTE) ? [scope] : []), ...scope.querySelectorAll<HTMLElement>(`[${DRAWN_ATTRIBUTE}]`)]
  for (const element of drawn) element.removeAttribute(DRAWN_ATTRIBUTE)
  try {
    for (const holder of holders) {
      for (const element of [holder, ...holder.querySelectorAll<HTMLElement>('*')]) {
        if (hosts.has(element) || element.classList.contains(LAYER_CLASS)) continue
        const url = blobUrlIn(win.getComputedStyle(element, fillPseudo(element)).backgroundImage)
        if (url && animatedMeshStill(url)) hosts.set(element, url)
      }
    }
  } finally {
    for (const element of drawn) element.setAttribute(DRAWN_ATTRIBUTE, '')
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

/** Om flatens bakgrunn dekker den med bildets egne proporsjoner (`cover`), slik `fillCss` legger det på. */
function coversHost(host: HTMLElement, win: Window): boolean {
  return win.getComputedStyle(host, fillPseudo(host)).backgroundSize.includes('cover')
}

/**
 * Lagets dekkevne: fyllets egen, og i en aksentpille med lag også pillens.
 * Pillens leses fra variabelen, så en ny dekkevne i samme modus følger med av
 * seg selv; et skifte inn i eller ut av pillemodus setter den på nytt her.
 */
function setLayerOpacity(layer: Layer): void {
  const { host, still } = layer
  const opacity = fillPseudo(host) ? `calc(${still.opacity} * ${ACCENT_LAYER_OPACITY})` : still.opacity < 1 ? String(still.opacity) : ''
  if (layer.opacity === opacity) return
  layer.opacity = opacity
  layer.canvas.style.opacity = opacity
}

function setCover(layer: Layer, cover: boolean): void {
  layer.cover = cover
  layer.canvas.style.objectFit = cover ? 'cover' : 'fill'
}

/** Laget gir fra seg pikslene, og stillbildet vises igjen. */
function release(layer: Layer): void {
  layer.canvas.width = 0
  layer.canvas.height = 0
  layer.host.removeAttribute(DRAWN_ATTRIBUTE)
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
