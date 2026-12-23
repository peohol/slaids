/**
 * Et drag med ett eller flere elementer på scenen (§ 24.2 J), som ren funksjon
 * av pekerpunktene: Shift-låsen (`axisLock.ts`), magneten og grensene
 * (`dragOffset.ts`) satt sammen.
 *
 * Alle elementene flyttes like langt, og hele utvalget fester seg når ett av
 * dem står på midten av sonen sin eller av sliden. Hvert element stanser ved
 * sin egen grense, akkurat helt utenfor sliden.
 */

import { computeSectionGeometry, computeSlideGeometry, TITLE_NODE_ID } from '../../../domain/geometry'
import { slideElements, type KeyframedSlide, type SlideElement } from '../../../domain/keyframes/elements'
import { levelOf, propertyOwner } from '../../../domain/keyframes/levels'
import {
  elementFrames,
  offsetInPixels,
  offsetLimits,
  type FrameGeometry,
  type MeasuredBoxes,
  type Offset,
  type OffsetLimits,
} from '../../../domain/keyframes/offsets'
import { resolvePose } from '../../../domain/keyframes/pose'
import type { ElementId, ElementValues, HorizontalEdge, SlidePose, VerticalEdge } from '../../../domain/keyframes/types'
import { NO_SHADOW } from '../../../domain/metrics'
import type { Rect } from '../../../domain/types'
import { moveAxisDrag, startAxisDrag, type AxisDrag, type DragAxis, type DragPoint } from './axisLock'
import { draggedOffset, slideMiddleStop, SLIDE_AREA, snapStop, snapStops, wakes } from './dragOffset'

export interface DraggedElement {
  id: ElementId
  /** Forskyvningen da draget startet: det som er lagret, og i piksler. */
  stored: { x: number | HorizontalEdge; y: number | VerticalEdge }
  px: Offset
  limits: OffsetLimits
  /** Bevegelsene som setter elementet på midten av sonen eller på den ordinære plassen. */
  stops: Record<DragAxis, readonly number[]>
  /** Bevegelsen som setter elementet på midten av sliden. */
  slideStop: Record<DragAxis, number>
  /** Sonen midtlinjene tegnes i, der den står nå. */
  zone: Rect
}

export interface StageDrag {
  elements: readonly DraggedElement[]
  /** Skjermpiksler per enhet på sliden. */
  scale: number
  pointer: AxisDrag
  awake: Readonly<Record<DragAxis, boolean>>
}

export const AXES = ['x', 'y'] as const satisfies readonly DragAxis[]

/**
 * Elementet et drag flytter når `id` er valgt: det selv, ellers det nærmeste
 * rundt det som kan forskyves. En tittel i et kort flytter kortet.
 */
export function movableElement(elements: readonly SlideElement[], id: ElementId): ElementId | null {
  const owner = propertyOwner(levelOf(elements, id), 'x')
  if (owner) return owner.id
  const parentId = elements.find((element) => element.id === id)?.parentId ?? null
  return parentId === null ? null : movableElement(elements, parentId)
}

/** Elementene et drag flytter. Ligger ett inni et annet, flyttes bare det ytterste. */
export function movableSelection(elements: readonly SlideElement[], selection: readonly ElementId[]): ElementId[] {
  const parents = new Map(elements.map(({ id, parentId }) => [id, parentId]))
  const ids = new Set(selection.map((id) => movableElement(elements, id)).filter((id) => id !== null))
  const inside = (id: ElementId): boolean => {
    const parentId = parents.get(id) ?? null
    return parentId !== null && (ids.has(parentId) || inside(parentId))
  }
  return [...ids].filter((id) => !inside(id))
}

const shifted = (rect: Rect, by: Offset): Rect => ({ ...rect, x: rect.x + by.x, y: rect.y + by.y })

/** Sonen til hvert element som er mindre enn sonen sin: titlene. Alt annet fyller den. */
function titleZone(slide: KeyframedSlide, geometry: FrameGeometry, element: SlideElement): Rect | null {
  if (slide.kind === 'section') return computeSectionGeometry(geometry.section).areaRect
  return element.id === TITLE_NODE_ID ? (computeSlideGeometry(slide, geometry.options).titleRect ?? null) : null
}

