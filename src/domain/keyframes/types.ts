/**
 * Typene for nøkkelbilder (IMPLEMENTATION_PLAN.md § 24.2 A, B, C, F og K).
 *
 * Øverst det som lagres (`Keyframe` … `KeyframePreset`), nederst det som
 * regnes ut av det. Standarder og grenser står i `model.ts`, hierarkiet i
 * `elements.ts`, tilstanden i `pose.ts` og rammene i `offsets.ts`.
 */

import type { TextAlign } from '../types'

/* ------------------------------------------------------------------ *
 * Lagret
 * ------------------------------------------------------------------ */

/**
 * Id-en til noe som har egen tilstand i et nøkkelbilde: en delingsnode, et
 * innhold, en del av et innhold (`<innhold>#title`) eller en tittellinje. Aldri
 * en endesones node-id. Alle id-er en slide har, kommer fra `slideElements`.
 */
export type ElementId = string

export type KeyframeEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'spring'

/** En vannrett forankring rett utenfor venstre eller høyre slidekant. */
export type HorizontalEdge = 'left' | 'right'
/** En loddrett forankring rett utenfor øvre eller nedre slidekant. */
export type VerticalEdge = 'top' | 'bottom'

/** Overgangen inn til et nøkkelbilde. Et fraværende felt har standardverdien. */
export interface KeyframeEntry {
  /** Fraværende: neste trykk starter overgangen. */
  start?: 'auto'
  /** Bare ved `start: 'auto'`: ventetiden etter at forrige overgang er ferdig. */
  waitMs?: number
  durationMs?: number
  easing?: KeyframeEasing
}

/** Et elements egen timing inn til nøkkelbildet. Et fraværende felt følger nøkkelbildet. */
export interface ElementMotion {
  durationMs?: number
  easing?: KeyframeEasing
  delayMs?: number
}

/**
 * Avvikene ett element har fra sin ordinære utforming. Et fraværende felt er
 * den ordinære verdien – aldri verdien i forrige nøkkelbilde.
 */
export interface ElementState {
  opacity?: number
  /** Logiske slide-px, eller kanten elementet er forankret rett utenfor. */
  x?: number | HorizontalEdge
  y?: number | VerticalEdge
  align?: TextAlign
  panel?: 'down'
  written?: false
  motion?: ElementMotion
}

/** Én fullstendig visuell tilstand for sliden. */
export interface Keyframe {
  /** Stabil, `newKeyframeId()`. */
  id: string
  /** Overgangen *inn* hit. Ligger ubrukt på det første nøkkelbildet. */
  entry?: KeyframeEntry
  elements?: Record<ElementId, ElementState>
}

/** Slidetypene som kan ha nøkkelbilder: vanlige slides og inndelinger. */
export interface WithKeyframes {
  /** Minst ett når feltet finnes. Fraværende: sliden har ingen nøkkelbilder. */
  keyframes?: Keyframe[]
}

/** Hva slags element det er, og dermed hvilke egenskaper det har (`ELEMENT_PROPERTIES`). */
export type ElementClass = 'object' | 'title' | 'card-title' | 'panel' | 'text'

export type ElementProperty = 'opacity' | 'x' | 'y' | 'align' | 'panel' | 'written'

/**
 * Verdier skrevet helt ut. Et fraværende felt er «ikke omfattet», så ordinære
 * verdier (`opacity: 1`, `panel: 'up'`, `written: true`) kan stå her.
 */
export interface ElementValues {
  opacity?: number
  x?: number | HorizontalEdge
  y?: number | VerticalEdge
  align?: TextAlign
  panel?: 'up' | 'down'
  written?: boolean
}

/** En lagret hurtiginnstilling. Verdiene kopieres når den brukes. */
export interface KeyframePreset {
  id: string
  name: string
  elementClass: ElementClass
  values: ElementValues
}

/* ------------------------------------------------------------------ *
 * Avledet
 * ------------------------------------------------------------------ */

/** De egne verdiene til ett element i ett nøkkelbilde, alle felt utfylt. */
export interface ElementPose {
  opacity: number
  x: number | HorizontalEdge
  y: number | VerticalEdge
  /** `null` når justeringen er den ordinære, eller elementet ikke har noen. */
  align: TextAlign | null
  panel: 'up' | 'down'
  written: boolean
}

/** Alle elementene på sliden, i rekkefølgen til `slideElements`. */
export type SlidePose = ReadonlyMap<ElementId, ElementPose>

/** Det som tegnes, når elementene over er regnet med. */
export interface ResolvedElement {
  /** Produktet av opasitetene fra elementet og opp. */
  opacity: number
  /** Summen av forskyvningene fra elementet og opp, i hele logiske px. */
  x: number
  y: number
  /** Publikum ser ikke elementet, og det kan verken trykkes, få fokus eller leses opp. */
  hidden: boolean
}

export type ResolvedPose = ReadonlyMap<ElementId, ResolvedElement>

interface TrackTiming {
  elementId: ElementId
  delayMs: number
  durationMs: number
  easing: KeyframeEasing
}

/**
 * Bevegelsen til én egenskap ved ett element. Kantnavn står i sporet; de blir
 * til piksler i `resolvePose`, der rammene er kjent.
 */
export type PropertyTrack = {
  [P in ElementProperty]: TrackTiming & { property: P; from: ElementPose[P]; to: ElementPose[P] }
}[ElementProperty]

/** Bevegelsen mellom to nøkkelbilder. Se `keyframes/motion.ts`. */
export interface MotionPlan {
  tracks: PropertyTrack[]
  /** Slutten på det siste sporet. */
  totalMs: number
}
