/**
 * Hva et trykk på sliden velger i nøkkelbilderedigeringen (§ 24.2 J): rene
 * funksjoner av hierarkiet og rammene elementene tegnes i.
 *
 * Et trykk velger det øverste objektet på stedet som helhet – kortet, bildet,
 * tittelen – og et nytt trykk samme sted går ett nivå dypere. Grupper velges
 * aldri av et trykk; de nås fra stien og «Alle elementer».
 */

import { rectContainsPoint } from '../../../domain/geometry'
import { slideElements, type KeyframedSlide, type SlideElement } from '../../../domain/keyframes/elements'
import { shownElement } from '../../../domain/keyframes/levels'
import { elementFrames, type FrameGeometry, type MeasuredBoxes } from '../../../domain/keyframes/offsets'
import { resolvePose } from '../../../domain/keyframes/pose'
import type { ElementId, SlidePose } from '../../../domain/keyframes/types'
import { NO_SHADOW } from '../../../domain/metrics'
import type { PresentationTheme, Rect } from '../../../domain/types'

export interface HitTarget extends Pick<SlideElement, 'id' | 'kind' | 'parentId' | 'sameAs' | 'name'> {
  /** Boksen elementet tegnes i nå, med forskyvning og uten skygge. */
  box: Rect
  /** Boksen på den ordinære plassen. */
  home: Rect
  hidden: boolean
}

/**
 * Alt som kan treffes på sliden i denne tilstanden, i tegnerekkefølge: det
 * siste ligger øverst. Skyggen hører til rammen når forskyvning begrenses, men
 * er ikke noe å trykke på: ellers ville et kort tatt trykkene ytterst på
 * nabokortet.
 */
export function hitTargets(
  slide: KeyframedSlide,
  theme: PresentationTheme,
  geometry: FrameGeometry,
  pose: SlidePose,
  measured?: MeasuredBoxes,
): HitTarget[] {
  const resolved = resolvePose(slide, pose, elementFrames(slide, geometry, pose, measured))
  const boxes = elementFrames(slide, { ...geometry, shadow: NO_SHADOW }, pose, measured)
  return slideElements(slide, theme).flatMap(({ id, kind, parentId, sameAs, name }) => {
    const home = boxes.get(id)
    const drawn = resolved.get(id)
    if (!home || !drawn) return []
    return [{ id, kind, parentId, sameAs, name, home, box: { ...home, x: home.x + drawn.x, y: home.y + drawn.y }, hidden: drawn.hidden }]
  })
}

/** Om elementet er et objekt på sliden – et kort, et bilde, en tittel – og ikke en gruppe eller en del. */
export function isObject(element: Pick<HitTarget, 'kind' | 'parentId'>, byId: ReadonlyMap<ElementId, Pick<HitTarget, 'kind'>>): boolean {
  return element.kind !== 'group' && (element.parentId === null || byId.get(element.parentId)?.kind === 'group')
}

/** Nivåene under et punkt på sliden, fra objektet som helhet og innover. Tom når ingenting ligger der. */
export function levelsAt(targets: readonly HitTarget[], x: number, y: number): ElementId[] {
  const byId = new Map(targets.map((target) => [target.id, target]))
  const topmost = (candidates: readonly HitTarget[]): HitTarget | undefined => {
    const under = candidates.filter((target) => rectContainsPoint(target.box, x, y))
    // Det publikum ser, går foran noe skjult på samme sted.
    return under.findLast((target) => !target.hidden) ?? under.at(-1)
  }

  const levels: ElementId[] = []
  let current = topmost(targets.filter((target) => isObject(target, byId)))
  while (current) {
    const { id } = current
    levels.push(shownElement(byId, id))
    current = topmost(targets.filter((target) => target.parentId === id))
  }
  return [...new Set(levels)]
}

/**
 * Valget etter et trykk på et sted med disse nivåene. Er ett av dem valgt fra
 * før, går trykket ett nivå dypere, og fra det innerste tilbake til helheten.
 */
export function pressSelection(levels: readonly ElementId[], selection: readonly ElementId[]): ElementId[] {
  if (levels.length === 0) return []
  const at = selection.length === 1 ? levels.indexOf(selection[0]) : -1
  return [levels[(at + 1) % levels.length]]
}

/**
 * Valget etter et Shift-trykk: objektet på stedet legges til. Er noe av det
 * valgt fra før, tas det innerste valgte nivået bort i stedet.
 */
export function shiftPressSelection(levels: readonly ElementId[], selection: readonly ElementId[]): ElementId[] {
  if (levels.length === 0) return [...selection]
  const chosen = levels.findLast((id) => selection.includes(id))
  return chosen === undefined ? [...selection, levels[0]] : selection.filter((id) => id !== chosen)
}
