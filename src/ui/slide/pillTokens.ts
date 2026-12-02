import type { CSSProperties } from 'react'
import { CAPTION_TINT_OPACITY } from '../../domain/constants'
import { fillCss, fillTextColor, type Fill } from '../../domain/fill'

/**
 * The governing section's accent, as the custom properties a pill reads.
 *
 * A heading that was never given a colour stores none, so what it is painted
 * with is decided here rather than in the document — which is exactly what lets
 * one change on a section repaint every such heading in its part of the deck at
 * once, with no edit to any slide and nothing for undo to walk back through.
 */
export function pillTokenStyle(pillColor: Fill): CSSProperties {
  return {
    /* En `background`-verdi, ikke nødvendigvis en farge: en gradient leses med
       `background: var(--slaids-heading-pill)` og tegnes i hvert objekts egen
       boks. Bildetekstens halvgjennomsiktige utgave regnes ut her av samme
       grunn – `color-mix` kan ikke blande en gradient. */
    '--slaids-heading-pill': fillCss(pillColor),
    '--slaids-heading-pill-text': fillTextColor(pillColor),
    '--slaids-caption-tint': fillCss(pillColor, { opacity: CAPTION_TINT_OPACITY }),
  } as CSSProperties
}
