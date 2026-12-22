/**
 * Nivåene slik flaten viser dem (§ 24.2 B, «Ingen doble nivåer»).
 *
 * Elementer som er samme visuelle objekt (`sameAs`), er ett nivå med
 * egenskapene til alle. Det flaten viser, bærer dem de har felles, så en
 * egenskap skrives alltid på ett bestemt element.
 */

import { ELEMENT_PROPERTIES } from './model'
import type { SlideElement } from './elements'
import type { ElementId, ElementProperty } from './types'

/** Elementet flaten viser for `id`: det samme, eller det som er samme visuelle objekt (`sameAs`, i flere ledd). */
export function shownElement(elements: ReadonlyMap<ElementId, Pick<SlideElement, 'sameAs'>>, id: ElementId): ElementId {
  const same = elements.get(id)?.sameAs ?? null
  return same === null || !elements.has(same) ? id : shownElement(elements, same)
}

/** Nivået `id` hører til: elementet flaten viser først, så de andre i lesefølge. Tomt for en ukjent id. */
export function levelOf(elements: readonly SlideElement[], id: ElementId): SlideElement[] {
  const byId = new Map(elements.map((element) => [element.id, element]))
  const shownId = shownElement(byId, id)
  const level = elements.filter((element) => shownElement(byId, element.id) === shownId)
  return level.sort((a, b) => Number(b.id === shownId) - Number(a.id === shownId))
}

/** Elementet på nivået som bærer egenskapen, eller `undefined` når nivået ikke har den. */
export function propertyOwner(level: readonly SlideElement[], property: ElementProperty): SlideElement | undefined {
  return level.find((element) => ELEMENT_PROPERTIES[element.elementClass].includes(property))
}

/**
 * Elementene egen bevegelse skrives på: alt som er samme objekt, fordi hver
 * egenskap beveges med timingen til elementet som bærer den. En gruppe med ett
 * barn utelates, så timingen ikke senere gjelder et nytt kort i gruppen.
 */
export function motionElements(levels: readonly (readonly SlideElement[])[]): ElementId[] {
  return levels.flatMap((level) => level.filter((element, index) => index === 0 || element.kind !== 'group').map(({ id }) => id))
}

/** To elementer på samme nivå har fått hver sin verdi av den samme egenskapen. */
export interface LevelConflict {
  property: ElementProperty
  elementId: ElementId
  ownerId: ElementId
}

/**
 * Verdiene skrevet på elementet som bærer hver egenskap, så to navn på samme
 * objekt aldri gir den samme verdien to ganger: opasiteten til et element og
 * det over det ganges. En egenskap nivået ikke har, blir stående der den er.
 * Egen timing gjelder hele nivået (`motionElements`), så den styrer også en
 * verdi som bæres av et annet element enn det som ble oppgitt. Et element som
 * har fått sin egen, beholder den.
 */
export function valuesOnOwners<V extends { [P in ElementProperty]?: unknown } & { motion?: unknown }>(
  elements: readonly SlideElement[],
  states: Readonly<Record<ElementId, V>>,
): { states: Record<ElementId, V> } | { conflict: LevelConflict } {
  const placed: Record<ElementId, V> = {}
  const timed: [ElementId, V['motion']][] = []
  for (const [elementId, state] of Object.entries(states)) {
    const level = levelOf(elements, elementId)
    if (state.motion !== undefined) timed.push(...motionElements([level]).map((id): [ElementId, V['motion']] => [id, state.motion]))
    placed[elementId] ??= {} as V
    for (const [key, value] of Object.entries(state) as [keyof V & string, V[keyof V & string]][]) {
      if (value === undefined) continue
      const ownerId = key === 'motion' ? elementId : (propertyOwner(level, key as ElementProperty)?.id ?? elementId)
      const owner = (placed[ownerId] ??= {} as V)
      if (owner[key] !== undefined && key !== 'motion' && owner[key] !== value) {
        return { conflict: { property: key as ElementProperty, elementId, ownerId } }
      }
      owner[key] = value
    }
  }
  for (const [id, motion] of timed) {
    const element = (placed[id] ??= {} as V)
    if (element.motion === undefined) element.motion = motion
  }
  return { states: placed }
}
