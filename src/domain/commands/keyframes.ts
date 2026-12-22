/**
 * Kommandoene for nøkkelbilder (IMPLEMENTATION_PLAN.md § 24.2 D).
 *
 * Editoren og Agent Core bruker de samme. Hver kommando er ett angresteg, også
 * når den skriver i flere nøkkelbilder, og svarer med det samme objektet når
 * dokumentet allerede er slik den ber om. Ingen av dem måles mot plass:
 * nøkkelbilder endrer aldri den ordinære utformingen.
 *
 * Alle starter fra `slideKeyframes`, så den første kommandoen på en slide med
 * presentasjonstrinn gjør trinnene om til nøkkelbilder i samme angresteg.
 */

import { newKeyframeId } from '../ids'
import { canHaveKeyframes, slideElements, type KeyframedSlide } from '../keyframes/elements'
import { keyframesRefusal, withKeyframes, type CheckedKeyframe } from '../keyframes/integrity'
import { keyframeOf, storedElementState, storedEntry } from '../keyframes/model'
import { elementFrames, frameGeometry, type FrameGeometry } from '../keyframes/offsets'
import { poseOf, resolvePose, slideKeyframes } from '../keyframes/pose'
import type { ElementId, ElementMotion, ElementState, ElementValues, Keyframe, KeyframeEntry } from '../keyframes/types'
import { findSlide, withSlide } from '../presentation'
import { isRecord } from '../record'
import { err, ok, type Refusal, type Result } from '../result'
import type { Presentation } from '../types'
import { geometryFor } from './internal'

/** Hvilke nøkkelbilder en endring skrives i: dette, dette og alle etter, eller alle. */
export const KEYFRAME_SCOPES = ['this', 'following', 'all'] as const
export type KeyframeScope = (typeof KEYFRAME_SCOPES)[number]

/** Hvert felt som skal endres. `null` er standardverdien, utelatt er urørt. */
export type Changes<T> = { [K in keyof T]?: T[K] | null }

interface KeyframeRef {
  slideId: string
  keyframeId: string
}

/** Et nøkkelbilde slik det kan oppgis. Ordinære verdier kan skrives ut. */
export type KeyframeInput = Omit<CheckedKeyframe, 'id'> & {
  /** Utelatt: et nytt nøkkelbilde. */
  id?: string
}

/* ------------------------------------------------------------------ *
 * Den felles veien inn og ut
 * ------------------------------------------------------------------ */

function keyframedSlide(presentation: Presentation, slideId: string): Result<KeyframedSlide> {
  const slide = findSlide(presentation, slideId)
  if (!slide) return err('SLIDE_NOT_FOUND', 'Fant ikke sliden.', { slideId })
  if (!canHaveKeyframes(slide)) {
    return err('INVALID_KEYFRAMES', 'Bare vanlige slides og inndelinger kan ha nøkkelbilder.', { slideId })
  }
  return ok(slide)
}

function indexOfKeyframe(keyframes: readonly Keyframe[], { slideId, keyframeId }: KeyframeRef): Result<number> {
  const index = keyframes.findIndex((keyframe) => keyframe.id === keyframeId)
  return index < 0 ? err('KEYFRAME_NOT_FOUND', 'Fant ikke nøkkelbildet.', { slideId, keyframeId }) : ok(index)
}

/** Nøkkelbildene innenfor `scope`, regnet fra det på plass `index`. */
function inScope(scope: KeyframeScope, index: number, candidate: number): boolean {
  if (scope === 'all') return true
  return scope === 'this' ? candidate === index : candidate >= index
}

/** Avvisningen av endringer som ikke er et objekt: over REST og MCP er de JSON. */
function changesRefusal(slideId: string, changes: unknown): Refusal | null {
  return isRecord(changes) ? null : err('INVALID_KEYFRAMES', 'Endringene må være et objekt.', { slideId })
}

/** `changes` lagt over `current`; `null` og `undefined` i resultatet er standardverdien. */
function changed<T extends object>(current: T | undefined, changes: Changes<T>): T {
  const next: Record<string, unknown> = { ...current }
  for (const [field, value] of Object.entries(changes)) {
    if (value === null) delete next[field]
    else if (value !== undefined) next[field] = value
  }
  return next as T
}

