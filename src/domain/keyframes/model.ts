/**
 * Standarder, grenser og lagret form for nøkkelbilder (§ 24.2 A).
 *
 * Det ene stedet verdiene står. Skjemaet, kommandoene, editoren og agentene
 * leser dem herfra. Stegene på 10 % er en regel for kontrollene i flaten, ikke
 * for dataene: enhver opasitet i 0–1 er lovlig og rundes aldri av.
 */

import type {
  ElementClass,
  ElementMotion,
  ElementProperty,
  ElementState,
  ElementValues,
  HorizontalEdge,
  Keyframe,
  KeyframeEasing,
  KeyframeEntry,
  KeyframePreset,
  VerticalEdge,
} from './types'
import { isRecord } from '../record'
import type { TextAlign } from '../types'

export const KEYFRAME_EASINGS = ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'spring'] as const satisfies readonly KeyframeEasing[]
export const KEYFRAME_DEFAULT_EASING: KeyframeEasing = 'ease-in-out'

export const KEYFRAME_DEFAULT_MS = 300
/** Lengste varighet og lengste forsinkelse. 0 er momentant og alltid lov. */
export const KEYFRAME_MAX_MS = 10_000
export const KEYFRAME_MAX_DELAY_MS = 10_000
/** Lengste ventetid før et automatisk nøkkelbilde. */
export const KEYFRAME_MAX_WAIT_MS = 60_000

/** Steget opasitetskontrollene i flaten har. Dataene har ingen steg. */
export const KEYFRAME_OPACITY_STEP = 0.1

export const MAX_KEYFRAMES = 60
export const MAX_KEYFRAME_PRESETS = 50
export const MAX_KEYFRAME_PRESET_NAME_CHARS = 60
/** Id-ene til de innebygde hurtiginnstillingene begynner slik, så ingen egen kan få samme id. */
export const BUILT_IN_PRESET_ID_PREFIX = 'builtin:'

export const HORIZONTAL_EDGES = ['left', 'right'] as const satisfies readonly HorizontalEdge[]
export const VERTICAL_EDGES = ['top', 'bottom'] as const satisfies readonly VerticalEdge[]
export const ELEMENT_ALIGNMENTS = ['left', 'center', 'right'] as const satisfies readonly TextAlign[]
export const ELEMENT_CLASSES = ['object', 'title', 'card-title', 'panel', 'text'] as const satisfies readonly ElementClass[]

/** Hvilke egenskaper en elementklasse har (§ 24.2 B). */
export const ELEMENT_PROPERTIES: Readonly<Record<ElementClass, readonly ElementProperty[]>> = Object.freeze({
  object: ['opacity', 'x', 'y'],
  title: ['opacity', 'x', 'y', 'align'],
  'card-title': ['opacity', 'panel', 'align'],
  panel: ['opacity'],
  text: ['opacity', 'written'],
})

/** Navnet på hver egenskap i meldinger til brukere og agenter. */
const PROPERTY_LABELS: Readonly<Record<ElementProperty, string>> = Object.freeze({
  opacity: 'opasitet',
  x: 'forskyvning vannrett',
  y: 'forskyvning loddrett',
  align: 'justering',
  panel: 'tittelpanel oppe eller nede',
  written: 'skriveeffekt',
})

/* ------------------------------------------------------------------ *
 * Gyldighet
 * ------------------------------------------------------------------ */

function msRefusal(label: string, value: unknown, max: number): string | null {
  if (value === undefined) return null
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max) return null
  return `${label} må være hele millisekunder fra 0 til ${max}.`
}

function easingRefusal(easing: unknown): string | null {
  if (easing === undefined || KEYFRAME_EASINGS.some((known) => known === easing)) return null
  return `Hastighetsforløpet må være ett av: ${KEYFRAME_EASINGS.join(', ')}.`
}

