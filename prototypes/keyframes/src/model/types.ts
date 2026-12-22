/**
 * Prototypens midlertidige data. Dette er IKKE lagringskontrakten: den lages i
 * den samlede planen for nøkkelbilder. Formen her er bare det redigerings-
 * opplevelsen trenger for å kunne prøves.
 *
 * Hvert nøkkelbilde er en fullstendig tilstand: det som mangler, er elementets
 * ordinære utforming, aldri «som i forrige nøkkelbilde». Derfor kan ett
 * nøkkelbilde endres, flyttes eller slettes uten at de andre endrer utseende.
 */

export type Align = 'left' | 'center' | 'right'
export type Edge = 'left' | 'right' | 'top' | 'bottom'

export const EASINGS = ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'spring'] as const
export type Easing = (typeof EASINGS)[number]

/** Egne innstillinger for ett elements bevegelse. Det som mangler, følger nøkkelbildet. */
export interface ElementTiming {
  duration?: number
  easing?: Easing
  delay?: number
}

export interface ElementState {
  /** 0–100. */
  opacity?: number
  x?: number
  y?: number
  /** Festet rett utenfor denne kanten; `x`/`y` på den aksen regnes da ut av rammen. */
  edge?: Edge
  align?: Align
  panel?: 'down'
  text?: 'unwritten'
  timing?: ElementTiming
}

/** Egenskapene slik de endres og brukes på tvers: hver for seg, aldri samlet. */
export const PROPERTIES = ['opacity', 'offset', 'align', 'panel', 'text', 'timing'] as const
export type Property = (typeof PROPERTIES)[number]

export interface Keyframe {
  id: string
  states: Readonly<Record<string, ElementState>>
  /** Overgangen inn til dette nøkkelbildet. Uten virkning på det første. */
  start: 'click' | 'auto'
  wait: number
  duration: number
  easing: Easing
}

export const DEFAULT_TRANSITION = { start: 'click', wait: 0, duration: 300, easing: 'ease-in-out' } as const
export const MAX_DURATION = 10_000
export const MAX_WAIT = 30_000

export type ElementKind =
  | 'group'
  | 'title'
  | 'title-text'
  | 'card'
  | 'container'
  | 'image'
  | 'video'
  | 'panel'
  | 'panel-text'
  | 'body'
  | 'field'
  | 'caption'

/** Hvilke hurtiginnstillinger som passer sammen: elementer med de samme mulighetene. */
export type PresetFamily = 'object' | 'title' | 'panel' | 'text' | 'surface'

export interface ElementDef {
  id: string
  kind: ElementKind
  label: string
  parent: string | null
  children: string[]
  properties: readonly Property[]
  family: PresetFamily
  /** Sonen elementet tegnes i; for en gruppe selve delingen. */
  nodeId?: string
  /** Delfeltets plass i kortet. */
  fieldIndex?: number
}

export interface Preset {
  id: string
  name: string
  family: PresetFamily
  state: ElementState
  /** Egenskapene innstillingen setter; resten står urørt. */
  properties: readonly Property[]
  builtIn?: boolean
}
