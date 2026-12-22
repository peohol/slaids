/**
 * Målene av elementene på scenen (§ 24.2 E): hvor brede titler, faner og
 * tekster faktisk er tegnet, så omriss og treff følger det man ser.
 *
 * Målt på nytt når sliden eller nøkkelbildet endres, og når en skrift er
 * lastet. En tittellinje settes i størrelse et bilde etter at den er tegnet
 * (`titleFit.ts`), så hver måling gjentas rett etter. Målene står i den delte
 * butikken, for kontrollene regner med de samme rammene.
 */

import { useCallback, useLayoutEffect, type RefObject } from 'react'
import type { KeyframedSlide } from '../../../domain/keyframes/elements'
import type { MeasuredBoxes } from '../../../domain/keyframes/offsets'
import type { SlidePose } from '../../../domain/keyframes/types'
import { measureElements, sameMeasures } from '../../slide/poseMeasure'
import { useKeyframeWorkspace } from './keyframeWorkspaceStore'

const NOTHING: MeasuredBoxes = new Map()

/** Målene, og en funksjon som måler med en gang – brukt når et drag begynner. */
export function useMeasuredElements(
  rootRef: RefObject<HTMLElement | null>,
  slide: KeyframedSlide,
  pose: SlidePose,
): [MeasuredBoxes, () => MeasuredBoxes] {
  const measured = useKeyframeWorkspace((state) => state.measured)
  const measure = useCallback((): MeasuredBoxes => {
    if (!rootRef.current) return NOTHING
    const boxes = measureElements(rootRef.current)
    if (!sameMeasures(useKeyframeWorkspace.getState().measured, boxes)) useKeyframeWorkspace.setState({ measured: boxes })
    return boxes
  }, [rootRef])
  useLayoutEffect(() => {
    let frame = 0
    const settle = (): void => {
      measure()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(measure)
      })
    }
    settle()
    const { fonts } = document
    fonts?.addEventListener?.('loadingdone', settle)
    return () => {
      cancelAnimationFrame(frame)
      fonts?.removeEventListener?.('loadingdone', settle)
    }
  }, [slide, pose, measure])
  return [measured, measure]
}
