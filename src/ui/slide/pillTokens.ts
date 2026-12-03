import type { CSSProperties } from 'react'
import { fillCss, fillTextLook, OUTLINE_TEXT, textLookShadow, type Fill } from '../../domain/fill'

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
    ...pillTextTokens(pillColor),
  } as CSSProperties
}

/** Tekstens farge, kontur og skygge på en pille i fargen `fill`, som pillens variabler. */
function pillTextTokens(fill: Fill): Record<string, string> {
  const look = fillTextLook(fill)
  return {
    '--slaids-heading-pill-text': look.color,
    '--slaids-heading-pill-stroke': look.outline ? OUTLINE_TEXT.stroke : '0px',
    '--slaids-heading-pill-halo': textLookShadow(look, { pill: true }) ?? 'none',
  }
}

/**
 * Stilen til en overskrift som har fått sin egen farge: fyllet og teksten på
 * det. Den samme for den statiske rendereren (`RichDocView`) og editoren
 * (`SlaidsHeading`, via `cssText`), så de to tegner overskriften likt.
 */
export function headingFillStyle(fill: Fill): Record<string, string> {
  const tokens = pillTextTokens(fill)
  return {
    background: fillCss(fill),
    color: tokens['--slaids-heading-pill-text'],
    '--slaids-text-stroke': tokens['--slaids-heading-pill-stroke'],
    '--slaids-text-halo': tokens['--slaids-heading-pill-halo'],
  }
}

/** En stil som en `style`-attributt, for markup som skrives som tekst (Tiptap). */
export function cssText(style: Record<string, string>): string {
  return Object.entries(style)
    .map(([property, value]) => `${property}:${value}`)
    .join(';')
}
