/**
 * Sliden slik redigeringsflaten «Nøkkelbilder» ser den nå: nøkkelbildet som
 * redigeres, hierarkiet og tilstanden. Scenen, kontrollene, stien og «Alle
 * elementer» leser den herfra, og valget fra `useKeyframeWorkspace`.
 *
 * Sliden er den som vises, med utkastet fra en glidebryter som dras. Det som
 * endrer dokumentet, bruker `target`, som peker på det lagrede.
 */

import { useEffect, useMemo } from 'react'
import { canHaveKeyframes, slideElements, type KeyframedSlide, type SlideElement } from '../../../domain/keyframes/elements'
import { frameGeometry, type FrameGeometry } from '../../../domain/keyframes/offsets'
import { poseOf, slideKeyframes } from '../../../domain/keyframes/pose'
import type { Keyframe, SlidePose } from '../../../domain/keyframes/types'
import { findSlide } from '../../../domain/presentation'
import { useEditorStore, useShownPresentation } from '../../../state/store'
import { useSlideGeometryOptions, useSlideRender } from '../../slide/SlideRenderContext'
import type { KeyframeTarget } from './keyframeEdits'
import { keyframeSnapshot, useKeyframeWorkspace } from './keyframeWorkspaceStore'

export interface KeyframeEditing {
  slide: KeyframedSlide
  keyframes: readonly Keyframe[]
  /** Plassen til det valgte nøkkelbildet; 0 også når sliden ikke har noen. */
  index: number
  /** Det valgte, eller `null` når sliden ikke har noen nøkkelbilder. */
  keyframe: Keyframe | null
  /** Tilstanden i det valgte nøkkelbildet, ellers den ordinære utformingen. */
  pose: SlidePose
  elements: readonly SlideElement[]
  geometry: FrameGeometry
  target: KeyframeTarget
}

const NO_CHANGES = {}

/** `null` når gjeldende slide ikke kan ha nøkkelbilder. */
export function useKeyframeEditing(): KeyframeEditing | null {
  const slideId = useEditorStore((state) => state.currentSlideId)
  const shown = useShownPresentation()
  const slide = shown && slideId ? findSlide(shown, slideId) : null
  const { theme } = useSlideRender()
  const options = useSlideGeometryOptions()
  const keyframeId = useKeyframeWorkspace((state) => (state.slideId === slideId ? state.keyframeId : null))
  return useMemo(() => {
    if (!slide || !canHaveKeyframes(slide)) return null
    const keyframes = slideKeyframes(slide)
    const index = Math.max(0, keyframes.findIndex((keyframe) => keyframe.id === keyframeId))
    const keyframe = keyframes[index] ?? null
    return {
      slide,
      keyframes,
      index,
      keyframe,
      pose: poseOf(slide, keyframe ?? NO_CHANGES),
      elements: slideElements(slide, theme),
      geometry: frameGeometry(theme, options),
      target: { slideId: slide.id, keyframeId },
    }
  }, [slide, keyframeId, theme, options])
}

/**
 * Hold valget gyldig mot sliden slik den er lagret, også mens flaten er
 * foldet sammen. `slideId` er `null` når scenen viser en avledet side.
 */
export function useKeyframeSync(slideId: string | null): void {
  const theme = useEditorStore((state) => state.presentation?.theme ?? null)
  const slide = useEditorStore((state) => (state.presentation && slideId ? findSlide(state.presentation, slideId) : null))
  const snapshot = useMemo(() => (slide && theme ? keyframeSnapshot(slide, theme) : null), [slide, theme])
  useEffect(() => useKeyframeWorkspace.getState().sync(snapshot), [snapshot])
}
