import type { CSSProperties } from 'react'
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
       boks. En bildetekst uten egen farge leser den samme verdien og legger
       den halvgjennomsiktig over bildet (`CaptionBox`), så én verdi – og for
       en mesh-gradient ett bilde – dekker begge. */
    '--slaids-heading-pill': fillCss(pillColor, { variable: true }),
    '--slaids-heading-pill-text': fillTextColor(pillColor),
  } as CSSProperties
}
