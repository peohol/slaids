/**
 * Fra det som er valgt i flaten, til kommandoene (§ 24.2 D og J).
 *
 * Kontrollene leser og skriver gjennom nivåene slik flaten viser dem, så hver
 * egenskap havner på elementet som bærer den (`propertyOwner`). Alt her er
 * rene funksjoner; angresteget og utkastet eier kontrollene.
 */

import {
  insertKeyframe,
  setElementMotion,
  setElementValues,
  setKeyframeEntry,
  type Changes,
  type KeyframeScope,
} from '../../../domain/commands'
import { newKeyframeId } from '../../../domain/ids'
import type { KeyframedSlide, SlideElement } from '../../../domain/keyframes/elements'
import { levelOf, propertyOwner } from '../../../domain/keyframes/levels'
import { KEYFRAME_DEFAULT_EASING, KEYFRAME_DEFAULT_MS } from '../../../domain/keyframes/model'
import { elementFrames, offsetInPixels, offsetLimits, type FrameGeometry, type MeasuredBoxes, type Offset } from '../../../domain/keyframes/offsets'
import { resolvePose, slideKeyframes } from '../../../domain/keyframes/pose'
import type {
  ElementId,
  ElementMotion,
  ElementPose,
  ElementProperty,
  ElementValues,
  Keyframe,
  KeyframeEntry,
  SlidePose,
} from '../../../domain/keyframes/types'
import { findSlide } from '../../../domain/presentation'
import { err, type Result } from '../../../domain/result'
import type { Presentation } from '../../../domain/types'

/** Ett valgt nivå: elementet flaten viser først, så de andre som er samme objekt. */
export type Level = readonly SlideElement[]

export function selectedLevels(elements: readonly SlideElement[], selection: readonly ElementId[]): Level[] {
  return selection.map((id) => levelOf(elements, id)).filter((level) => level.length > 0)
}

/** Den felles verdien, eller `undefined` når de er ulike. */
export function common<T>(values: readonly T[]): T | undefined {
  return values.length > 0 && values.every((value) => Object.is(value, values[0])) ? values[0] : undefined
}

/* ------------------------------------------------------------------ *
 * Verdier
 * ------------------------------------------------------------------ */

/** Elementet på hvert nivå som bærer egenskapen, eller `null` når ikke alle nivåene har den. */
export function ownersOf(levels: readonly Level[], property: ElementProperty): SlideElement[] | null {
  const owners = levels.map((level) => propertyOwner(level, property))
  return owners.length > 0 && owners.every((owner) => owner !== undefined) ? owners : null
}

/** Det nøkkelbildet sier om egenskapen for hvert av elementene. */
export function ownValues<P extends ElementProperty>(owners: readonly SlideElement[], pose: SlidePose, property: P): ElementPose[P][] {
  return owners.flatMap(({ id }) => {
    const own = pose.get(id)
    return own ? [own[property]] : []
  })
}

/**
 * Hvor langt et element selv er forskjøvet, i hele px, også når det er lagt ved
 * en kant. `measured` er scenens mål; uten dem ville en kort tittel fått kanten
 * til den største rammen den kan ha, langt utenfor der den er tegnet.
 */
export function ownOffset(
  { slide, geometry, pose }: { slide: KeyframedSlide; geometry: FrameGeometry; pose: SlidePose },
  measured: MeasuredBoxes,
  { id, parentId }: SlideElement,
): Offset {
  const frames = elementFrames(slide, geometry, pose, measured)
  const frame = frames.get(id)
  const own = pose.get(id)
  if (!frame || !own) return { x: 0, y: 0 }
  const limits = offsetLimits(frame, resolvePose(slide, pose, frames).get(parentId ?? ''))
  return { x: offsetInPixels(own.x, limits.x), y: offsetInPixels(own.y, limits.y) }
}

/** Den samme endringen for hvert element. */
export function forEach(owners: readonly SlideElement[], changes: Changes<ElementValues>): Record<ElementId, Changes<ElementValues>> {
  return Object.fromEntries(owners.map(({ id }) => [id, changes]))
}

/** Verdiene elementene har nå, skrevet ut så de kan brukes i flere nøkkelbilder. */
export function currentValues(
  owners: readonly SlideElement[],
  pose: SlidePose,
  properties: readonly ElementProperty[],
): Record<ElementId, Changes<ElementValues>> {
  return Object.fromEntries(
    owners.map(({ id }) => [id, Object.fromEntries(properties.map((property) => [property, pose.get(id)?.[property] ?? null]))]),
  )
}

