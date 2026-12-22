/**
 * Id-ene til delene av et innhold og en tittel (§ 24.2 B).
 *
 * Uten avhengigheter, så kopieringen av soner (`domain/layout.ts`) og
 * hierarkiet (`elements.ts`) bygger de samme id-ene.
 */

import type { ElementId } from './types'

export const cardTitleElementId = (contentId: string): ElementId => `${contentId}#title`
export const cardTitleTextElementId = (contentId: string): ElementId => `${contentId}#title-text`
export const cardBodyElementId = (contentId: string): ElementId => `${contentId}#body`
export const captionElementId = (contentId: string): ElementId => `${contentId}#caption`
/** Innholdets id står foran, fordi eldre dekk kan ha kopier som deler delfelt-id. */
export const fieldElementId = (contentId: string, fieldId: string): ElementId => `${contentId}#field:${fieldId}`
/** Teksten i slidetittelen eller i en linje på en inndeling. */
export const titleTextElementId = (titleId: ElementId): ElementId => `${titleId}#text`

/**
 * Id-en til det samme elementet på en kopi. `ids` kommer fra kopieringen
 * (`cloneSubtreeWithNewIds`, `cloneContentWithNewIds`) og har noder, innhold og
 * delfelt; de andre delene følger innholdet sitt. Et element som ikke er
 * kopiert, beholder id-en.
 */
export function remapElementId(id: ElementId, ids: ReadonlyMap<string, string>): ElementId {
  const copied = ids.get(id)
  if (copied !== undefined) return copied
  const part = id.indexOf('#')
  const owner = part < 0 ? undefined : ids.get(id.slice(0, part))
  return owner === undefined ? id : `${owner}${id.slice(part)}`
}
