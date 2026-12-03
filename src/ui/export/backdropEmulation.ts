/**
 * Bakgrunnseffektene i «Bilde-PDF» (§ 14.3, § 14.4).
 *
 * html-to-image tegner siden som et SVG-bilde, og der tegner ikke Chromium
 * `backdrop-filter`. Uten lysstyrken ville teksten på et kort kunne stå i
 * feil farge, fordi tekstfargen er valgt mot bakgrunnen gjort lysere eller
 * mørkere. Hvert filterlag får derfor en kopi av den nærmeste malte flaten
 * bak seg, i samme størrelse og posisjon som originalen, med det samme
 * filteret som vanlig `filter`. Laget klipper kopien til kortets form.
 *
 * Kopien viser bare flatens egen bakgrunn (som regel sidens fyll), ikke andre
 * elementer bak kortet. Det er nok for kort på en side, som er det vanlige.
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

/**
 * Gir hvert filterlag under `stage` en filtrert kopi av bakgrunnen bak seg.
 * Returnerer en funksjon som setter alt tilbake.
 */
export function emulateBackdropFilters(stage: HTMLElement): () => void {
  const restore: (() => void)[] = []
  for (const layer of stage.querySelectorAll<HTMLElement>('.surface-layer--filter')) {
    const filter = getComputedStyle(layer).backdropFilter
    if (!filter || filter === 'none') continue
    const backdrop = backdropOf(layer, stage)
    if (!backdrop) continue
    const layerBox = layer.getBoundingClientRect()
    const backdropBox = backdrop.getBoundingClientRect()
    if (layerBox.width === 0 || backdropBox.width === 0) continue
    // Fra skjermpiksler til lagets egne CSS-piksler, også i en forminsket sone.
    const scale = layer.offsetWidth / layerBox.width
    const source = getComputedStyle(backdrop)
    const copy = document.createElement('div')
    Object.assign(copy.style, {
      position: 'absolute',
      left: `${(backdropBox.left - layerBox.left) * scale}px`,
      top: `${(backdropBox.top - layerBox.top) * scale}px`,
      width: `${backdrop.offsetWidth}px`,
      height: `${backdrop.offsetHeight}px`,
      filter,
    })
    for (const property of BACKGROUND_PROPERTIES) copy.style.setProperty(property, source.getPropertyValue(property))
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
  return () => restore.forEach((undo) => undo())
}