/* ------------------------------------------------------------------ *
 * Egen bevegelse
 * ------------------------------------------------------------------ */

/**
 * Elementene egen bevegelse skrives på: alt som er samme objekt, fordi hver
 * egenskap beveges med timingen til elementet som bærer den. En gruppe med ett
 * barn utelates, så timingen ikke senere gjelder et nytt kort i gruppen.
 */
export function motionElements(levels: readonly Level[]): ElementId[] {
  return levels.flatMap((level) => level.filter((element, index) => index === 0 || element.kind !== 'group').map(({ id }) => id))
}

/** Hvordan ett nivå beveger seg inn til nøkkelbildet, og om det har noe eget. */
export interface LevelMotion extends Required<ElementMotion> {
  own: boolean
}

export function levelMotion(level: Level, keyframe: Keyframe): LevelMotion {
  const motion = level.map(({ id }) => keyframe.elements?.[id]?.motion).find((own) => own !== undefined)
  const entry = entryValues(keyframe.entry)
  return {
    own: motion !== undefined,
    durationMs: motion?.durationMs ?? entry.durationMs,
    easing: motion?.easing ?? entry.easing,
    delayMs: motion?.delayMs ?? 0,
  }
}

/** Overgangen med alle felt utfylt. */
export function entryValues(entry: KeyframeEntry | undefined) {
  return {
    start: entry?.start ?? ('click' as const),
    waitMs: entry?.waitMs ?? 0,
    durationMs: entry?.durationMs ?? KEYFRAME_DEFAULT_MS,
    easing: entry?.easing ?? KEYFRAME_DEFAULT_EASING,
  }
}

/* ------------------------------------------------------------------ *
 * Kommandoene
 * ------------------------------------------------------------------ */

/** Nøkkelbildet flaten redigerer. */
export interface KeyframeTarget {
  slideId: string
  keyframeId: string | null
}

export type Command = (presentation: Presentation) => Result<Presentation>

/**
 * Endringen gjort i det valgte nøkkelbildet. Har sliden ingen, lages det
 * første i samme angresteg.
 */
export function inKeyframe({ slideId, keyframeId }: KeyframeTarget, edit: (presentation: Presentation, keyframeId: string) => Result<Presentation>): Command {
  return (presentation) => {
    const slide = findSlide(presentation, slideId)
    if (!slide) return err('SLIDE_NOT_FOUND', 'Fant ikke sliden.', { slideId })
    const existing = keyframeId ?? slideKeyframes(slide)[0]?.id
    if (existing !== undefined) return edit(presentation, existing)
    const id = newKeyframeId()
    const inserted = insertKeyframe(presentation, { slideId, id })
    return inserted.ok ? edit(inserted.value, id) : inserted
  }
}

export function valuesCommand(target: KeyframeTarget, elements: Readonly<Record<ElementId, Changes<ElementValues>>>, scope?: KeyframeScope): Command {
  return inKeyframe(target, (presentation, keyframeId) =>
    setElementValues(presentation, { slideId: target.slideId, keyframeId, elements, scope }),
  )
}

export function motionCommand(target: KeyframeTarget, elementIds: readonly ElementId[], motion: Changes<ElementMotion> | null): Command {
  return inKeyframe(target, (presentation, keyframeId) =>
    setElementMotion(presentation, { slideId: target.slideId, keyframeId, elementIds, motion }),
  )
}

export function entryCommand(target: KeyframeTarget, entry: Parameters<typeof setKeyframeEntry>[1]['entry']): Command {
  return inKeyframe(target, (presentation, keyframeId) => setKeyframeEntry(presentation, { slideId: target.slideId, keyframeId, entry }))
}

/** Stien fra det øverste nivået ned til `id`, slik flaten viser den: bare nivåene som er egne objekter. */
export function pathTo(elements: readonly SlideElement[], id: ElementId): SlideElement[] {
  const byId = new Map(elements.map((element) => [element.id, element]))
  const path: SlideElement[] = []
  for (let element = byId.get(id); element; element = byId.get(element.parentId ?? '')) {
    if (element.sameAs === null || element.id === id) path.unshift(element)
  }
  return path
}

/** Nivåene rett under `id`, slik flaten viser dem. */
export function childrenOf(elements: readonly SlideElement[], id: ElementId): SlideElement[] {
  return elements.filter((element) => element.sameAs === null && element.parentId !== null && pathTo(elements, element.id).at(-2)?.id === id)
}