/** Hvorfor en overgang ikke kan lagres, eller `null`. */
export function entryRefusal(entry: KeyframeEntry): string | null {
  if (!isRecord(entry)) return 'Overgangen må være et objekt.'
  if (entry.start !== undefined && entry.start !== 'auto') return 'Overgangen starter enten ved trykk eller automatisk.'
  if (entry.waitMs !== undefined && entry.start !== 'auto') return 'Bare en automatisk overgang kan ha ventetid.'
  return (
    msRefusal('Ventetiden', entry.waitMs, KEYFRAME_MAX_WAIT_MS) ??
    msRefusal('Varigheten', entry.durationMs, KEYFRAME_MAX_MS) ??
    easingRefusal(entry.easing)
  )
}

export function motionRefusal(motion: ElementMotion): string | null {
  if (!isRecord(motion)) return 'Egen timing må være et objekt.'
  return (
    msRefusal('Varigheten', motion.durationMs, KEYFRAME_MAX_MS) ??
    msRefusal('Forsinkelsen', motion.delayMs, KEYFRAME_MAX_DELAY_MS) ??
    easingRefusal(motion.easing)
  )
}

function offsetRefusal(axis: 'x' | 'y', value: unknown, edges: readonly string[]): string | null {
  if (Number.isSafeInteger(value) || edges.some((edge) => edge === value)) return null
  return `Forskyvningen ${axis} må være hele piksler eller en kant: ${edges.join(', ')}.`
}

/** Verdiene et element av klassen kan ha, eller hvorfor en av dem ikke kan brukes. */
export function valuesRefusal(elementClass: ElementClass, values: ElementValues): string | null {
  if (!isRecord(values)) return 'Verdiene for et element må være et objekt.'
  const supported = ELEMENT_PROPERTIES[elementClass]
  for (const property of Object.keys(PROPERTY_LABELS) as ElementProperty[]) {
    if (values[property] !== undefined && !supported.includes(property)) {
      return `Elementet har ikke egenskapen ${property} (${PROPERTY_LABELS[property]}). Det har: ${supported.join(', ')}.`
    }
  }
  const { opacity, x, y, align, panel, written } = values
  if (opacity !== undefined && !(typeof opacity === 'number' && opacity >= 0 && opacity <= 1)) return 'Opasiteten må være et tall fra 0 til 1.'
  const offset =
    (x === undefined ? null : offsetRefusal('x', x, HORIZONTAL_EDGES)) ??
    (y === undefined ? null : offsetRefusal('y', y, VERTICAL_EDGES))
  if (offset) return offset
  if (align !== undefined && !ELEMENT_ALIGNMENTS.some((known) => known === align)) return 'Justeringen må være left, center eller right.'
  if (panel !== undefined && panel !== 'up' && panel !== 'down') return 'Tittelpanelet er enten oppe (up) eller nede (down).'
  if (written !== undefined && typeof written !== 'boolean') return 'Teksten er enten skrevet (true) eller uskrevet (false).'
  return null
}

/** Hvorfor en hurtiginnstilling ikke kan lagres, eller `null`. */
export function presetRefusal(preset: KeyframePreset): string | null {
  if (!isRecord(preset)) return 'En hurtiginnstilling må være et objekt.'
  if (typeof preset.id !== 'string' || !preset.id) return 'Hurtiginnstillingen mangler id.'
  if (typeof preset.name !== 'string' || preset.name.trim() === '') return 'Hurtiginnstillingen må ha et navn.'
  if (preset.name.length > MAX_KEYFRAME_PRESET_NAME_CHARS) {
    return `Navnet på en hurtiginnstilling kan ha høyst ${MAX_KEYFRAME_PRESET_NAME_CHARS} tegn.`
  }
  if (!ELEMENT_CLASSES.includes(preset.elementClass)) return `Elementklassen må være en av: ${ELEMENT_CLASSES.join(', ')}.`
  if (!isRecord(preset.values)) return 'Verdiene i hurtiginnstillingen må være et objekt.'
  const covered = Object.entries(preset.values).filter(([, value]) => value !== undefined)
  if (covered.length === 0) return 'Hurtiginnstillingen må omfatte minst én egenskap.'
  // Skjemaet fjerner ukjente felt, så de kan ikke lagres som om de betød noe.
  const unknown = covered.find(([property]) => !Object.hasOwn(PROPERTY_LABELS, property))
  if (unknown) return `Ukjent egenskap: ${unknown[0]}.`
  return valuesRefusal(preset.elementClass, preset.values)
}

