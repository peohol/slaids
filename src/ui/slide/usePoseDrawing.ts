/**
 * Tegningen av en slide i et nøkkelbilde (§ 24.2 H).
 *
 * `SlideView` og inndelingssiden kaller `usePoseDrawing` én gang per side. Den
 * regner ut hva hvert element er samlet, spiller bevegelsen inn dit, og gir
 * komponentene inni attributtene og stilen sin gjennom `PoseDrawingContext`.
 * Uten nøkkelbilde er alt `null`, og hver komponent tegner nøyaktig som før.
 */

import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { canHaveKeyframes, slideElements } from '../../domain/keyframes/elements'
import { elementFrames, frameGeometry, type MeasuredBoxes } from '../../domain/keyframes/offsets'
import { resolvePose, slideKeyframes } from '../../domain/keyframes/pose'
import type { ElementId, ResolvedPose, SlidePose } from '../../domain/keyframes/types'
import { TITLE_NODE_ID } from '../../domain/geometry'
import { titleAlign } from '../../domain/richdoc'
import type { Slide } from '../../domain/types'
import { POSE_BOX_CLASS, elementAttributes, poseBoxStyle, poseBoxes, type ElementAttributes } from './elementPose'
import { measureElements, measureTitleText, sameMeasures } from './poseMeasure'
import { PoseMotionLayer, poseBefore } from './poseMotion'
import { slideTitleShapes, type TitleShapes } from './slideTitleShape'
import { usePagePose, useSlideGeometryOptions, useSlideRender } from './SlideRenderContext'

export interface PoseDrawing {
  /** De egne verdiene til hvert element. */
  pose: SlidePose
  resolved: ResolvedPose
  /** Om noe nøkkelbilde på sliden gir slidetittelen en annen justering. */
  titleRealigned: boolean
  /** Boksen til et innhold eller en tittellinje, eller `null` når den ikke er et element. */
  box: (id: ElementId | undefined) => { className: string; attributes: ElementAttributes; style: CSSProperties } | null
  /** Attributtene til en del inni en boks. */
  part: (id: ElementId) => ElementAttributes
}

const PoseDrawingContext = createContext<PoseDrawing | null>(null)

export const PoseDrawingProvider = PoseDrawingContext.Provider

/** Nøkkelbildet det tegnes i her, eller `null`. */
export function usePoseContext(): PoseDrawing | null {
  return useContext(PoseDrawingContext)
}

/** Om innholdet er skjult for publikum i nøkkelbildet det tegnes i. */
export function useElementHidden(id: ElementId): boolean {
  return useContext(PoseDrawingContext)?.resolved.get(id)?.hidden === true
}

const NONE: ReadonlySet<ElementId> = new Set()

/**
 * Titlene som er forskjøvet i en av tilstandene. Bare de trenger å måles for å
 * tegnes riktig: rammene til alt annet som kan forskyves, kommer fra geometrien.
 */
function shiftedTitles(slide: Slide, poses: readonly (SlidePose | null)[]): ReadonlySet<ElementId> {
  if (poses.every((pose) => pose === null)) return NONE
  return new Set(
    slideElements(slide)
      .filter(({ kind }) => kind === 'title' || kind === 'section-title' || kind === 'section-subtitle')
      .filter(({ id }) =>
        poses.some((pose) => {
          const own = pose?.get(id)
          return own !== undefined && (own.x !== 0 || own.y !== 0)
        }),
      )
      .map(({ id }) => id),
  )
}

/**
 * Boksene til titlene i `ids`. Slidetittelens er bare så bred som teksten og
 * uten plass, så den er den samme i hver justering; `withTitleAt` setter den
 * der justeringen har den.
 */
function measureTitles(root: HTMLElement, ids: ReadonlySet<ElementId>): MeasuredBoxes {
  const boxes = new Map(measureElements(root, ids))
  const title = boxes.get(TITLE_NODE_ID)
  if (title) boxes.set(TITLE_NODE_ID, { ...title, x: 0, width: measureTitleText(root) })
  return boxes
}

/** Målene med slidetittelen der den står i tilstanden `pose`. */
function withTitleAt(boxes: MeasuredBoxes, slide: Slide, pose: SlidePose, shapes: TitleShapes | null): MeasuredBoxes {
  const text = boxes.get(TITLE_NODE_ID)
  if (!text || !shapes || slide.kind !== 'content' || !slide.title) return boxes
  const { left, width } = shapes(pose.get(TITLE_NODE_ID)?.align ?? titleAlign(slide.title), text.width)
  return new Map(boxes).set(TITLE_NODE_ID, { ...text, x: left, width })
}