/**
 * Skriv `keyframes` på sliden. Sekvensen kontrolleres slik den ble oppgitt,
 * før lagringsformen fjerner standardverdier, så en ugyldig verdi avvises i
 * stedet for å bli borte.
 *
 * `clamps` sier hvilke tall som ble satt nå og skal begrenses. Andre lagrede
 * tall står urørt, også når geometrien siden har fått trangere grenser.
 */
function commitKeyframes(
  presentation: Presentation,
  slide: KeyframedSlide,
  keyframes: readonly CheckedKeyframe[],
  clamps: (keyframe: CheckedKeyframe, elementId: ElementId, axis: 'x' | 'y') => boolean = () => false,
): Result<Presentation> {
  if (keyframes.length > 0) {
    const refusal = keyframesRefusal(slide, keyframes)
    if (refusal) {
      const { message, ...where } = refusal
      return err('INVALID_KEYFRAMES', message, { slideId: slide.id, ...where })
    }
  }
  const alignments = new Map(slideElements(slide).map((element) => [element.id, element.ordinaryAlign]))
  const geometry = frameGeometry(presentation.theme, geometryFor(presentation))
  const next = keyframes.map((keyframe) => {
    const elements: Record<ElementId, ElementState> = {}
    for (const [id, state] of Object.entries(clamped(slide, keyframe, geometry, clamps))) {
      const stored = storedElementState(state, alignments.get(id) ?? null)
      if (stored) elements[id] = stored
    }
    return keyframeOf(keyframe.id, keyframe.entry && storedEntry(keyframe.entry), elements)
  })
  if (JSON.stringify(next) === JSON.stringify(slideKeyframes(slide))) return ok(presentation)
  return ok(withSlide(presentation, withKeyframes(slide, next)))
}

/** Tilstandene med tallene `clamps` peker ut, innenfor grensene i dette nøkkelbildet (§ 24.2 E). */
function clamped(
  slide: KeyframedSlide,
  keyframe: CheckedKeyframe,
  geometry: FrameGeometry,
  clamps: (keyframe: CheckedKeyframe, elementId: ElementId, axis: 'x' | 'y') => boolean,
): NonNullable<CheckedKeyframe['elements']> {
  const elements = { ...keyframe.elements }
  const numbers = Object.entries(elements).flatMap(([id, state]) =>
    (['x', 'y'] as const).filter((axis) => typeof state[axis] === 'number' && clamps(keyframe, id, axis)).map((axis) => ({ id, axis })),
  )
  if (numbers.length === 0) return elements
  const pose = poseOf(slide, { elements: elements as Record<ElementId, ElementState> })
  const resolved = resolvePose(slide, pose, elementFrames(slide, geometry, pose))
  const parents = new Map(slideElements(slide).map((element) => [element.id, element.parentId]))
  for (const { id, axis } of numbers) {
    const above = resolved.get(parents.get(id) ?? '')?.[axis] ?? 0
    elements[id] = { ...elements[id], [axis]: resolved.get(id)![axis] - above }
  }
  return elements
}

/** Listen med `edit` gjort på den. `edit` får en kopi den kan endre i. */
function editKeyframes(
  presentation: Presentation,
  slideId: string,
  edit: (keyframes: Keyframe[], slide: KeyframedSlide) => Result<CheckedKeyframe[]>,
  clamps?: Parameters<typeof commitKeyframes>[3],
): Result<Presentation> {
  const found = keyframedSlide(presentation, slideId)
  if (!found.ok) return found
  const edited = edit([...slideKeyframes(found.value)], found.value)
  if (!edited.ok) return edited
  return commitKeyframes(presentation, found.value, edited.value, clamps)
}

/* ------------------------------------------------------------------ *
 * Nøkkelbildene
 * ------------------------------------------------------------------ */

/** Tilstanden uten egen timing. */
function withoutMotion(elements: Keyframe['elements']): Keyframe['elements'] {
  if (!elements) return undefined
  const entries = Object.entries(elements).map(([id, state]): [string, ElementState] => {
    const { motion: _motion, ...values } = state
    return [id, values]
  })
  return Object.fromEntries(entries.filter(([, values]) => Object.keys(values).length > 0))
}

