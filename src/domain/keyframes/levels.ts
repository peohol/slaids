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

/** Elementet flaten viser for `id`: det selv, eller det `sameAs` til slutt peker på. */
export function shownElementId(elements: readonly Pick<SlideElement, 'id' | 'sameAs'>[], id: ElementId): ElementId {
  const sameAs = elements.find((element) => element.id === id)?.sameAs ?? null
  return sameAs === null ? id : shownElementId(elements, sameAs)
}

/** Nivået `id` hører til: elementet flaten viser først, så de andre i lesefølge. Tomt for en ukjent id. */
export function levelOf(elements: readonly SlideElement[], id: ElementId): SlideElement[] {
  const shownId = shownElementId(elements, id)
  const level = elements.filter((element) => shownElementId(elements, element.id) === shownId)
  return level.sort((a, b) => Number(b.id === shownId) - Number(a.id === shownId))
}

/** Elementet på nivået som bærer egenskapen, eller `undefined` når nivået ikke har den. */
export function propertyOwner(level: readonly SlideElement[], property: ElementProperty): SlideElement | undefined {
  return level.find((element) => ELEMENT_PROPERTIES[element.elementClass].includes(property))
}
