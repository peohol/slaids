/**
 * Aksentpillene i et innhold (§ 14.4): fyllet en overskrift uten egen farge
 * arver, og kortflaten pillene står på. Delt av rendringen
 * (`ZoneContentFrame`) og kontrastvarslene (`fillWarnings`), så teksten og
 * varselet regnes mot den samme sammensatte flaten.
 */

import { WHITE } from './color'
import { hasCardTitle } from './content'
import type { Fill } from './fill'
import type { SurfaceLayer } from './surfaceContrast'
import { drawnSurfaceEffect, type CardSurfaceEffects } from './surfaceEffect'
import type { ZoneContent } from './types'

/** Fyllet en overskrift uten egen farge får: kortets tittelfarge, ellers inndelingens aksent. */
export function inheritedPillFill(content: ZoneContent, accent: Fill): Fill {
  return hasCardTitle(content) ? (content.headerColor ?? accent) : accent
}

/**
 * Kortflaten under aksentpillene i innholdet, slik den tegnes over slidens
 * bakgrunn `background`: kortets fyll (hvitt i et kort med tittel) med kortets
 * effekt. `null` når pillene står rett på sliden.
 */
export function pillCardLayer(content: ZoneContent, effects: CardSurfaceEffects, background: Fill): SurfaceLayer | null {
  const fill = content.kind === 'untitled-card' ? content.backgroundColor : content.kind === 'titled-card' ? WHITE : null
  return fill === null ? null : { fill, effect: drawnSurfaceEffect(effects.card, background) }
}
