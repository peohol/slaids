/**
 * Tilstanden i et nøkkelbilde (§ 24.2 C).
 *
 * Rene funksjoner av sliden og nøkkelbildet, uten historikk: Hvert
 * nøkkelbilde kan leses alene.
 */

import type { Slide } from '../types'
import { canHaveKeyframes, slideElements, type KeyframedSlide, type SlideElement } from './elements'
import { stepsToKeyframes } from './fromSteps'
import { isOutsideSlide, offsetInPixels, offsetLimits, type ElementFrames, type Offset } from './offsets'
import type { ElementPose, ElementState, Keyframe, ResolvedElement, ResolvedPose, SlidePose } from './types'

const NO_KEYFRAMES: readonly Keyframe[] = Object.freeze([])

/** Trinn regnet om én gang per slideobjekt, så avspilleren får den samme listen hver gang. */
const convertedSteps = new WeakMap<Slide, readonly Keyframe[]>()

/**
 * Slidens nøkkelbilder, ellers nøkkelbildene presentasjonstrinnene tilsvarer,
 * ellers ingen. Den ene inngangen for avspiller og rendrer.
 */
export function slideKeyframes(slide: Slide): readonly Keyframe[] {
  if (!canHaveKeyframes(slide)) return NO_KEYFRAMES
  if (slide.keyframes) return slide.keyframes
  if (slide.kind !== 'content' || !slide.presentationSteps) return NO_KEYFRAMES
  let converted = convertedSteps.get(slide)
  if (!converted) {
    converted = stepsToKeyframes(slide)
    convertedSteps.set(slide, converted)
  }
  return converted
}

/** Antall nøkkelbilder. 0 for en slide uten. */
export function keyframeCount(slide: Slide): number {
  return slideKeyframes(slide).length
}

function elementPose(element: SlideElement, state: ElementState | undefined): ElementPose {
  return {
    opacity: state?.opacity ?? 1,
    x: state?.x ?? 0,
    y: state?.y ?? 0,
    align: state?.align === element.ordinaryAlign ? null : (state?.align ?? null),
    panel: state?.panel ?? 'up',
    written: state?.written ?? true,
  }
}

/** De egne verdiene til hvert element på sliden i dette nøkkelbildet. Ukjente id-er ses bort fra. */
export function poseOf(slide: KeyframedSlide, keyframe: Pick<Keyframe, 'elements'>): SlidePose {
  return new Map(slideElements(slide).map((element) => [element.id, elementPose(element, keyframe.elements?.[element.id])]))
}

/**
 * De egne verdiene i nøkkelbilde `index` (0 er det første), eller `null` på en
 * slide uten nøkkelbilder. En indeks utenfor sliden er det nærmeste som finnes.
 */
export function slidePoseAt(slide: Slide, index: number): SlidePose | null {
  const keyframes = slideKeyframes(slide)
  if (keyframes.length === 0 || !canHaveKeyframes(slide)) return null
  const at = Math.min(keyframes.length - 1, Math.max(0, Math.trunc(index) || 0))
  return poseOf(slide, keyframes[at])
}

const TOP: Offset & { opacity: number } = Object.freeze({ x: 0, y: 0, opacity: 1 })

/**
 * Det som tegnes: opasiteten ganget og forskyvningen lagt sammen nedover i
 * hierarkiet, og kantnavn og tall gjort om til hele px innenfor grensene.
 *
 * Den ene definisjonen av `hidden`: samlet opasitet er 0, rammen ligger helt
 * utenfor sliden, eller elementet er et tittelpanel som er nede, eller teksten
 * i det. `frames` er `elementFrames` for samme slide og tilstand.
 */
export function resolvePose(slide: KeyframedSlide, pose: SlidePose, frames: ElementFrames): ResolvedPose {
  const resolved = new Map<string, ResolvedElement>()
  const closed = new Set<string>()
  for (const { id, parentId } of slideElements(slide)) {
    const own = pose.get(id)
    const frame = frames.get(id)
    if (!own || !frame) continue
    const above = (parentId !== null && resolved.get(parentId)) || TOP
    const limits = offsetLimits(frame, above)
    const x = above.x + offsetInPixels(own.x, limits.x)
    const y = above.y + offsetInPixels(own.y, limits.y)
    const opacity = above.opacity * own.opacity
    if (own.panel === 'down' || (parentId !== null && closed.has(parentId))) closed.add(id)
    resolved.set(id, { opacity, x, y, hidden: opacity === 0 || closed.has(id) || isOutsideSlide(frame, { x, y }) })
  }
  return resolved
}
