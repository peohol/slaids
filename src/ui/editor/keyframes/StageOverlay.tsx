/**
 * Markeringene over sliden mens et nøkkelbilde redigeres (§ 24.2 J): det
 * valgte, omriss av det publikum ikke ser, og hjelp under et drag.
 *
 * Alt er regnet i skjermpiksler, så strekene er like tynne i alle størrelser.
 * Bare merkene ved slidekanten tar imot trykk; resten slipper dem gjennom til
 * scenen under.
 */

import type { CSSProperties } from 'react'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../../domain/constants'
import { isOutsideSlide, type Offset } from '../../../domain/keyframes/offsets'
import type { ElementId } from '../../../domain/keyframes/types'
import type { Rect } from '../../../domain/types'
import type { DragAxis } from './axisLock'
import { isObject, type HitTarget } from './hitTest'
import type { DraggedTo } from './stageDrag'

export interface DragView {
  to: readonly DraggedTo[]
  /** Aksen Shift holder draget på. */
  axis: DragAxis | null
}

interface OverlayProps {
  targets: readonly HitTarget[]
  /** Skjermpiksler per enhet på sliden. */
  scale: number
  selection: readonly ElementId[]
  hover: ElementId | null
  drag: DragView | null
  onChoose: (id: ElementId, add: boolean) => void
}

const HERE: Offset = { x: 0, y: 0 }

export function StageOverlay({ targets, scale, selection, hover, drag, onChoose }: OverlayProps) {
  const byId = new Map(targets.map((target) => [target.id, target]))
  const place = ({ x, y, width, height }: Rect): CSSProperties => ({
    left: x * scale,
    top: y * scale,
    width: width * scale,
    height: height * scale,
  })
  /** Boksen der den er i draget: alt inni det som dras, følger med. */
  const boxOf = (target: HitTarget): Rect => {
    for (let at: HitTarget | undefined = target; at; at = byId.get(at.parentId ?? '')) {
      const moved = drag?.to.find(({ id }) => id === at!.id)
      if (moved) return { ...target.box, x: target.box.x + moved.live.x, y: target.box.y + moved.live.y }
    }
    return target.box
  }
  const objects = targets.filter((target) => isObject(target, byId))
  const outside = objects.filter((target) => isOutsideSlide(target.box, HERE))
  const hovered = hover !== null && !selection.includes(hover) ? byId.get(hover) : undefined
  const lead = drag?.to[0]
  const leadBox = lead && boxOf(byId.get(lead.id)!)

  return (
    <div className="kf-overlay" style={{ width: SLIDE_WIDTH * scale, height: SLIDE_HEIGHT * scale, transform: `scale(${1 / scale})` }}>
      {objects.map((target) =>
        target.hidden && !outside.includes(target) ? <div key={target.id} className="kf-ghost" data-testid="keyframe-ghost" data-target={target.id} style={place(boxOf(target))} /> : null,
      )}
      {outside.map((target) => (
        <div key={target.id} className="kf-ghost kf-ghost--home" style={place(target.home)} />
      ))}
      {!drag &&
        SIDES.map((side) => {
          const marks = outside.filter(({ box }) => sideOf(box) === side)
          return marks.length > 0 && <OutsideMarks key={side} side={side} marks={marks} scale={scale} onChoose={onChoose} />
        })}
      {hovered && !drag && (
        <div className="kf-hover" style={place(hovered.box)}>
          <span className="kf-tag">{hovered.name}</span>
        </div>
      )}
      {selection.map((id, order) => {
        const target = byId.get(id)
        return (
          target && (
            <div key={id} className="kf-selected" data-testid="keyframe-selected" data-target={id} style={place(boxOf(target))}>
              {selection.length > 1 && <span className="kf-order">{order + 1}</span>}
            </div>
          )
        )
      })}
      {drag?.to.flatMap(({ id, middles }) =>
        middles.map(({ axis, area }) => (
          <div
            key={`${id}-${axis}`}
            className="kf-middle"
            data-axis={axis}
            data-testid="keyframe-middle"
            style={middlePlace(axis, area, boxOf(byId.get(id)!), scale)}
          />
        )),
      )}
      {drag?.axis && leadBox && (
        <div
          className="kf-axis"
          data-axis={drag.axis}
          style={drag.axis === 'x' ? { top: (leadBox.y + leadBox.height / 2) * scale } : { left: (leadBox.x + leadBox.width / 2) * scale }}
        />
      )}
      {lead && leadBox && (
        <div className="kf-coordinates" data-testid="keyframe-coordinates" style={coordinatesPlace(leadBox, scale)}>
          X {lead.px.x} · Y {lead.px.y}
        </div>
      )}
    </div>
  )
}

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max))

