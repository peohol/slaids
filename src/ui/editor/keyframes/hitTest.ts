/**
 * Hva et trykk på sliden velger i nøkkelbilderedigeringen (§ 24.2 J): ren
 * funksjon av hierarkiet og rammene elementene tegnes i.
 *
 * Et trykk velger det øverste objektet på stedet som helhet – kortet, bildet,
 * tittelen – og et nytt trykk samme sted går ett nivå dypere. Grupper velges
 * aldri av et trykk; de nås fra stien og «Alle elementer».
 */

import { rectContainsPoint } from '../../../domain/geometry'
import type { Rect } from '../../../domain/types'

/** Det trefftestingen trenger å vite om et element, i tegnerekkefølge: det siste ligger øverst. */
export interface HitElement {
  id: string
  parentId: string | null
  group: boolean
  /** Nivået dette er samme visuelle objekt som: da velges det i stedet. */
  sameAs?: string
}

export interface HitScene {
  elements: readonly HitElement[]
  /** Rammene slik de tegnes nå, med forskyvning. Et element uten ramme kan ikke treffes. */
  frames: ReadonlyMap<string, Rect>
  hidden: (id: string) => boolean
}

/** Nivåene under et punkt på sliden, fra objektet som helhet og innover. Tom når ingenting ligger der. */
export function levelsAt(scene: HitScene, x: number, y: number): string[] {
  const { elements, frames, hidden } = scene
  const byId = new Map(elements.map((element) => [element.id, element]))
  const isObject = (element: HitElement): boolean =>
    !element.group && (element.parentId === null || byId.get(element.parentId)?.group === true)

  const topmost = (candidates: readonly HitElement[]): HitElement | undefined => {
    const under = candidates.filter((element) => {
      const frame = frames.get(element.id)
      return frame !== undefined && rectContainsPoint(frame, x, y)
    })
    // Det publikum ser, går foran noe skjult på samme sted.
    return under.findLast((element) => !hidden(element.id)) ?? under.at(-1)
  }

  const levels: string[] = []
  let current = topmost(elements.filter(isObject))
  while (current) {
    const { id } = current
    levels.push(shownLevel(byId, id))
    current = topmost(elements.filter((element) => element.parentId === id))
  }
  return [...new Set(levels)]
}

/** Nivået som vises for et element: det ytterste av dem som er samme visuelle objekt. */
function shownLevel(byId: ReadonlyMap<string, HitElement>, id: string): string {
  const same = byId.get(id)?.sameAs
  return same === undefined || !byId.has(same) ? id : shownLevel(byId, same)
}

/**
 * Valget etter et trykk på et sted med disse nivåene. Er ett av dem valgt fra
 * før, går trykket ett nivå dypere, og fra det innerste tilbake til helheten.
 */
export function pressSelection(levels: readonly string[], selection: readonly string[]): string[] {
  if (levels.length === 0) return []
  const at = selection.length === 1 ? levels.indexOf(selection[0]) : -1
  return [levels[(at + 1) % levels.length]]
}

/**
 * Valget etter et Shift-trykk: objektet på stedet legges til. Er noe av det
 * valgt fra før, tas det innerste valgte nivået bort i stedet.
 */
export function shiftPressSelection(levels: readonly string[], selection: readonly string[]): string[] {
  if (levels.length === 0) return [...selection]
  const chosen = levels.findLast((id) => selection.includes(id))
  return chosen === undefined ? [...selection, levels[0]] : selection.filter((id) => id !== chosen)
}
