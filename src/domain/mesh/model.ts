/**
 * Gradientmodellen: grunnstrukturen (rutenett med fargede knutepunkter) og
 * animasjonsreglene, som to adskilte deler av én serialiserbar definisjon.
 *
 * Alle posisjoner er normaliserte: (0, 0) er øvre venstre hjørne av flaten og
 * (1, 1) nedre høyre, uansett oppløsning og sideforhold.
 *
 * Knutepunktene ligger radvis: indeks = rad × kolonner + kolonne. Retningen
 * langs en rad kalles u (mot neste kolonne), retningen langs en kolonne v (mot
 * neste rad).
 */

import type { Oklch } from './color'

export interface Vec2 {
  x: number
  y: number
}

/**
 * Bézier-håndtakene i ett knutepunkt, som forskyvninger fra punktet.
 *
 * Håndtakene er speilet: håndtaket mot forrige kolonne er `−u`, så kurven går
 * glatt gjennom punktet. `null` betyr automatisk beregnet fra naboene.
 */
export interface NodeHandles {
  u: Vec2 | null
  v: Vec2 | null
}

export interface MeshNode {
  position: Vec2
  color: Oklch
  handles: NodeHandles
}

/** Hvordan fargene blandes mellom knutepunktene. */
export type ColorInterpolation = 'smooth' | 'linear'

export interface MeshGradient {
  rows: number
  cols: number
  /** `rows × cols` knutepunkter, radvis. */
  nodes: MeshNode[]
  /**
   * `smooth`: bikubisk (Catmull–Rom) i OKLab, uten synlige skjøter mellom
   * flatene. `linear`: bilineær per flate, som i PDF- og SVG-mesh.
   */
  interpolation: ColorInterpolation
}

/** Variasjon for én egenskap: største avvik og hastighet. */
export interface ColorVariation {
  /** Største avvik i fargetone, grader (0–180). 180 tillater alle toner. */
  hue: number
  /** Største avvik i fargestyrke (OKLCH-chroma). */
  chroma: number
  /** Største avvik i lyshet (0–1-skalaen). */
  lightness: number
  /** Hastighet; 1 er rolig, 0 står stille. */
  speed: number
  /** Hvor likt nabopunktene endrer farge, 0–1. */
  correlation: number
}

export interface MotionVariation {
  /** Horisontal bevegelse, 0–1 av punktets trygge bevegelsesområde. */
  amplitudeX: number
  /** Vertikal bevegelse, 0–1 av punktets trygge bevegelsesområde. */
  amplitudeY: number
  /** Hastighet; 1 er rolig, 0 står stille. */
  speed: number
  /** Hvor likt nabopunktene beveger seg, 0–1. */
  correlation: number
  /** Myk frastøtning mellom naboer som kommer for nær hverandre, 0–1. */
  repulsion: number
}

/** Egne regler for ett knutepunkts farge. Felt som mangler, følger fellesinnstillingene. */
export interface NodeColorOverride {
  /** Fargen står stille. */
  locked?: boolean
  hue?: number
  chroma?: number
  lightness?: number
}

export interface LoopSettings {
  enabled: boolean
  /** Varighet i sekunder. */
  duration: number
}

export interface AnimationSettings {
  /** 32-bits heltall. Samme definisjon, seed og tidspunkt gir alltid samme bilde. */
  seed: number
  motion: MotionVariation
  color: ColorVariation
  loop: LoopSettings
  /** Overstyringer per knutepunkt, med nøkkel `"rad:kolonne"`. */
  overrides: Record<string, NodeColorOverride>
}

export const FORMAT_ID = 'slaids-mesh-gradient'
export const FORMAT_VERSION = 1
/** Lengste navn en definisjon kan ha. */
export const MAX_NAME_LENGTH = 200

/** Et navn innenfor grensen, med et eventuelt tillegg (f.eks. « (fryst)») som alltid får plass. */
export function documentName(base: string, suffix = ''): string {
  return base.slice(0, Math.max(0, MAX_NAME_LENGTH - suffix.length)) + suffix.slice(0, MAX_NAME_LENGTH)
}

/** En komplett, lagringsbar gradientdefinisjon. `animation: null` er en statisk gradient. */
export interface MeshGradientDocument {
  format: typeof FORMAT_ID
  version: typeof FORMAT_VERSION
  name: string
  mesh: MeshGradient
  animation: AnimationSettings | null
}

// --- Grenser ---

export const GRID_LIMITS = {
  static: { min: 2, max: 6 },
  animated: { min: 2, max: 3 },
  default: 3,
} as const

export const MAX_HUE_VARIATION = 180
export const MAX_CHROMA_VARIATION = 0.2
export const MAX_LIGHTNESS_VARIATION = 0.5
export const MAX_SPEED = 4
export const LOOP_DURATION_LIMITS = { min: 2, max: 600 } as const

// --- Hjelpere ---

export function nodeIndex(mesh: { cols: number }, row: number, col: number): number {
  return row * mesh.cols + col
}

export function overrideKey(row: number, col: number): string {
  return `${row}:${col}`
}

/** Fargeegenskapene et punkt kan overstyre (se `NodeColorOverride`). */
export const OVERRIDE_FIELDS = ['hue', 'chroma', 'lightness'] as const
export type OverrideField = (typeof OVERRIDE_FIELDS)[number]

