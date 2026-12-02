/**
 * Forhåndsinnstillinger som viser spennvidden i systemet. Hver er en komplett
 * definisjon: et 3 × 3-rutenett med grunnfarger og animasjonsregler.
 */

import type { Oklch } from './color'
import { createDocument, createMesh, defaultAnimation, type AnimationSettings, type MeshGradientDocument } from './model'

type Palette = [number, number, number][]

interface PresetSpec {
  id: string
  name: string
  description: string
  palette: Palette
  motion: Partial<AnimationSettings['motion']>
  color: Partial<AnimationSettings['color']>
  seed: number
}

const PRESETS: PresetSpec[] = [
  {
    id: 'nesten-statisk',
    name: 'Nesten statisk',
    description: 'Myke pastellfarger som så vidt puster.',
    palette: [
      [0.93, 0.04, 60], [0.9, 0.05, 20], [0.88, 0.06, 330],
      [0.91, 0.05, 80], [0.87, 0.06, 350], [0.84, 0.07, 300],
      [0.9, 0.05, 110], [0.86, 0.06, 40], [0.82, 0.07, 280],
    ],
    motion: { amplitudeX: 0.15, amplitudeY: 0.15, speed: 0.3, correlation: 0.6 },
    color: { hue: 5, chroma: 0.01, lightness: 0.015, speed: 0.3 },
    seed: 11,
  },
  {
    id: 'rolig-flyt',
    name: 'Rolig flyt',
    description: 'Hav og himmel i langsom bevegelse.',
    palette: [
      [0.72, 0.1, 230], [0.78, 0.09, 210], [0.86, 0.06, 190],
      [0.58, 0.12, 245], [0.68, 0.11, 220], [0.8, 0.08, 185],
      [0.45, 0.12, 260], [0.55, 0.12, 240], [0.7, 0.1, 200],
    ],
    motion: { amplitudeX: 0.45, amplitudeY: 0.45, speed: 0.6, correlation: 0.6 },
    color: { hue: 12, chroma: 0.02, lightness: 0.03, speed: 0.5 },
    seed: 23,
  },
  {
    id: 'organisk',
    name: 'Organisk',
    description: 'Jordnære toner som vokser og trekker seg sammen.',
    palette: [
      [0.9, 0.12, 110], [0.82, 0.15, 135], [0.72, 0.13, 165],
      [0.85, 0.14, 90], [0.7, 0.17, 140], [0.6, 0.12, 175],
      [0.78, 0.15, 70], [0.62, 0.15, 120], [0.5, 0.1, 160],
    ],
    motion: { amplitudeX: 0.7, amplitudeY: 0.7, speed: 0.9, correlation: 0.3, repulsion: 0.6 },
    color: { hue: 25, chroma: 0.04, lightness: 0.06, speed: 0.8, correlation: 0.3 },
    seed: 37,
  },
  {
    id: 'aurora',
    name: 'Aurora',
    description: 'Nordlys over en mørk himmel.',
    palette: [
      [0.22, 0.06, 265], [0.3, 0.09, 280], [0.24, 0.07, 255],
      [0.62, 0.17, 160], [0.55, 0.15, 190], [0.5, 0.18, 320],
      [0.2, 0.05, 250], [0.28, 0.08, 230], [0.18, 0.05, 270],
    ],
    motion: { amplitudeX: 0.85, amplitudeY: 0.4, speed: 0.7, correlation: 0.75 },
    color: { hue: 60, chroma: 0.06, lightness: 0.12, speed: 0.9, correlation: 0.6 },
    seed: 41,
  },
  {
    id: 'monokrom',
    name: 'Monokrom',
    description: 'Én fargetone; bare lysheten varierer.',
    palette: [
      [0.92, 0.03, 250], [0.75, 0.06, 250], [0.55, 0.08, 250],
      [0.7, 0.06, 250], [0.45, 0.08, 250], [0.3, 0.07, 250],
      [0.5, 0.08, 250], [0.3, 0.07, 250], [0.18, 0.05, 250],
    ],
    motion: { amplitudeX: 0.5, amplitudeY: 0.5, speed: 0.6, correlation: 0.5 },
    color: { hue: 0, chroma: 0.01, lightness: 0.18, speed: 0.7 },
    seed: 53,
  },
  {
    id: 'dynamisk',
    name: 'Dynamisk',
    description: 'Sterke farger i rask, uavhengig bevegelse.',
    palette: [
      [0.7, 0.2, 30], [0.75, 0.17, 80], [0.65, 0.22, 350],
      [0.6, 0.22, 300], [0.72, 0.18, 50], [0.62, 0.2, 260],
      [0.55, 0.2, 250], [0.68, 0.2, 330], [0.75, 0.16, 200],
    ],
    motion: { amplitudeX: 1, amplitudeY: 1, speed: 2, correlation: 0.2, repulsion: 0.8 },
    color: { hue: 90, chroma: 0.06, lightness: 0.1, speed: 1.8, correlation: 0.2 },
    seed: 67,
  },
  {
    id: 'kun-farge',
    name: 'Kun fargevariasjon',
    description: 'Fast geometri; fargene vandrer rundt fargesirkelen.',
    palette: [
      [0.75, 0.14, 20], [0.78, 0.13, 70], [0.8, 0.12, 120],
      [0.7, 0.15, 340], [0.74, 0.13, 30], [0.78, 0.12, 170],
      [0.66, 0.15, 290], [0.7, 0.14, 240], [0.75, 0.13, 200],
    ],
    motion: { amplitudeX: 0, amplitudeY: 0 },
    color: { hue: 120, chroma: 0.05, lightness: 0.08, speed: 1 },
    seed: 79,
  },
  {
    id: 'kun-geometri',
    name: 'Kun geometrisk variasjon',
    description: 'Faste farger; bare formen beveger seg.',
    palette: [
      [0.96, 0.02, 90], [0.85, 0.1, 60], [0.7, 0.16, 35],
      [0.82, 0.1, 75], [0.62, 0.19, 25], [0.5, 0.17, 10],
      [0.66, 0.16, 40], [0.48, 0.17, 15], [0.32, 0.12, 355],
    ],
    motion: { amplitudeX: 0.9, amplitudeY: 0.9, speed: 1, correlation: 0.4 },
    color: { hue: 0, chroma: 0, lightness: 0 },
    seed: 97,
  },
]

function toColor([l, c, h]: [number, number, number]): Oklch {
  return { l, c, h }
}

export interface Preset {
  id: string
  name: string
  description: string
  document: MeshGradientDocument
}

export function listPresets(): Preset[] {
  return PRESETS.map((spec) => {
    const base = defaultAnimation(spec.seed)
    const animation: AnimationSettings = {
      ...base,
      motion: { ...base.motion, ...spec.motion },
      color: { ...base.color, ...spec.color },
    }
    const mesh = createMesh(3, 3, (r, c) => toColor(spec.palette[r * 3 + c]))
    return { id: spec.id, name: spec.name, description: spec.description, document: createDocument(spec.name, mesh, animation) }
  })
}

/** Startgradienten i statisk modus. */
export function defaultStaticDocument(): MeshGradientDocument {
  const sunset = listPresets().find((p) => p.id === 'kun-geometri')!.document
  return { ...structuredClone(sunset), name: 'Ny gradient', animation: null }
}

export function defaultAnimatedDocument(): MeshGradientDocument {
  return structuredClone(listPresets().find((p) => p.id === 'rolig-flyt')!.document)
}