/** Grunnlaget for å dra `ids` fra der nøkkelbildet setter dem. */
export function startStageDrag(
  { slide, geometry, pose, measured }: { slide: KeyframedSlide; geometry: FrameGeometry; pose: SlidePose; measured?: MeasuredBoxes },
  ids: readonly ElementId[],
  point: DragPoint,
  scale: number,
): StageDrag {
  const frames = elementFrames(slide, geometry, pose, measured)
  const boxes = elementFrames(slide, { ...geometry, shadow: NO_SHADOW }, pose, measured)
  const resolved = resolvePose(slide, pose, frames)
  const byId = new Map(slideElements(slide).map((element) => [element.id, element]))
  const elements = ids.flatMap((id): DraggedElement[] => {
    const element = byId.get(id)
    const stored = pose.get(id)
    if (!element || !stored) return []
    const above = resolved.get(element.parentId ?? '') ?? { x: 0, y: 0 }
    const limits = offsetLimits(frames.get(id)!, above)
    const px = { x: offsetInPixels(stored.x, limits.x), y: offsetInPixels(stored.y, limits.y) }
    const box = boxes.get(id)!
    const zone = titleZone(slide, geometry, element) ?? box
    return [
      {
        id,
        stored: { x: stored.x, y: stored.y },
        px,
        limits,
        stops: { x: snapStops('x', px.x, box, zone), y: snapStops('y', px.y, box, zone) },
        slideStop: { x: slideMiddleStop('x', px.x, box, above.x), y: slideMiddleStop('y', px.y, box, above.y) },
        zone: shifted(zone, above),
      },
    ]
  })
  return { elements, scale, pointer: startAxisDrag(point), awake: { x: false, y: false } }
}

/**
 * Ett trykk på en piltast i feltet for `axis`, som et drag på `delta` px: hvert
 * element går fra der det selv står, også når de står ved den samme kanten med
 * hver sin grense. Bare det som endres, er med, så et trykk utover fra en kant
 * gir ingenting.
 */
export function steppedOffsets(
  input: Parameters<typeof startStageDrag>[0],
  ids: readonly ElementId[],
  axis: DragAxis,
  delta: number,
): Record<ElementId, Pick<ElementValues, 'x' | 'y'>> {
  const { elements } = startStageDrag(input, ids, { x: 0, y: 0, at: 0 }, 1)
  return Object.fromEntries(
    elements.flatMap(({ id, stored, px, limits }) => {
      const to = draggedOffset(axis, { stored: stored[axis], px: px[axis] }, delta, limits[axis])
      return to === stored[axis] ? [] : [[id, { [axis]: to }]]
    }),
  )
}

export function moveStageDrag(drag: StageDrag, point: DragPoint, locked: boolean): StageDrag {
  const pointer = moveAxisDrag(drag.pointer, point, locked)
  const awake = {
    x: drag.awake.x || wakes(pointer.dx, drag.scale),
    y: drag.awake.y || wakes(pointer.dy, drag.scale),
  }
  return { ...drag, pointer, awake }
}

/** Et element der det er kommet i draget. */
export interface DraggedTo {
  id: ElementId
  /** Det som lagres når draget slippes her. */
  values: Required<Pick<ElementValues, 'x' | 'y'>>
  /** Forskyvningen i piksler. */
  px: Offset
  /** Avstanden fra der nøkkelbildet setter det. */
  live: Offset
  /** Midtlinjene elementet står på, og området hver av dem går gjennom: sliden eller sonen. */
  middles: readonly { axis: DragAxis; area: Rect }[]
}

export function draggedTo({ elements, scale, pointer, awake }: StageDrag): DraggedTo[] {
  const travel = (axis: DragAxis): number => {
    const moved = axis === 'x' ? pointer.dx : pointer.dy
    // Et element som er forankret ved en kant, holdes der til draget går tydelig bort fra den.
    const stops = elements.flatMap(({ stops, slideStop, stored }) => [
      ...(typeof stored[axis] === 'string' ? [0] : []),
      ...stops[axis],
      slideStop[axis],
    ])
    return snapStop(moved, stops, scale, awake[axis]) ?? moved
  }
  const delta = { x: travel('x'), y: travel('y') }
  return elements.map(({ id, stored, px, limits, stops, slideStop, zone }) => {
    const values = {
      x: draggedOffset('x', { stored: stored.x, px: px.x }, delta.x, limits.x),
      y: draggedOffset('y', { stored: stored.y, px: px.y }, delta.y, limits.y),
    }
    const at = { x: offsetInPixels(values.x, limits.x), y: offsetInPixels(values.y, limits.y) }
    const live = { x: at.x - px.x, y: at.y - px.y }
    // Faller midtlinjene sammen, gjelder slidens: den går også gjennom hele sonen.
    const middles = AXES.flatMap((axis) => {
      if (live[axis] === slideStop[axis]) return [{ axis, area: SLIDE_AREA }]
      return stops[axis].includes(live[axis]) ? [{ axis, area: zone }] : []
    })
    return { id, values, px: at, live, middles }
  })
}
