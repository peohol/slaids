/** Hva et trykk på sliden treffer. Ren funksjon av rammene og hierarkiet. */

import type { Rect } from '../../../../src/domain/types'
import { objectOf, type ElementTree } from '../model/elements'

export interface Point {
  x: number
  y: number
}

export type Frames = ReadonlyMap<string, Rect>

const contains = (rect: Rect | undefined, point: Point): boolean =>
  rect !== undefined && point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height

/**
 * Nivåene under pekeren, utenfra og inn, for objektet som ligger øverst der.
 * Et synlig objekt går foran et skjult på samme sted.
 */
export function levelsAt(tree: ElementTree, frames: Frames, shown: (id: string) => boolean, point: Point): string[] {
  const objects = [...tree.values()].filter(
    (element) => element.kind !== 'group' && objectOf(tree, element.id) === element.id && contains(frames.get(element.id), point),
  )
  const top = objects.findLast((element) => shown(element.id)) ?? objects.at(-1)
  if (!top) return []
  const levels = [top.id]
  for (let current = top; ; ) {
    const inner = current.children.map((id) => tree.get(id)!).findLast((child) => contains(frames.get(child.id), point))
    if (!inner) return levels
    levels.push(inner.id)
    current = inner
  }
}

/**
 * Elementet et trykk velger: først objektet som helhet, og ett nivå dypere for
 * hvert nytt trykk på samme sted. Etter det innerste begynner det på nytt.
 */
export function nextSelection(levels: readonly string[], selected: string | null): string | null {
  if (levels.length === 0) return null
  const at = selected ? levels.indexOf(selected) : -1
  // Er en gruppe rundt objektet valgt, går trykket inn til objektet.
  if (at < 0) return levels[0]
  return levels[(at + 1) % levels.length]
}