export interface NodeVariation {
  locked: boolean
  /** Variasjonen motoren faktisk bruker for punktet. */
  values: Record<OverrideField, number>
  /** Hvilke verdier som arves fra hele gradienten (ikke overstyrt). */
  inherited: Record<OverrideField, boolean>
}

/** Punktets faktiske fargevariasjon: egne verdier der de finnes, ellers gradientens. */
export function nodeVariation(animation: AnimationSettings, row: number, col: number): NodeVariation {
  const override = animation.overrides[overrideKey(row, col)] ?? {}
  const pick = <T,>(f: (field: OverrideField) => T) =>
    Object.fromEntries(OVERRIDE_FIELDS.map((field) => [field, f(field)])) as Record<OverrideField, T>
  return {
    locked: override.locked === true,
    values: pick((field) => override[field] ?? animation.color[field]),
    inherited: pick((field) => override[field] === undefined),
  }
}

type GridSize = { rows: number; cols: number }

/**
 * Hvor et punkt (rad, kolonne) havner når rutenettet endres fra `from` til
 * `to`: samme sted på flaten, slik `resizeGrid` legger punktene. `null` når
 * punktet ikke finnes i det nye rutenettet.
 */
export function mapNode(row: number, col: number, from: GridSize, to: GridSize): { row: number; col: number } | null {
  const target = (index: number, oldCount: number, newCount: number) => {
    if (!Number.isInteger(index) || index < 0 || index >= oldCount) return null
    const position = (index * (newCount - 1)) / (oldCount - 1)
    return Math.abs(position - Math.round(position)) < 1e-9 ? Math.round(position) : null
  }
  const r = target(row, from.rows, to.rows)
  const c = target(col, from.cols, to.cols)
  return r === null || c === null ? null : { row: r, col: c }
}

/**
 * Punktreglene etter at rutenettet er endret fra `from` til `to`. En regel
 * følger punktet sitt når punktet finnes også i det nye rutenettet (samme sted
 * på flaten, slik `resizeGrid` legger punktene); ellers faller den bort.
 * Regler for punkter som ikke finnes, fjernes alltid, så de ikke dukker opp
 * igjen ved en senere utvidelse.
 */
export function remapOverrides(
  overrides: AnimationSettings['overrides'],
  from: GridSize,
  to: GridSize,
): { overrides: AnimationSettings['overrides']; dropped: number } {
  const next: AnimationSettings['overrides'] = {}
  let dropped = 0
  for (const [key, rule] of Object.entries(overrides)) {
    const [row, col] = key.split(':').map(Number)
    const mapped = mapNode(row, col, from, to)
    if (mapped) next[overrideKey(mapped.row, mapped.col)] = rule
    else dropped++
  }
  return { overrides: next, dropped }
}

/** Hvilke kanter av flaten et knutepunkt ligger på. Kantpunkter kan bare gli langs kanten. */
export function boundaryOf(mesh: { rows: number; cols: number }, row: number, col: number) {
  return {
    top: row === 0,
    bottom: row === mesh.rows - 1,
    left: col === 0,
    right: col === mesh.cols - 1,
  }
}

/** Holder et punkt på sin kant og innenfor flaten. */
export function constrainPosition(mesh: { rows: number; cols: number }, row: number, col: number, p: Vec2): Vec2 {
  const edge = boundaryOf(mesh, row, col)
  const x = edge.left ? 0 : edge.right ? 1 : Math.min(1, Math.max(0, p.x))
  const y = edge.top ? 0 : edge.bottom ? 1 : Math.min(1, Math.max(0, p.y))
  return { x, y }
}

/** Den regulære plasseringen av et knutepunkt. */
export function regularPosition(mesh: { rows: number; cols: number }, row: number, col: number): Vec2 {
  return { x: col / (mesh.cols - 1), y: row / (mesh.rows - 1) }
}

export function createMesh(rows: number, cols: number, colorAt: (row: number, col: number) => Oklch): MeshGradient {
  const nodes: MeshNode[] = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      nodes.push({
        position: regularPosition({ rows, cols }, row, col),
        color: colorAt(row, col),
        handles: { u: null, v: null },
      })
    }
  }
  return { rows, cols, nodes, interpolation: 'smooth' }
}

export function defaultAnimation(seed = 1): AnimationSettings {
  return {
    seed,
    motion: { amplitudeX: 0.5, amplitudeY: 0.5, speed: 1, correlation: 0.5, repulsion: 0.5 },
    color: { hue: 20, chroma: 0.03, lightness: 0.05, speed: 1, correlation: 0.4 },
    loop: { enabled: false, duration: 20 },
    overrides: {},
  }
}

export function createDocument(name: string, mesh: MeshGradient, animation: AnimationSettings | null): MeshGradientDocument {
  return { format: FORMAT_ID, version: FORMAT_VERSION, name, mesh, animation }
}

export function cloneDocument(doc: MeshGradientDocument): MeshGradientDocument {
  return structuredClone(doc)
}

/** Et tilfeldig 32-bits seed fra nettleserens tilfeldighetskilde (kun ved «Nytt seed», aldri under avspilling). */
export function randomSeed(): number {
  const buffer = new Uint32Array(1)
  globalThis.crypto.getRandomValues(buffer)
  return buffer[0]
}
