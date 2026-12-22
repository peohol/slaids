/**
 * Gyldighet, avstemming og kopiering av nøkkelbilder (§ 24.2 A og D).
 *
 *  - `keyframesRefusal`: hvorfor en sekvens ikke kan stå på en slide. Samme
 *    spørsmål ved innlasting og i hver kommando, så den stoler ikke på at
 *    verdiene har riktig type: et kall over REST eller MCP er JSON.
 *  - `reconcileKeyframes(before, after)`: rydder tilstandene etter en hel
 *    kommando, så de bare gjelder elementer som finnes. Ingen enkeltkommando
 *    trenger å huske nøkkelbildene.
 *  - `remapKeyframes` og `withCopiedElementStates`: tilstandene på en kopi av
 *    en hel slide, og på en kopi av en sone på samme slide.
 *
 * **Commit-veiene** som avstemmer, én gang per kommando, mot dokumentet før den
 * og når hele kommandoen er ferdig – aldri i `withSlide`, fordi en flytting som
 * først tømmer kilden og så fyller målet, ellers ville mistet tilstanden
 * underveis:
 *
 *  1. Editoren: `commit` i `src/state/store.ts`, som `run`, `runStructural` og
 *     den holdte endringen ved brutt bildedeponering alle går gjennom.
 *  2. Agent Core (REST og MCP): `mutatePresentation` i
 *     `src/agent/presentation.ts`.
 *  3. Innlasting: `repairPresentation` i `domain/migrations.ts`, uten `before`.
 *
 * Nye veier som skriver et dokument etter en kommando, skal gå gjennom en av
 * disse. `keyframePaths.test.ts` og `keyframeCommitPaths.test.ts` prøver dem.
 */

import { newKeyframeId } from '../ids'
import { findSplit } from '../layout'
import { geometryForDeck } from '../logo'
import { isRecord } from '../record'
import type { Presentation, Slide } from '../types'
import { remapElementId } from './elementIds'
import { canHaveKeyframes, slideElements, type KeyframedSlide } from './elements'
import { MAX_KEYFRAMES, entryRefusal, keyframeOf, motionRefusal, storedElementState, valuesRefusal } from './model'
import { elementFrames, frameGeometry, type FrameGeometry, type Offset } from './offsets'
import { poseOf, resolvePose } from './pose'
import type { ElementId, ElementMotion, ElementState, ElementValues, Keyframe } from './types'

/** Hva som er galt med en sekvens, og hvor. */
export interface KeyframesRefusal {
  message: string
  keyframeIndex?: number
  elementId?: ElementId
}

/** Et nøkkelbilde slik det kontrolleres: også ordinære verdier skrevet ut. */
export type CheckedKeyframe = Omit<Keyframe, 'elements'> & {
  elements?: Record<ElementId, ElementValues & { motion?: ElementMotion }>
}

/** Hvorfor `keyframes` ikke kan stå på denne sliden, eller `null`. */
export function keyframesRefusal(slide: KeyframedSlide, keyframes: readonly CheckedKeyframe[]): KeyframesRefusal | null {
  if (keyframes.length === 0) return { message: 'En lagret sekvens har minst ett nøkkelbilde.' }
  if (keyframes.length > MAX_KEYFRAMES) return { message: `En slide kan ha høyst ${MAX_KEYFRAMES} nøkkelbilder.` }
  const classes = new Map(slideElements(slide).map((element) => [element.id, element.elementClass]))
  const ids = new Set<string>()
  for (const [keyframeIndex, keyframe] of keyframes.entries()) {
    if (!isRecord(keyframe)) return { message: 'Et nøkkelbilde må være et objekt.', keyframeIndex }
    if (typeof keyframe.id !== 'string' || !keyframe.id) return { message: 'Nøkkelbildet mangler id.', keyframeIndex }
    if (ids.has(keyframe.id)) return { message: 'To nøkkelbilder har samme id.', keyframeIndex }
    ids.add(keyframe.id)
    const entry = keyframe.entry === undefined ? null : entryRefusal(keyframe.entry)
    if (entry) return { message: entry, keyframeIndex }
    if (keyframe.elements !== undefined && !isRecord(keyframe.elements)) {
      return { message: 'Elementene må være et objekt med tilstanden per element.', keyframeIndex }
    }
    for (const [elementId, state] of Object.entries(keyframe.elements ?? {})) {
      const elementClass = classes.get(elementId)
      if (!elementClass) return { message: 'Elementet finnes ikke på sliden.', keyframeIndex, elementId }
      const message = valuesRefusal(elementClass, state) ?? (state.motion === undefined ? null : motionRefusal(state.motion))
      if (message) return { message, keyframeIndex, elementId }
    }
  }
  return null
}

