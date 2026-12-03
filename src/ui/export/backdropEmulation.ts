/**
 * Bakgrunnseffektene i «Bilde-PDF» (§ 14.3, § 14.4).
 *
 * html-to-image tegner siden som et SVG-bilde, og der tegner ikke Chromium
 * `backdrop-filter`. Uten lysstyrken ville teksten på et kort kunne stå i
 * feil farge, fordi tekstfargen er valgt mot bakgrunnen gjort lysere eller
 * mørkere. Hvert filterlag får derfor en kopi av det som er tegnet bak det,
 * i samme størrelse og posisjon som originalen, med det samme filteret som
 * vanlig `filter`. Laget klipper kopien til flatens form.
 *
 * Kopien er den nærmeste malte flaten bak laget (som regel sidens fyll), og
 * over den lagene til hver gjennomsiktige flate laget står i. Slik ser en
 * aksentpille i et gjennomsiktig kort kortet slik det er tegnet, og
 * effektene ganges sammen som på skjermen. Andre elementer bak flaten er
 * ikke med; det er nok for kort på en side, som er det vanlige.
 *
 * Laget, flaten bak og flatene imellom kan være tegnet i hver sin skala: et
 * kort i en sone som er forminsket for å få plass (`ZoneFitBox`), står i en
 * mindre skala enn sliden, og et korts innhold kan forminskes for seg, under
 * kortets tittel. Kopien tegnes derfor i skjermens mål og skaleres inn i
 * laget, og hver flate i den tegnes i sine egne og skaleres på plass
 * (`mirrored`), så størrelse,
 * posisjon, bakgrunnens mål og avrundingene stemmer med skjermen gjennom hele
 * kjeden.
 *
 * En aksentpille har filteret på `::before`. Det gjøres først om til et ekte
 * filterlag, likt kortenes (`data-backdrop-layer` i `slide.css`), så det
 * etterlignes på samme måte.
 */

/** En beregnet farge med alfa 0, slik Chromium skriver «transparent». */
const TRANSPARENT = /^transparent$|^rgba\(.*[,/]\s*0\)$/

/** Bakgrunnsegenskapene som avgjør hvordan en flate ser ut. */
const BACKGROUND_PROPERTIES = [
  'background-color',
  'background-image',
  'background-size',
  'background-position',
  'background-repeat',
  'background-origin',
  'background-clip',
] as const

/** Variablene filterlaget henter `backdrop-filter` fra (`surfaceFilterStyle`). */
const BACKDROP_VARS = ['--surface-backdrop', '--surface-backdrop-sharp'] as const

function isPainted(style: CSSStyleDeclaration): boolean {
  return style.backgroundImage !== 'none' || !TRANSPARENT.test(style.backgroundColor)
}

/** Den nærmeste forelderen med egen bakgrunn: det filteret ville sett gjennom kortet. */
function backdropOf(layer: HTMLElement, boundary: HTMLElement): HTMLElement | null {
  for (let element = layer.parentElement?.parentElement ?? null; element; element = element.parentElement) {
    if (isPainted(getComputedStyle(element))) return element
    if (element === boundary) break
  }
  return null
}

/** De gjennomsiktige flatene mellom laget og bakgrunnen, ytterst først. */
function layeredBetween(layer: HTMLElement, backdrop: HTMLElement): HTMLElement[] {
  const hosts: HTMLElement[] = []
  for (let element = layer.parentElement?.parentElement ?? null; element && element !== backdrop; element = element.parentElement) {
    if (element.matches('.surface--layered')) hosts.push(element)
  }
  return hosts.reverse()
}

/** Skjermens bokser regnet om til et elements egne CSS-piksler: `origin` er null, `scale` er enheter per skjermpiksel. */
interface Frame {
  origin: DOMRect
  scale: number
}

