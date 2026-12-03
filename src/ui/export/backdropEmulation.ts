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

/** Den nærmeste forelderen med egen bakgrunn: det filteret ville sett gjennom flaten. */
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

/** Et element plassert som `box`, i lagets egne koordinater. */
function placed(box: DOMRect, origin: DOMRect, scale: number): HTMLElement {
  const element = document.createElement('div')
  Object.assign(element.style, {
    position: 'absolute',
    left: `${(box.left - origin.left) * scale}px`,
    top: `${(box.top - origin.top) * scale}px`,
    width: `${box.width * scale}px`,
    height: `${box.height * scale}px`,
  })
  return element
}

/** Det laget ser: bakgrunnen, og over den lagene til flatene det står i. */
function backdropCopy(layer: HTMLElement, backdrop: HTMLElement, filter: string): HTMLElement {
  const layerBox = layer.getBoundingClientRect()
  // Fra skjermpiksler til lagets egne CSS-piksler, også i en forminsket sone.
  const scale = layer.offsetWidth / layerBox.width
  const backdropBox = backdrop.getBoundingClientRect()
  const copy = placed(backdropBox, layerBox, scale)
  copy.style.filter = filter
  const background = document.createElement('div')
  Object.assign(background.style, { position: 'absolute', inset: '0' })
  const source = getComputedStyle(backdrop)
  for (const property of BACKGROUND_PROPERTIES) background.style.setProperty(property, source.getPropertyValue(property))
  copy.append(background)
  for (const host of layeredBetween(layer, backdrop)) {
    // I kopiens koordinater: kopien står der bakgrunnen står.
    const surface = placed(host.getBoundingClientRect(), backdropBox, scale)
    surface.style.borderRadius = getComputedStyle(host).borderRadius
    surface.style.isolation = 'isolate'
    // Lagene henter mål og form fra flatens variabler (fanens hjørner).
    for (const name of host.style) if (name.startsWith('--')) surface.style.setProperty(name, host.style.getPropertyValue(name))
    for (const child of host.children) if (child.matches('.surface-layer')) surface.append(child.cloneNode(true))
    copy.append(surface)
  }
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
  return () => restore.reverse().forEach((undo) => undo())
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