/** Sliden med `keyframes`, eller uten når listen er tom. */
export function withKeyframes<S extends KeyframedSlide>(slide: S, keyframes: readonly Keyframe[]): S {
  const { keyframes: _old, ...rest } = slide
  return (keyframes.length > 0 ? { ...rest, keyframes: [...keyframes] } : rest) as S
}

/* ------------------------------------------------------------------ *
 * Avstemming
 * ------------------------------------------------------------------ */

/** Produktet av to opasiteter, uten støyen flyttall ellers gir (0,7 × 0,1). */
function product(a: number, b: number): number {
  return Number((a * b).toPrecision(12))
}

/**
 * Forskyvningen et barn må ha uten gruppen over seg. Et kantnavn består så
 * lenge det sier det samme: barnets egen kant, eller gruppens når barnet ikke
 * er forskjøvet i den. Ellers er det pikslene de to til sammen ble tegnet med.
 */
function combinedOffset<E extends string>(
  group: number | E | undefined,
  child: number | E | undefined,
  pixels: number,
): number | E {
  if (typeof child === 'string') return child
  if (typeof group === 'string' && !child) return group
  return pixels
}

/** Tilstanden et barn må ha for å se likt ut uten gruppen over seg. `pixels` er de to samlet. */
function pushedDown(group: ElementState, child: ElementState | undefined, pixels: Offset): ElementState | undefined {
  return storedElementState(
    {
      opacity: product(group.opacity ?? 1, child?.opacity ?? 1),
      x: combinedOffset(group.x, child?.x, pixels.x),
      y: combinedOffset(group.y, child?.y, pixels.y),
      motion: { ...group.motion, ...child?.motion },
    },
    null,
  )
}

/** En gruppe som forsvant, og elementene rett under den. */
interface VanishedGroup {
  id: ElementId
  children: ElementId[]
}

/**
 * Gruppene i `before` som ikke lenger finnes, ytterst først, så en gruppes
 * verdier går gjennom en undergruppe som også forsvant. En gruppe som fortsatt
 * står der, men har mistet innholdet sitt, forsvant ikke: innholdet ble flyttet
 * ut av den, og tar ikke med seg verdiene dens.
 */
function vanishedGroups(before: KeyframedSlide, after: KeyframedSlide): VanishedGroup[] {
  if (before.kind !== 'content' || after.kind !== 'content' || before.root === after.root) return []
  const elements = slideElements(before)
  return elements
    .filter((element) => element.kind === 'group' && !findSplit(after.root, element.id))
    .map(({ id }) => ({ id, children: elements.filter((element) => element.parentId === id).map((element) => element.id) }))
}

/** Hvor mange piksler hvert element selv ble forskjøvet i nøkkelbildet, slik det ble tegnet. */
function ownOffsets(slide: KeyframedSlide, geometry: FrameGeometry, keyframe: Keyframe): Map<ElementId, Offset> {
  const pose = poseOf(slide, keyframe)
  const resolved = resolvePose(slide, pose, elementFrames(slide, geometry, pose))
  return new Map(
    slideElements(slide).map(({ id, parentId }) => {
      const { x, y } = resolved.get(id)!
      const above = parentId === null ? undefined : resolved.get(parentId)
      return [id, { x: x - (above?.x ?? 0), y: y - (above?.y ?? 0) }]
    }),
  )
}

/** Sliden før kommandoen, og geometrien den ble tegnet i. */
export interface SlideBefore {
  slide: KeyframedSlide
  geometry: FrameGeometry
}

function reconciledKeyframe(
  keyframe: Keyframe,
  before: SlideBefore | null,
  vanished: readonly VanishedGroup[],
  now: ReadonlySet<ElementId>,
): Keyframe {
  if (!keyframe.elements) return keyframe
  const elements = { ...keyframe.elements }
  const pushes = before !== null && vanished.some((group) => elements[group.id] !== undefined)
  const offsets = pushes ? ownOffsets(before.slide, before.geometry, keyframe) : new Map<ElementId, Offset>()
  for (const group of vanished) {
    const state = elements[group.id]
    if (!state) continue
    const above = offsets.get(group.id)!
    for (const child of group.children) {
      const own = offsets.get(child)!
      const pixels = { x: above.x + own.x, y: above.y + own.y }
      offsets.set(child, pixels)
      const pushed = pushedDown(state, elements[child], pixels)
      if (pushed) elements[child] = pushed
      else delete elements[child]
    }
  }
  const kept = Object.entries(elements).filter(([id]) => now.has(id))
  const same = kept.length === Object.keys(keyframe.elements).length && kept.every(([id, state]) => state === keyframe.elements![id])
  return same ? keyframe : keyframeOf(keyframe.id, keyframe.entry, Object.fromEntries(kept))
}

