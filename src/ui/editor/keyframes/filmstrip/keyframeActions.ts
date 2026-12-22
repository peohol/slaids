/**
 * Det filmstripen gjør med nøkkelbildene (§ 24.2 J): hver operasjon er én
 * kommando og ett angresteg, og velger nøkkelbildet den handlet om. Hva som
 * velges når det valgte slettes, avgjør `keyframeWorkspaceStore`.
 */

import { deleteKeyframe, duplicateKeyframe, insertKeyframe, moveKeyframe, setKeyframes } from '../../../../domain/commands/keyframes'
import { newKeyframeId } from '../../../../domain/ids'
import { useEditorStore } from '../../../../state/store'
import { useKeyframeWorkspace } from '../keyframeWorkspaceStore'

const run: ReturnType<typeof useEditorStore.getState>['run'] = (label, command) => useEditorStore.getState().run(label, command)
const select = (keyframeId: string): void => useKeyframeWorkspace.getState().selectKeyframe(keyframeId)

/** Et nytt nøkkelbilde etter `after`, eller før det første med `null`. Utelatt: sist. */
export function insertAfter(slideId: string, after?: string | null): void {
  const id = newKeyframeId()
  if (run('insert-keyframe', (current) => insertKeyframe(current, { slideId, after, id }))) select(id)
}

export function duplicate(slideId: string, keyframeId: string): void {
  const id = newKeyframeId()
  if (run('duplicate-keyframe', (current) => duplicateKeyframe(current, { slideId, keyframeId, id }))) select(id)
}

export function moveTo(slideId: string, keyframeId: string, index: number): void {
  if (run('move-keyframe', (current) => moveKeyframe(current, { slideId, keyframeId, index }))) select(keyframeId)
}

export function remove(slideId: string, keyframeId: string): boolean {
  return run('delete-keyframe', (current) => deleteKeyframe(current, { slideId, keyframeId }))
}

export function removeAll(slideId: string): void {
  run('delete-all-keyframes', (current) => setKeyframes(current, { slideId, keyframes: [] }))
}