/** Et element som dekker `box`, i rammens koordinater. */
function placed(box: DOMRect, frame: Frame): HTMLElement {
  const element = document.createElement('div')
  Object.assign(element.style, {
    position: 'absolute',
    left: `${(box.left - frame.origin.left) * frame.scale}px`,
    top: `${(box.top - frame.origin.top) * frame.scale}px`,
    width: `${box.width * frame.scale}px`,
    height: `${box.height * frame.scale}px`,
  })
  return element
}

/**
 * En tom kopi av `source` der `source` står, i rammens koordinater: i
 * kildens egen størrelse og skalert på plass. Det som legges i kopien, er da
 * i kildens koordinater – bakgrunnsstørrelser i piksler, avrundinger og mål –
 * uansett hvor forminsket kilden og laget er tegnet hver for seg.
 */
function mirrored(source: HTMLElement, frame: Frame): HTMLElement {
  const box = source.getBoundingClientRect()
  const element = placed(box, frame)
  const width = source.offsetWidth || 1
  const height = source.offsetHeight || 1
  Object.assign(element.style, {
    width: `${width}px`,
    height: `${height}px`,
    transformOrigin: '0 0',
    transform: `scale(${(box.width * frame.scale) / width}, ${(box.height * frame.scale) / height})`,
  })
  return element
}

/** Hvor mange uskarphetsradier utenfor laget kopien må gå, så kanten av laget får det samme som midten. */
const BLUR_REACH = 3

/** Den største uskarpheten i et beregnet filter, i px. */
function blurRadius(filter: string): number {
  return Math.max(0, ...[...filter.matchAll(/blur\(\s*([\d.]+)px\s*\)/g)].map(([, radius]) => Number(radius)))
}

/**
 * Det laget ser: bakgrunnen, og over den lagene til flatene det står i,
 * filtrert. Kopien tegnes i skjermens mål og
 * skaleres inn i laget, så den har omtrent slidens størrelse uansett hvor
 * forminsket laget er; uskarpheten regnes om til de samme målene. Den
 * filtrerte flaten er bare laget og det uskarpheten trenger rundt det. Et
 * filter over en flate mange ganger større enn sliden – som et lag i en sterkt
 * forminsket sone ellers ville fått – dropper nettleseren når siden tegnes som
 * bilde, med teksten i flaten.
 */
