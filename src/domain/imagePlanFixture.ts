/** Bare for tester: skriv en hel bildeplan på én gang. */

import { updateImagePlan, type PlannedImageChange } from './commands/imagePlan'
import type { StructuralOptions } from './commands/types'
import type { Result } from './result'
import type { Presentation } from './types'

/** En oppføring slik en ny må se ut: en sone og alle fire tekstfeltene. */
export type NewPlannedImage = PlannedImageChange &
  Required<Pick<PlannedImageChange, 'slideId' | 'nodeId' | 'subject' | 'composition' | 'requirements' | 'avoid'>>

/** Planen blir nøyaktig disse oppføringene: det den hadde fra før, tas ut. */
export function setImagePlan(
  presentation: Presentation,
  entries: readonly NewPlannedImage[],
  options?: StructuralOptions,
): Result<Presentation> {
  const removeIds = (presentation.imagePlan ?? []).map((entry) => entry.id)
  return updateImagePlan(presentation, { changes: entries, removeIds }, options)
}
