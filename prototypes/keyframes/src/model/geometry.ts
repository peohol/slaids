/** Fra nøkkelbildets data til tallene som tegnes, med grensene for forskyvning. */

import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../../../src/domain/constants'
import type { Rect } from '../../../../src/domain/types'
import type { ElementTree } from './elements'
import { stateOf } from './keyframes'
import type { Align, Edge, ElementState, Keyframe } from './types'

/** Ett elements egen tilstand, ferdig regnet. */
export interface Visual {
  opacity: number
  /** Elementets egen forskyvning, uten den fra nivåene rundt. */
  x: number
  y: number
  align: Align | null
  /** 0 = oppe, 1 = trukket helt ned. */
  down: number
  /** 0 = uskrevet, 1 = skrevet. */
  written: number
}

export type Visuals = ReadonlyMap<string, Visual>
/** Den ordinære rammen til et element, for en gitt justering. */
export type FrameOf = (id: string, align: Align | null) => Rect | null

export interface Offset {
  x: number
  y: number
}

export interface OffsetLimits {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** Yttergrensene for elementets egen forskyvning når nivåene rundt alt er flyttet `outer`. */
export function offsetLimits(frame: Rect, outer: Offset): OffsetLimits {
  return {
    minX: -(frame.x + frame.width) - outer.x,
    maxX: SLIDE_WIDTH - frame.x - outer.x,
    minY: -(frame.y + frame.height) - outer.y,
    maxY: SLIDE_HEIGHT - frame.y - outer.y,
  }
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

export function clampOffset(offset: Offset, limits: OffsetLimits): Offset {
  return { x: clamp(offset.x, limits.minX, limits.maxX), y: clamp(offset.y, limits.minY, limits.maxY) }
}

const EDGE_OFFSET: Record<Edge, (limits: OffsetLimits) => Partial<Offset>> = {
  left: (limits) => ({ x: limits.minX }),
  right: (limits) => ({ x: limits.maxX }),
  top: (limits) => ({ y: limits.minY }),
  bottom: (limits) => ({ y: limits.maxY }),
}

export function resolveOffset(state: ElementState, frame: Rect | null, outer: Offset): Offset {
  const own = { x: state.x ?? 0, y: state.y ?? 0 }
  if (!frame) return own
  const limits = offsetLimits(frame, outer)
  return clampOffset(state.edge ? { ...own, ...EDGE_OFFSET[state.edge](limits) } : own, limits)
}

/** Alle elementenes tilstand i ett nøkkelbilde. `undefined` er slidens ordinære utforming. */
export function resolveKeyframe(tree: ElementTree, keyframe: Keyframe | undefined, frameOf: FrameOf): Visuals {
  const visuals = new Map<string, Visual>()
  const total = new Map<string, Offset>()
  // Treet er bygget utenfra og inn, så nivået rundt er alltid regnet først.
  for (const element of tree.values()) {
    const state = stateOf(keyframe, element.id)
    const outer = (element.parent && total.get(element.parent)) || { x: 0, y: 0 }
    const align = state.align ?? null
    const own = element.properties.includes('offset') ? resolveOffset(state, frameOf(element.id, align), outer) : { x: 0, y: 0 }
    total.set(element.id, { x: outer.x + own.x, y: outer.y + own.y })
    visuals.set(element.id, {
      opacity: (state.opacity ?? 100) / 100,
      ...own,
      align,
      down: state.panel === 'down' ? 1 : 0,
      written: state.text === 'unwritten' ? 0 : 1,
    })
  }
  return visuals
}

/** Forskyvningen fra nivåene rundt elementet. */
export function outerOffset(tree: ElementTree, visuals: Visuals, id: string): Offset {
  const sum = { x: 0, y: 0 }
  for (let parent = tree.get(id)?.parent; parent; parent = tree.get(parent)?.parent) {
    const visual = visuals.get(parent)
    sum.x += visual?.x ?? 0
    sum.y += visual?.y ?? 0
  }
  return sum
}
