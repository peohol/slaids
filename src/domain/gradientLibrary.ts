/**
 * Gradientbiblioteket (IMPLEMENTATION_PLAN.md § 14.1): et lite, fast utvalg
 * innebygde gradienter, og hver brukers egne, lagret med navn.
 *
 * Et valg fra biblioteket kopierer definisjonen inn i presentasjonen: ingen
 * presentasjon peker på biblioteket, så en gradient som senere endres eller
 * slettes der, endrer ingenting som alt er laget.
 */

import { BLACK, WHITE, hexToRgb, isDarkColor } from './color'
import type { Fill } from './fill'
import { mixRgb, normalizeGradient, rgbToHex, type Gradient, type GradientInput } from './gradient'

/** En gradient i biblioteket. */
export interface LibraryGradient {
  id: string
  name: string
  gradient: Gradient
}

/** En brukers egen gradient, slik den lagres. */
export interface SavedGradient extends LibraryGradient {
  createdAt: string
  updatedAt: string
}

export const GRADIENT_NAME_MAX = 80

function builtIn(id: string, name: string, input: GradientInput): LibraryGradient {
  const result = normalizeGradient(input)
  if (!result.ok) throw new Error(`Den innebygde gradienten «${name}» er ugyldig: ${result.message}`)
  return { id: `builtin:${id}`, name, gradient: result.value }
}

/**
 * De innebygde: nøkterne, med god kontrast mot enten svart eller hvit tekst
 * over hele flaten, så de passer i faglige presentasjoner.
 */
export const BUILT_IN_GRADIENTS: readonly LibraryGradient[] = [
  builtIn('hav', 'Hav', {
    type: 'linear',
    angle: 160,
    stops: [{ color: '#0b3c5d' }, { color: '#1d5f86' }, { color: '#2f7aa6' }],
  }),
  builtIn('skifer', 'Skifer', {
    type: 'linear',
    angle: 135,
    stops: [{ color: '#263238' }, { color: '#3c4a52' }, { color: '#56656e' }],
  }),
  builtIn('skog', 'Skog', {
    type: 'linear',
    angle: 160,
    stops: [{ color: '#14342a' }, { color: '#1f5240' }, { color: '#2f6b52' }],
  }),
  builtIn('sand', 'Sand', {
    type: 'linear',
    angle: 135,
    stops: [{ color: '#f4ecdc' }, { color: '#e6d6b8' }, { color: '#d4bf98' }],
  }),
  builtIn('nordlys', 'Nordlys', {
    type: 'linear',
    angle: 120,
    stops: [{ color: '#0d1f2d' }, { color: '#14484a' }, { color: '#1f6b5c' }],
  }),
  builtIn('skumring', 'Skumring', {
    type: 'linear',
    angle: 180,
    stops: [{ color: '#1f2138' }, { color: '#3a3360' }, { color: '#5c4470' }],
  }),
  builtIn('is', 'Is', {
    type: 'linear',
    angle: 180,
    stops: [{ color: '#f2f7fa' }, { color: '#dcebf3' }, { color: '#bfd9e8' }],
  }),
  builtIn('grafitt', 'Grafitt', {
    type: 'radial',
    center: { x: 50, y: 35 },
    stops: [{ color: '#45494f' }, { color: '#2b2e33' }, { color: '#17191c' }],
  }),
  builtIn('lavendel', 'Lavendel', {
    type: 'linear',
    angle: 135,
    stops: [{ color: '#f1edf8' }, { color: '#ddd4ee' }, { color: '#c6b8e0' }],
  }),
]

/** Et navn slik det lagres, eller `null` når det er tomt eller for langt. */
export function normalizeGradientName(name: unknown): string | null {
  if (typeof name !== 'string') return null
  const trimmed = name.trim().replace(/\s+/g, ' ')
  return trimmed.length > 0 && trimmed.length <= GRADIENT_NAME_MAX ? trimmed : null
}

/**
 * En lagret gradient fra et sted der formen ikke er garantert (en databaserad,
 * en eldre versjon). `null` for alt som ikke er en gyldig gradient med navn,
 * så én ødelagt rad ikke tar resten av biblioteket med seg.
 */
export function parseSavedGradient(raw: {
  id: unknown
  name: unknown
  gradient: unknown
  createdAt: unknown
  updatedAt: unknown
}): SavedGradient | null {
  const name = normalizeGradientName(raw.name)
  const gradient = normalizeGradient(raw.gradient)
  if (typeof raw.id !== 'string' || raw.id.length === 0 || !name || !gradient.ok) return null
  if (typeof raw.createdAt !== 'string' || typeof raw.updatedAt !== 'string') return null
  return { id: raw.id, name, gradient: gradient.value, createdAt: raw.createdAt, updatedAt: raw.updatedAt }
}

/** En gradient som skal lagres, i sin ene form – eller `null` når navnet eller definisjonen ikke holder. */
export function validateLibraryGradient(input: LibraryGradient): LibraryGradient | null {
  const name = normalizeGradientName(input.name)
  const gradient = normalizeGradient(input.gradient)
  if (typeof input.id !== 'string' || input.id.length === 0 || !name || !gradient.ok) return null
  return { id: input.id, name, gradient: gradient.value }
}

/** En endring av en egen gradient: bare feltene som er med, endres. */
export interface GradientChange {
  name?: string
  gradient?: Gradient
}

/**
 * En endring slik den lagres – bare feltene som er med, hver i sin ene form –
 * eller `null` når den er tom eller et felt ikke holder.
 */
export function validateGradientChange(change: GradientChange): GradientChange | null {
  const out: GradientChange = {}
  if (change.name !== undefined) {
    const name = normalizeGradientName(change.name)
    if (!name) return null
    out.name = name
  }
  if (change.gradient !== undefined) {
    const gradient = normalizeGradient(change.gradient)
    if (!gradient.ok) return null
    out.gradient = gradient.value
  }
  return out.name === undefined && out.gradient === undefined ? null : out
}

/** Hvor langt den andre fargen i en ny gradient ligger fra den første, mot hvit eller svart. */
const STARTING_SHADE = 0.35

/**
 * Gradienten «Ny gradient» begynner med: en kopi når fyllet alt er en
 * gradient, ellers fargen ovenfra, og nedover den samme fargen et hakk mørkere
 * (på en mørk farge) eller lysere (på en lys): bort fra tekstfargen, så
 * teksten beholder sin farge og kontrasten bare blir bedre.
 */
export function startingGradient(fill: Fill): Gradient {
  if (typeof fill !== 'string') return fill
  const from = hexToRgb(fill) ?? hexToRgb(BLACK)!
  const toward = hexToRgb(isDarkColor(fill) ? BLACK : WHITE)!
  const result = normalizeGradient({
    type: 'linear',
    stops: [{ color: rgbToHex(from) }, { color: rgbToHex(mixRgb(from, toward, STARTING_SHADE)) }],
  })
  if (!result.ok) throw new Error(result.message)
  return result.value
}