/** Om de to har de samme elementene fordi det som bestemmer dem, er urørt. */
function sameElements(before: KeyframedSlide, after: KeyframedSlide): boolean {
  if (before.kind === 'section' || after.kind === 'section') return before.kind === after.kind
  return before.root === after.root && (before.title === null) === (after.title === null)
}

/**
 * Nøkkelbildene på `after` avstemt mot sliden før kommandoen, eller mot `null`
 * ved innlasting. Samme objekt når ingenting endres.
 *
 * Verdiene til en gruppe som forsvant, føres ned på de største elementene under
 * den, så publikum ser det samme. Tilstanden til et element som er borte,
 * fjernes. Deterministisk og idempotent.
 */
export function reconcileSlideKeyframes<S extends KeyframedSlide>(before: SlideBefore | null, after: S): S {
  const { keyframes } = after
  if (!keyframes) return after
  if (before && before.slide.keyframes === keyframes && sameElements(before.slide, after)) return after
  const now = new Set(slideElements(after).map((element) => element.id))
  const vanished = before ? vanishedGroups(before.slide, after) : []
  const next = keyframes.map((keyframe) => reconciledKeyframe(keyframe, before, vanished, now))
  return next.every((keyframe, index) => keyframe === keyframes[index]) ? after : { ...after, keyframes: next }
}

type KeyframedDeck = Pick<Presentation, 'theme' | 'slides' | 'sandboxSlides'>

/** Hele dokumentet avstemt etter én kommando. Samme objekt når ingen slide endres. */
export function reconcileKeyframes<P extends KeyframedDeck>(before: KeyframedDeck | null, after: P): P {
  const previous = new Map<string, Slide>()
  for (const slide of [...(before?.slides ?? []), ...(before?.sandboxSlides ?? [])]) previous.set(slide.id, slide)
  // Regnes ut først når en slide har nøkkelbilder.
  let geometry: FrameGeometry | undefined
  let changed = false
  const reconcile = <S extends Slide>(slide: S): S => {
    if (!canHaveKeyframes(slide) || !slide.keyframes) return slide
    const old = previous.get(slide.id)
    if (old && before) geometry ??= frameGeometry(before.theme, geometryForDeck(before))
    const next = reconcileSlideKeyframes(old && canHaveKeyframes(old) && geometry ? { slide: old, geometry } : null, slide)
    if (next !== slide) changed = true
    return next
  }
  const slides = after.slides.map(reconcile)
  const sandboxSlides = after.sandboxSlides?.map(reconcile)
  if (!changed) return after
  return { ...after, slides, ...(sandboxSlides ? { sandboxSlides } : {}) } as P
}

/* ------------------------------------------------------------------ *
 * Kopiering
 * ------------------------------------------------------------------ */

/** Nøkkelbildene til en kopi av en hel slide: egne id-er, og tilstandene på kopiens elementer. */
export function remapKeyframes(keyframes: readonly Keyframe[], ids: ReadonlyMap<string, string>): Keyframe[] {
  return keyframes.map((keyframe) => ({
    ...structuredClone(keyframe),
    id: newKeyframeId(),
    ...(keyframe.elements
      ? {
          elements: Object.fromEntries(
            Object.entries(keyframe.elements).map(([id, state]) => [remapElementId(id, ids), structuredClone(state)]),
          ),
        }
      : {}),
  }))
}

/**
 * Sliden etter at en sone på den er kopiert til en annen plass på den:
 * kopien får originalens tilstand i hvert nøkkelbilde. `ids` er kartet fra
 * kopieringen.
 */
export function withCopiedElementStates<S extends KeyframedSlide>(slide: S, ids: ReadonlyMap<string, string>): S {
  if (!slide.keyframes) return slide
  return {
    ...slide,
    keyframes: slide.keyframes.map((keyframe) => {
      const copies = Object.entries(keyframe.elements ?? {}).flatMap(([id, state]) => {
        const copy = remapElementId(id, ids)
        return copy === id ? [] : [[copy, structuredClone(state)] as const]
      })
      return copies.length === 0 ? keyframe : { ...keyframe, elements: { ...keyframe.elements, ...Object.fromEntries(copies) } }
    }),
  }
}
