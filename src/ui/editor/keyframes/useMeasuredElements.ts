/**
 * Målene av elementene på scenen (§ 24.2 E): hvor brede titler, faner og
 * tekster faktisk er tegnet, så omriss og treff følger det man ser.
 *
 * Målt på nytt når sliden eller nøkkelbildet endres, og når en skrift er
 * lastet. En tittellinje settes i størrelse et bilde etter at den er tegnet
 * (`titleFit.ts`), så hver måling gjentas rett etter.
 */

import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'
import type { KeyframedSlide } from '../../../domain/keyframes/elements'
import type { MeasuredBoxes } from '../../../domain/keyframes/offsets'
import type { SlidePose } from '../../../domain/keyframes/types'
import { measureElements, sameMeasures } from '../../slide/poseMeasure'

const NOTHING: MeasuredBoxes = new Map()

/** Målene, og en funksjon som måler med en gang – brukt når et drag begynner. */
export function useMeasuredElements(
  rootRef: RefObject<HTMLElement | null>,
  slide: KeyframedSlide,
  pose: SlidePose,
): [MeasuredBoxes, () => MeasuredBoxes] {
  const [measured, setMeasured] = useState(NOTHING)
  const measure = useCallback((): MeasuredBoxes => {
    if (!rootRef.current) return NOTHING
    const boxes = measureElements(rootRef.current)
    setMeasured((current) => (sameMeasures(current, boxes) ? current : boxes))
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
