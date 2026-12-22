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
