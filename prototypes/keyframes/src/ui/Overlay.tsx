/** Markeringene over sliden: valg, omriss av det som er skjult, og hjelp under flytting. */

import type { CSSProperties } from 'react'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../../../src/domain/constants'
import type { Rect } from '../../../../src/domain/types'
import type { Axis } from '../model/axisLock'
import type { ElementTree } from '../model/elements'
import { usePrototype } from '../store'
import type { Frames } from './hit'

export interface DragView {
  id: string
  x: number
  y: number
  axis: Axis | null
  /** Linjene det som dras, har festet seg til akkurat nå. */
  middles: readonly MiddleLine[]
}

/** `along` er retningen elementet er midtstilt i; linjen går på tvers av den. */
export interface MiddleLine {
  id: string
  along: Axis
  zone: Rect
}

const isOutside = (rect: Rect): boolean =>
  rect.x + rect.width <= 1 || rect.x >= SLIDE_WIDTH - 1 || rect.y + rect.height <= 1 || rect.y >= SLIDE_HEIGHT - 1

export function Overlay({
  tree,
  rects,
  homes,
  scale,
  shown,
  selection,
  hover,
  drag,
}: {
  tree: ElementTree
  rects: Frames
  /** Der elementene ellers står, for dem som ligger utenfor sliden. */
  homes: Frames
  scale: number
  shown: (id: string) => boolean
  selection: readonly string[]
  hover: string | null
  drag: DragView | null
}) {
  const place = (rect: Rect) => ({ left: rect.x * scale, top: rect.y * scale, width: rect.width * scale, height: rect.height * scale })
  const objects = [...tree.values()].filter((element) => element.kind !== 'group' && (!element.parent || tree.get(element.parent)?.kind === 'group'))
  const outside = objects.filter(({ id }) => rects.has(id) && homes.has(id) && isOutside(rects.get(id)!))
  const lead = drag ? rects.get(drag.id) : undefined
  return (
    <div className="kf-overlay">
      {objects.map(({ id }) => {
        const rect = rects.get(id)
        if (!rect || shown(id) || isOutside(rect)) return null
        return <div key={id} className="kf-ghost" style={place(rect)} />
      })}
      {outside.map(({ id }) => (
        <div key={id} className="kf-ghost kf-ghost--home" style={place(homes.get(id)!)} />
      ))}
      {SIDES.map((side) => {
        const marks = outside.filter(({ id }) => sideOf(rects.get(id)!) === side)
        return marks.length > 0 && <OutsideMarks key={side} side={side} marks={marks} at={marksPlace(side, marks.map(({ id }) => rects.get(id)!), scale)} />
      })}
      {hover && !selection.includes(hover) && rects.has(hover) && (
        <div className="kf-hover" style={place(rects.get(hover)!)}>
          <span className="kf-tag">{tree.get(hover)?.label}</span>
        </div>
      )}
      {selection.map((id, order) => {
        const rect = rects.get(id)
        if (!rect) return null
        return (
          <div key={id} className="kf-selected" data-testid="selected-outline" style={place(rect)}>
            {selection.length > 1 && <span className="kf-order">{order + 1}</span>}
          </div>
        )
      })}
      {drag?.middles.map(({ id, along, zone }) => (
        <div
          key={`${id}-${along}`}
          className="kf-middle"
          data-along={along}
          data-testid="middle-line"
          style={middlePlace(along, zone, rects.get(id) ?? zone, scale)}
        />
      ))}
      {drag?.axis && lead && (
        <div
          className="kf-axis"
          data-axis={drag.axis}
          style={drag.axis === 'x' ? { top: (lead.y + lead.height / 2) * scale } : { left: (lead.x + lead.width / 2) * scale }}
        />
      )}
      {drag && lead && (
        <div className="kf-coordinates" style={tagPlace(lead, scale)}>
          X {drag.x} · Y {drag.y}
        </div>
      )}
    </div>
  )
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/** Linjen går gjennom midten av elementet, langs hele sonen, og helt fram til elementet når det står lenger ut. */
function middlePlace(along: Axis, zone: Rect, rect: Rect, scale: number): CSSProperties {
  const span = (start: 'x' | 'y', size: 'width' | 'height') => {
    const from = Math.min(zone[start], rect[start])
    return { from: from * scale, length: (Math.max(zone[start] + zone[size], rect[start] + rect[size]) - from) * scale }
  }
  if (along === 'x') {
    const { from, length } = span('y', 'height')
    return { left: (rect.x + rect.width / 2) * scale, top: from, height: length }
  }
  const { from, length } = span('x', 'width')
  return { top: (rect.y + rect.height / 2) * scale, left: from, width: length }
}

function tagPlace(rect: Rect, scale: number) {
  return {
    left: clamp((rect.x + rect.width / 2) * scale, 60, SLIDE_WIDTH * scale - 60),
    top: clamp(rect.y * scale - 30, 6, SLIDE_HEIGHT * scale - 30),
  }
}

const SIDES = ['left', 'right', 'top', 'bottom'] as const
type Side = (typeof SIDES)[number]

const sideOf = (rect: Rect): Side =>
  rect.x + rect.width <= 1 ? 'left' : rect.x >= SLIDE_WIDTH - 1 ? 'right' : rect.y + rect.height <= 1 ? 'top' : 'bottom'

/** Midt ut for det merkene viser til, så de peker på rett sted langs kanten. */
function marksPlace(side: Side, rects: readonly Rect[], scale: number): CSSProperties {
  const upright = side === 'left' || side === 'right'
  const middle = (rect: Rect): number => (upright ? rect.y + rect.height / 2 : rect.x + rect.width / 2)
  const size = (upright ? SLIDE_HEIGHT : SLIDE_WIDTH) * scale
  const room = upright ? 16 * rects.length : 90 * rects.length
  const at = clamp((rects.reduce((sum, rect) => sum + middle(rect), 0) / rects.length) * scale, Math.min(room, size / 2), Math.max(size - room, size / 2))
  return upright ? { top: at } : { left: at }
}

/** Merkene ved en kant: her ute ligger dette. Et trykk velger det. */
function OutsideMarks({ side, marks, at }: { side: Side; marks: readonly { id: string; label: string }[]; at: CSSProperties }) {
  const select = usePrototype((state) => state.select)
  const toggle = usePrototype((state) => state.toggle)
  return (
    <div className="kf-outside" data-side={side} style={at}>
      {marks.map(({ id, label }) => (
        <button key={id} type="button" title={`${label} ligger utenfor sliden`} onClick={(event) => (event.shiftKey ? toggle(id) : select([id]))}>
          {label}
        </button>
      ))}
    </div>
  )
}
