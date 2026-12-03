import type { CSSProperties } from 'react'
import { fillCss, fillTextLook, OUTLINE_TEXT, textLookShadow, type Fill, type TextLook } from '../../domain/fill'
import { surfaceStackTextLook } from '../../domain/surfaceContrast'
import { surfaceLayers } from '../../domain/surfaceEffect'
import type { AccentSurface } from './accentSurface'

/**
 * The governing section's accent, as the custom properties a pill reads.
 *
 * A heading that was never given a colour stores none, so what it is painted
 * with is decided here rather than in the document — which is exactly what lets
 * one change on a section repaint every such heading in its part of the deck at
 * once, with no edit to any slide and nothing for undo to walk back through.
 *
 * Med `surface` får pillen også aksentformateringens bakgrunnseffekt (§ 14.4)
 * som variabler, og teksten velges mot hele kjeden den tegnes over. Uten, eller
 * med en heldekkende effekt, er alt nøyaktig som før.
 */
export function pillTokenStyle(pillColor: Fill, surface?: AccentSurface): CSSProperties {
  return {
    /* En `background`-verdi, ikke nødvendigvis en farge: en gradient leses med
       `background: var(--slaids-heading-pill)` og tegnes i hvert objekts egen
       boks. En bildetekst uten egen farge leser den samme verdien og legger
       den halvgjennomsiktig over bildet (`CaptionBox`), så én verdi – og for
       en mesh-gradient ett bilde – dekker begge. */
    '--slaids-heading-pill': fillCss(pillColor, { variable: true }),
    ...pillTextTokens(pillColor, surface),
    ...accentEffectTokens(surface),
  } as CSSProperties
}

/**
 * Aksentformateringens effekt som variablene pseudo-lagene leser
 * (`slide.css`). Uskarpheten i px i slidens koordinater; stilarket deler den
 * på sonens skala der pillen står, slik kortenes filterlag gjør.
 */
function accentEffectTokens(surface: AccentSurface | undefined): Record<string, string> {
  const plan = surface ? surfaceLayers(surface.effect) : null
  if (!plan) return {}
  return {
    '--slaids-accent-opacity': String(plan.fillOpacity),
    '--slaids-accent-blur': `${plan.blur}px`,
    '--slaids-accent-brightness': String(plan.brightness),
  }
}

/** Tekstens utseende på en pille i fargen `fill`, over det den tegnes på. */
function pillTextLook(fill: Fill, surface: AccentSurface | undefined): TextLook {
  if (!surface || !surfaceLayers(surface.effect)) return fillTextLook(fill)
  const { background, below } = surface.backdrop
  return surfaceStackTextLook(background, [...below, { fill, effect: surface.effect }])
}

/** Tekstens farge, kontur og skygge på en pille i fargen `fill`, som pillens variabler. */
function pillTextTokens(fill: Fill, surface?: AccentSurface): Record<string, string> {
  const look = pillTextLook(fill, surface)
  return {
    '--slaids-heading-pill-text': look.color,
    '--slaids-heading-pill-stroke': look.outline ? OUTLINE_TEXT.stroke : '0px',
    '--slaids-heading-pill-halo': textLookShadow(look, { pill: true }) ?? 'none',
  }
}

/**
 * Teksten på en overskrift som har fått sin egen farge, som stil på
 * overskriften selv. Over pillens standard fra sliden eller kortet.
 */
export function headingTextStyle(fill: Fill, surface?: AccentSurface): Record<string, string> {
  const tokens = pillTextTokens(fill, surface)
  return {
    color: tokens['--slaids-heading-pill-text'],
    '--slaids-text-stroke': tokens['--slaids-heading-pill-stroke'],
    '--slaids-text-halo': tokens['--slaids-heading-pill-halo'],
  }
}

/**
 * Stilen til en overskrift som har fått sin egen farge: fyllet og teksten på
 * det. Den samme for den statiske rendereren (`RichDocView`) og editoren
 * (`SlaidsHeading`, via `cssText`), så de to tegner overskriften likt. Fyllet
 * er en variabel, ikke `background`: stilarket tegner det på overskriften, eller
 * på fyllaget bak den når aksentformateringen er gjennomsiktig.
 */
export function headingFillStyle(fill: Fill, surface?: AccentSurface): Record<string, string> {
  return { '--slaids-heading-fill': fillCss(fill), ...headingTextStyle(fill, surface) }
}

/** En stil som en `style`-attributt, for markup som skrives som tekst (Tiptap). */
export function cssText(style: Record<string, string>): string {
  return Object.entries(style)
    .map(([property, value]) => `${property}:${value}`)
    .join(';')
}
