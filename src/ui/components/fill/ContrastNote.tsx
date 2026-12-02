/**
 * Merket for en gradient som verken svart eller hvit tekst kan leses godt på
 * over hele flaten (§ 14.1, «Tekstfarge og kontrast»). Bare i redigeringen:
 * det stopper ingenting og endrer ingenting – det sier fra.
 */

import { fillContrast, type Fill } from '../../../domain/fill'
import { Icon } from '../Icon'

export const CONTRAST_WARNING =
  'Verken svart eller hvit tekst får nok kontrast over hele gradienten. Deler av teksten kan bli vanskelige å lese.'

export function ContrastNote({ fill }: { fill: Fill | null }) {
  if (fill === null || fillContrast(fill).sufficient) return null
  return (
    <p className="contrast-note" role="note" data-testid="contrast-note">
      <Icon name="info" size={14} />
      <span>{CONTRAST_WARNING}</span>
    </p>
  )
}