/** Mål titlene i `ids` på nytt når noe de avhenger av, endres. Aldri uten forskjøvne titler. */
function useMeasuredTitles(slide: Slide, ids: ReadonlySet<ElementId>, rootRef: RefObject<HTMLElement | null>): MeasuredBoxes | undefined {
  const { theme, numbering, authorYearLabels } = useSlideRender()
  const [measured, setMeasured] = useState<{ slide: Slide; boxes: MeasuredBoxes } | null>(null)
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root || ids.size === 0) return
    const measure = (): void => {
      const boxes = measureTitles(root, ids)
      setMeasured((current) => (current?.slide === slide && sameMeasures(current.boxes, boxes) ? current : { slide, boxes }))
    }
    measure()
    // En skrift som kommer, endrer bredden. Linjen settes i størrelse en
    // bildeframe etter (`titleFit.ts`), og denne målingen kommer rett bak.
    let frame = 0
    const schedule = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const { fonts } = document
    fonts?.addEventListener?.('loadingdone', schedule)
    return () => {
      cancelAnimationFrame(frame)
      fonts?.removeEventListener?.('loadingdone', schedule)
    }
  }, [slide, ids, rootRef, theme, numbering, authorYearLabels])
  return ids.size > 0 && measured?.slide === slide ? measured.boxes : undefined
}

export function usePoseDrawing(slide: Slide, rootRef: RefObject<HTMLElement | null>): PoseDrawing | null {
  const page = usePagePose()
  const { theme } = useSlideRender()
  const options = useSlideGeometryOptions()
  const keyframed = page && canHaveKeyframes(slide) ? slide : null
  const pose = keyframed && page ? page.pose : null
  const motion = keyframed && page ? page.motion : null
  const before = useMemo(() => (pose && motion && motion.tracks.length > 0 ? poseBefore(pose, motion) : null), [pose, motion])

  const titles = useMemo(() => shiftedTitles(slide, [pose, before]), [slide, pose, before])
  const measured = useMeasuredTitles(slide, titles, rootRef)
  const titleShapes = useMemo(() => (keyframed?.kind === 'content' ? slideTitleShapes(keyframed, options) : null), [keyframed, options])
  const titleRealigned = useMemo(
    () => keyframed !== null && slideKeyframes(keyframed).some(({ elements }) => elements?.[TITLE_NODE_ID]?.align !== undefined),
    [keyframed],
  )
  const resolve = useMemo(() => {
    if (!keyframed) return null
    const geometry = frameGeometry(theme, options)
    return (state: SlidePose) => {
      const boxes = measured && withTitleAt(measured, keyframed, state, titleShapes)
      return resolvePose(keyframed, state, elementFrames(keyframed, geometry, state, boxes))
    }
  }, [keyframed, theme, options, measured, titleShapes])
  const to = useMemo(() => (resolve && pose ? resolve(pose) : null), [resolve, pose])
  const from = useMemo(() => (resolve && before ? resolve(before) : null), [resolve, before])

  const layer = useRef<PoseMotionLayer | null>(null)
  useLayoutEffect(() => {
    if (!keyframed || !pose || !motion || !from || !to || !rootRef.current) {
      layer.current?.stop()
      return
    }
    layer.current ??= new PoseMotionLayer(rootRef.current)
    layer.current.play({ slide: keyframed, pose, motion, from, to, titleShapes })
  }, [keyframed, pose, motion, from, to, titleShapes, rootRef])
  useLayoutEffect(
    () => () => {
      layer.current?.stop()
      layer.current = null
    },
    [],
  )

  return useMemo((): PoseDrawing | null => {
    if (!keyframed || !pose || !to) return null
    const boxes = poseBoxes(keyframed)
    return {
      pose,
      resolved: to,
      titleRealigned,
      box: (id) => {
        const box = id === undefined ? undefined : boxes.get(id)
        return box ? { className: POSE_BOX_CLASS, attributes: elementAttributes(box.id, pose, to), style: poseBoxStyle(box, pose, to) } : null
      },
      part: (id) => elementAttributes(id, pose, to),
    }
  }, [keyframed, pose, to, titleRealigned])
}