/**
 * Midtlinjen elementet har festet seg til langs `axis`, på tvers av den. Den
 * går gjennom midten av elementet og hele området den er midten av (sonen eller
 * sliden), og helt fram til elementet når det står utenfor det den andre veien.
 */
function middlePlace(axis: DragAxis, area: Rect, box: Rect, scale: number): CSSProperties {
  const span = (start: 'x' | 'y', size: 'width' | 'height') => {
    const from = Math.min(area[start], box[start])
    return { from: from * scale, length: (Math.max(area[start] + area[size], box[start] + box[size]) - from) * scale }
  }
  if (axis === 'x') {
    const { from, length } = span('y', 'height')
    return { left: (box.x + box.width / 2) * scale, top: from, height: length }
  }
  const { from, length } = span('x', 'width')
  return { top: (box.y + box.height / 2) * scale, left: from, width: length }
}

/** Plassen tallene trenger på hver side av midten, og over elementet, i skjermpiksler. */
const COORDINATES = { half: 60, above: 30, margin: 6 }

function coordinatesPlace(box: Rect, scale: number): CSSProperties {
  return {
    left: clamp((box.x + box.width / 2) * scale, COORDINATES.half, SLIDE_WIDTH * scale - COORDINATES.half),
    top: clamp(box.y * scale - COORDINATES.above, COORDINATES.margin, SLIDE_HEIGHT * scale - COORDINATES.above),
  }
}

/* ------------------------------------------------------------------ *
 * Det som ligger utenfor sliden
 * ------------------------------------------------------------------ */

const SIDES = ['left', 'right', 'top', 'bottom'] as const
type Side = (typeof SIDES)[number]

function sideOf({ x, y, width, height }: Rect): Side {
  if (x + width <= 1) return 'left'
  if (x >= SLIDE_WIDTH - 1) return 'right'
  return y + height <= 1 ? 'top' : 'bottom'
}

/** Omtrent halve plassen ett merke tar langs kanten, i skjermpiksler. */
const MARK_HALF = { upright: 16, lying: 90 }

/** Merkene ved en kant: her ute ligger dette. Et trykk velger det. */
function OutsideMarks({
  side,
  marks,
  scale,
  onChoose,
}: {
  side: Side
  marks: readonly HitTarget[]
  scale: number
  onChoose: OverlayProps['onChoose']
}) {
  // Midt ut for det merkene viser til, så de peker på rett sted langs kanten.
  const upright = side === 'left' || side === 'right'
  const middle = ({ x, y, width, height }: Rect): number => (upright ? y + height / 2 : x + width / 2)
  const length = (upright ? SLIDE_HEIGHT : SLIDE_WIDTH) * scale
  const room = Math.min(length / 2, marks.length * (upright ? MARK_HALF.upright : MARK_HALF.lying))
  const at = clamp((marks.reduce((sum, { box }) => sum + middle(box), 0) / marks.length) * scale, room, length - room)
  return (
    <div className="kf-outside" data-side={side} style={upright ? { top: at } : { left: at }}>
      {marks.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          title={`${name} ligger utenfor sliden`}
          data-testid="keyframe-outside"
          data-target={id}
          onClick={(event) => onChoose(id, event.shiftKey)}
        >
          {name}
        </button>
      ))}
    </div>
  )
}