/**
 * Et nytt nøkkelbilde etter `after` (utelatt: sist), eller før det første med
 * `after: null`. Det har tilstanden til nøkkelbildet det settes inn ved, med
 * vanlig overgang; på en slide uten nøkkelbilder er det helt ordinært.
 */
export function insertKeyframe(
  presentation: Presentation,
  input: { slideId: string; after?: string | null; id?: string },
): Result<Presentation> {
  return editKeyframes(presentation, input.slideId, (keyframes) => {
    let at = input.after === null ? 0 : keyframes.length
    if (input.after !== undefined && input.after !== null) {
      const after = indexOfKeyframe(keyframes, { slideId: input.slideId, keyframeId: input.after })
      if (!after.ok) return after
      at = after.value + 1
    }
    const source = keyframes[Math.max(0, at - 1)]
    keyframes.splice(at, 0, keyframeOf(input.id ?? newKeyframeId(), undefined, withoutMotion(source?.elements)))
    return ok(keyframes)
  })
}

/** En kopi av nøkkelbildet rett etter det, med overgang og egen timing. */
export function duplicateKeyframe(presentation: Presentation, input: KeyframeRef & { id?: string }): Result<Presentation> {
  return editKeyframes(presentation, input.slideId, (keyframes) => {
    const at = indexOfKeyframe(keyframes, input)
    if (!at.ok) return at
    keyframes.splice(at.value + 1, 0, { ...structuredClone(keyframes[at.value]), id: input.id ?? newKeyframeId() })
    return ok(keyframes)
  })
}

export function deleteKeyframe(presentation: Presentation, input: KeyframeRef): Result<Presentation> {
  return editKeyframes(presentation, input.slideId, (keyframes) => {
    const at = indexOfKeyframe(keyframes, input)
    if (!at.ok) return at
    keyframes.splice(at.value, 1)
    return ok(keyframes)
  })
}

/** Nøkkelbildet flyttet til plass `index` i rekkefølgen slik den blir. */
export function moveKeyframe(presentation: Presentation, input: KeyframeRef & { index: number }): Result<Presentation> {
  return editKeyframes(presentation, input.slideId, (keyframes) => {
    const at = indexOfKeyframe(keyframes, input)
    if (!at.ok) return at
    if (!Number.isInteger(input.index) || input.index < 0 || input.index >= keyframes.length) {
      return err('INVALID_ARGUMENT', 'Ugyldig plass for nøkkelbildet.', { slideId: input.slideId, index: input.index })
    }
    const [moved] = keyframes.splice(at.value, 1)
    keyframes.splice(input.index, 0, moved)
    return ok(keyframes)
  })
}

/** Hele sekvensen erstattet. En tom liste fjerner nøkkelbildene. */
export function setKeyframes(
  presentation: Presentation,
  input: { slideId: string; keyframes: readonly KeyframeInput[] },
): Result<Presentation> {
  const stored = new Map<string, Keyframe>()
  return editKeyframes(
    presentation,
    input.slideId,
    (keyframes) => {
      for (const keyframe of keyframes) stored.set(keyframe.id, keyframe)
      // Noe som ikke er et objekt, går videre som det er og avvises av kontrollen.
      return ok(input.keyframes.map((keyframe) => (isRecord(keyframe) ? { ...keyframe, id: keyframe.id ?? newKeyframeId() } : keyframe)))
    },
    (keyframe, id, axis) => keyframe.elements![id][axis] !== stored.get(keyframe.id)?.elements?.[id]?.[axis],
  )
}

/* ------------------------------------------------------------------ *
 * Innholdet i dem
 * ------------------------------------------------------------------ */

/** Hvordan nøkkelbildet starter og hvor lenge overgangen inn i det varer. */
export function setKeyframeEntry(
  presentation: Presentation,
  input: KeyframeRef & { entry: Omit<Changes<KeyframeEntry>, 'start'> & { start?: 'click' | 'auto' | null } },
): Result<Presentation> {
  const refusal = changesRefusal(input.slideId, input.entry)
  if (refusal) return refusal
  return editKeyframes(presentation, input.slideId, (keyframes) => {
    const at = indexOfKeyframe(keyframes, input)
    if (!at.ok) return at
    const { start, ...rest } = input.entry
    const current = keyframes[at.value]
    const byClick = start === 'click' || start === null
    const entry = changed(current.entry, {
      // Ventetiden hører til den automatiske starten og forsvinner med den.
      ...(byClick ? { start: null, waitMs: null } : { start }),
      ...rest,
    } as Changes<KeyframeEntry>)
    keyframes[at.value] = keyframeOf(current.id, entry, current.elements)
    return ok(keyframes)
  })
}

