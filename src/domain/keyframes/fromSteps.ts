/**
 * Presentasjonstrinn (§ 24.1) som nøkkelbilder (§ 24.2 L).
 *
 * Utgangstilstanden blir det første nøkkelbildet og hvert trinn ett til, med
 * tilstanden `stepStateAt` gir. Deterministisk: Samme slide gir samme id-er og
 * samme verdier hver gang.
 */

import { stepCount, stepStateAt, stepTiming } from '../presentationSteps'
import type { ContentSlide } from '../types'
import { keyframeOf, storedElementState, storedEntry } from './model'
import type { ElementId, ElementState, Keyframe } from './types'

/** Den vanligste varigheten, og den lengste av dem ved likt antall. */
function commonDuration(durations: Iterable<number>): number | undefined {
  const counts = new Map<number, number>()
  for (const duration of durations) counts.set(duration, (counts.get(duration) ?? 0) + 1)
  return [...counts].sort(([a, countA], [b, countB]) => countB - countA || b - a)[0]?.[0]
}

/** Nøkkelbildene trinnene på sliden tilsvarer. Tom uten trinn. */
export function stepsToKeyframes(slide: ContentSlide): Keyframe[] {
  const count = stepCount(slide)
  if (count === 0) return []
  return Array.from({ length: count + 1 }, (_, index) => {
    const timing = index === 0 ? new Map<string, number>() : stepTiming(slide, index - 1, index)
    const durationMs = commonDuration(timing.values())
    const elements: Record<ElementId, ElementState> = {}
    for (const [id, { opacity }] of stepStateAt(slide, index)) {
      const own = timing.get(id)
      const motion = own === undefined || own === durationMs ? undefined : { durationMs: own }
      const state = storedElementState({ opacity, motion }, null)
      if (state) elements[id] = state
    }
    const id = index === 0 ? `${slide.id}#start` : slide.presentationSteps!.steps[index - 1].id
    return keyframeOf(id, storedEntry({ durationMs }), elements)
  })
}