function backdropCopy(layer: HTMLElement, backdrop: HTMLElement, filter: string): HTMLElement {
  const layerBox = layer.getBoundingClientRect()
  // Lagets egne CSS-piksler per skjermpiksel, også i en forminsket sone.
  const toLayer = layer.offsetWidth / layerBox.width
  const copy = document.createElement('div')
  Object.assign(copy.style, { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0', transform: `scale(${toLayer})` })
  const onScreen = filter.replace(/blur\(\s*([\d.]+)px\s*\)/g, (_, radius: string) => `blur(${Number(radius) / toLayer}px)`)
  const margin = Math.ceil(BLUR_REACH * blurRadius(onScreen))
  const filtered = document.createElement('div')
  Object.assign(filtered.style, {
    position: 'absolute',
    left: `${-margin}px`,
    top: `${-margin}px`,
    width: `${layerBox.width + 2 * margin}px`,
    height: `${layerBox.height + 2 * margin}px`,
    overflow: 'hidden',
    filter: onScreen,
  })
  // Skjermens koordinater, med null i den filtrerte flatens hjørne.
  const frame: Frame = { origin: new DOMRect(layerBox.left - margin, layerBox.top - margin), scale: 1 }
  const backdropBox = backdrop.getBoundingClientRect()
  const area = placed(backdropBox, frame)
  const background = mirrored(backdrop, { origin: backdropBox, scale: frame.scale })
  const source = getComputedStyle(backdrop)
  for (const property of BACKGROUND_PROPERTIES) background.style.setProperty(property, source.getPropertyValue(property))
  area.append(background)
  for (const host of layeredBetween(layer, backdrop)) {
    // I flatens egne koordinater, skalert på plass i kopien – også når den er tegnet i en annen skala enn laget.
    const surface = mirrored(host, { origin: backdropBox, scale: frame.scale })
    surface.style.borderRadius = getComputedStyle(host).borderRadius
    surface.style.isolation = 'isolate'
    // Lagene henter mål og form fra flatens variabler (fanens hjørner).
    for (const name of host.style) if (name.startsWith('--')) surface.style.setProperty(name, host.style.getPropertyValue(name))
    for (const child of host.children) if (child.matches('.surface-layer')) surface.append(child.cloneNode(true))
    area.append(surface)
  }
  filtered.append(area)
  copy.append(filtered)
  return copy
}

/**
 * Gir hvert filterlag under `stage` en filtrert kopi av det som er bak det.
 * Returnerer en funksjon som setter alt tilbake.
 */
export function emulateBackdropFilters(stage: HTMLElement): () => void {
  const restore: (() => void)[] = [materializePseudoBackdrops(stage)]
  // I dokumentrekkefølge: et kort er ferdig etterlignet før pillene i det kopierer lagene dets.
  for (const layer of stage.querySelectorAll<HTMLElement>('.surface-layer--filter')) {
    const filter = getComputedStyle(layer).backdropFilter
    if (!filter || filter === 'none') continue
    const backdrop = backdropOf(layer, stage)
    if (!backdrop || layer.getBoundingClientRect().width === 0 || backdrop.getBoundingClientRect().width === 0) continue
    const copy = backdropCopy(layer, backdrop, filter)
    const before = { overflow: layer.style.overflow, vars: BACKDROP_VARS.map((name) => layer.style.getPropertyValue(name)) }
    layer.style.overflow = 'hidden'
    for (const name of BACKDROP_VARS) layer.style.setProperty(name, 'none')
    layer.append(copy)
    restore.push(() => {
      copy.remove()
      layer.style.overflow = before.overflow
      BACKDROP_VARS.forEach((name, index) => layer.style.setProperty(name, before.vars[index]))
    })
  }
  restore.push(unstackScaledPills(stage))
  return () => restore.reverse().forEach((undo) => undo())
}

/** Om et forminsket (transformert) element står mellom pillen og flaten eller sonen den ligger i. */
function inScaledContent(pill: HTMLElement, stage: HTMLElement): boolean {
  for (let element = pill.parentElement; element && element !== stage; element = element.parentElement) {
    if (getComputedStyle(element).transform !== 'none') return true
    if (element.matches('.surface--layered, .slide-zone')) return false
  }
  return false
}

/**
 * I forminsket innhold mister html-to-image en pille som er egen stabel, med tekst og alt.
 * Der er det forminskede innholdet selv en stabel inne i flaten, så pillens lag holder seg
 * over flaten også uten. Gjøres etter kopiene, som måles slik pillen står.
 */
function unstackScaledPills(stage: HTMLElement): () => void {
  const pills = [...stage.querySelectorAll<HTMLElement>('.rich-doc [data-backdrop-layer]')].filter((pill) =>
    inScaledContent(pill, stage),
  )
  const before = pills.map((pill) => pill.style.zIndex)
  for (const pill of pills) pill.style.zIndex = 'auto'
  return () => pills.forEach((pill, index) => (pill.style.zIndex = before[index]))
}

/** Gjør filteret på `::before` om til et ekte filterlag; returnerer hvordan det tas bort. */
function materializePseudoBackdrops(stage: HTMLElement): () => void {
  const made: HTMLElement[] = []
  for (const element of stage.querySelectorAll<HTMLElement>('.rich-doc :is(h1, .rd-heading)')) {
    const before = getComputedStyle(element, '::before')
    if (before.content === 'none' || !before.backdropFilter || before.backdropFilter === 'none') continue
    const layer = document.createElement('span')
    layer.className = 'surface-layer surface-layer--filter'
    layer.style.setProperty('--surface-backdrop', before.backdropFilter)
    element.setAttribute('data-backdrop-layer', '')
    element.prepend(layer)
    made.push(layer)
  }
  return () => {
    for (const layer of made) {
      layer.parentElement?.removeAttribute('data-backdrop-layer')
      layer.remove()
    }
  }
}