type EditedState = NonNullable<CheckedKeyframe['elements']>[string]

/** Hvert element i `ids` endret av `edit` i alle nøkkelbildene innenfor `scope`. */
function editStates(
  presentation: Presentation,
  input: KeyframeRef & { scope?: KeyframeScope },
  ids: readonly ElementId[],
  edit: (state: ElementState | undefined, id: ElementId) => EditedState,
  clamps?: (elementId: ElementId, axis: 'x' | 'y') => boolean,
): Result<Presentation> {
  const { scope = 'this' } = input
  if (!KEYFRAME_SCOPES.includes(scope)) {
    return err('INVALID_ARGUMENT', `Omfanget må være ett av: ${KEYFRAME_SCOPES.join(', ')}.`, { scope })
  }
  const written = new Set<string>()
  return editKeyframes(
    presentation,
    input.slideId,
    (keyframes) => {
      const at = indexOfKeyframe(keyframes, input)
      if (!at.ok) return at
      return ok(
        keyframes.map((keyframe, index): CheckedKeyframe => {
          if (!inScope(scope, at.value, index)) return keyframe
          written.add(keyframe.id)
          const elements: CheckedKeyframe['elements'] = { ...keyframe.elements }
          for (const id of ids) elements[id] = edit(keyframe.elements?.[id], id)
          return { ...keyframe, elements }
        }),
      )
    },
    clamps && ((keyframe, id, axis) => written.has(keyframe.id) && clamps(id, axis)),
  )
}

/** Verdien et felt har i den ordinære utformingen, der den kan skrives ut for enhver tittel. */
const ORDINARY_VALUES: Required<Omit<ElementValues, 'align'>> = { opacity: 1, x: 0, y: 0, panel: 'up', written: true }

/**
 * Verdier for ett eller flere elementer. Bare egenskapene som er oppgitt,
 * skrives. Tall for forskyvning begrenses i hvert nøkkelbilde for seg.
 */
export function setElementValues(
  presentation: Presentation,
  input: KeyframeRef & { elements: Readonly<Record<ElementId, Changes<ElementValues>>>; scope?: KeyframeScope },
): Result<Presentation> {
  const found = keyframedSlide(presentation, input.slideId)
  if (!found.ok) return found
  const refusal = [input.elements, ...Object.values(input.elements ?? {})]
    .map((changes) => changesRefusal(input.slideId, changes))
    .find((entry) => entry !== null)
  if (refusal) return refusal
  const alignments = new Map(slideElements(found.value).map((element) => [element.id, element.ordinaryAlign]))
  return editStates(
    presentation,
    input,
    Object.keys(input.elements),
    (state, id) => {
      // Den ordinære verdien skrives ut til kontrollen er gjort, så `null` for en
      // egenskap elementet ikke har, avvises som enhver annen verdi.
      const ordinary = { ...ORDINARY_VALUES, align: alignments.get(id) ?? 'left' }
      const values = Object.entries(input.elements[id]).map(([property, value]) => [
        property,
        value === null ? ordinary[property as keyof ElementValues] : value,
      ])
      return changed<EditedState>(state, Object.fromEntries(values))
    },
    (id, axis) => typeof input.elements[id]?.[axis] === 'number',
  )
}

/** Egen timing for ett eller flere elementer; `null` for alt eller for ett felt følger nøkkelbildet. */
export function setElementMotion(
  presentation: Presentation,
  input: KeyframeRef & { elementIds: readonly ElementId[]; motion: Changes<ElementMotion> | null; scope?: KeyframeScope },
): Result<Presentation> {
  const refusal = input.motion === null ? null : changesRefusal(input.slideId, input.motion)
  if (refusal) return refusal
  return editStates(presentation, input, input.elementIds, (state) => {
    const { motion, ...values } = state ?? {}
    return input.motion === null ? values : { ...values, motion: changed(motion, input.motion) }
  })
}