/** Hvorfor listen med presentasjonens egne hurtiginnstillinger ikke kan lagres, eller `null`. */
export function presetsRefusal(presets: readonly KeyframePreset[]): { message: string; index?: number } | null {
  if (presets.length > MAX_KEYFRAME_PRESETS) {
    return { message: `En presentasjon kan ha høyst ${MAX_KEYFRAME_PRESETS} egne hurtiginnstillinger.` }
  }
  const ids = new Set<string>()
  for (const [index, preset] of presets.entries()) {
    const message = presetRefusal(preset)
    if (message) return { message, index }
    if (preset.id.startsWith(BUILT_IN_PRESET_ID_PREFIX)) {
      return { message: 'Id-en er forbeholdt de innebygde hurtiginnstillingene.', index }
    }
    if (ids.has(preset.id)) return { message: 'To hurtiginnstillinger har samme id.', index }
    ids.add(preset.id)
  }
  return null
}

/* ------------------------------------------------------------------ *
 * Lagret form
 * ------------------------------------------------------------------ */

/** Objektet uten feltene som er `undefined`, eller `undefined` når ingenting er igjen. */
function compact<T extends object>(value: T): T | undefined {
  const entries = Object.entries(value).filter(([, entry]) => entry !== undefined)
  return entries.length === 0 ? undefined : (Object.fromEntries(entries) as T)
}

/** Overgangen uten standardverdier, eller `undefined` når alt er standard. */
export function storedEntry(entry: KeyframeEntry): KeyframeEntry | undefined {
  return compact<KeyframeEntry>({
    start: entry.start,
    waitMs: entry.waitMs === 0 ? undefined : entry.waitMs,
    durationMs: entry.durationMs === KEYFRAME_DEFAULT_MS ? undefined : entry.durationMs,
    easing: entry.easing === KEYFRAME_DEFAULT_EASING ? undefined : entry.easing,
  })
}

/**
 * Egen timing i lagret form. Standarden er å følge nøkkelbildet, så en egen
 * varighet på 300 ms er et valg og beholdes; bare forsinkelsen har en egen
 * standard (0).
 */
export function storedMotion(motion: ElementMotion): ElementMotion | undefined {
  return compact<ElementMotion>({
    durationMs: motion.durationMs,
    easing: motion.easing,
    delayMs: motion.delayMs === 0 ? undefined : motion.delayMs,
  })
}

/**
 * Tilstanden uten ordinære verdier, eller `undefined` når elementet er helt
 * ordinært. `ordinaryAlign` er tittelens egen justering, der elementet har en.
 */
export function storedElementState(
  state: ElementValues & { motion?: ElementMotion },
  ordinaryAlign: TextAlign | null,
): ElementState | undefined {
  return compact<ElementState>({
    opacity: state.opacity === 1 ? undefined : state.opacity,
    x: state.x === 0 ? undefined : state.x,
    y: state.y === 0 ? undefined : state.y,
    align: state.align === ordinaryAlign ? undefined : state.align,
    panel: state.panel === 'down' ? 'down' : undefined,
    written: state.written === false ? false : undefined,
    motion: state.motion && storedMotion(state.motion),
  })
}

/** Nøkkelbildet med disse delene. Tomme deler utelates. */
export function keyframeOf(
  id: string,
  entry: KeyframeEntry | undefined,
  elements: Record<string, ElementState> | undefined,
): Keyframe {
  return {
    id,
    ...(entry && Object.keys(entry).length > 0 ? { entry } : {}),
    ...(elements && Object.keys(elements).length > 0 ? { elements } : {}),
  }
}
