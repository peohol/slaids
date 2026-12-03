/**
 * Hvordan tekst på en flate tegnes (§ 14, «Tekst med kontur»), som CSS.
 *
 * Fargen og om teksten har kontur avgjøres i domenet (`TextLook`, fra
 * kontrastberegningen). Her blir de stil. Konturen og skyggen er i em, i
 * forhold til skriftstørrelsen der teksten tegnes – en tittel og en brødtekst i
 * samme kort får like tynn kontur i forhold til bokstavene. Derfor sendes de
 * videre som CSS-variabler, som først får en verdi i elementet som bruker dem
 * (`slide.css`, `.rich-doc`), og ikke som arvede, ferdig utregnede lengder.
 *
 * Hver flate med sin egen kontrastregel – siden, et kort, en korttittel, en
 * pille, en aksentpille – setter variablene selv. Den nærmeste vinner, så
 * tekst i en flate aldri arver kontur eller skygge fra flaten rundt.
 */

import type { CSSProperties } from 'react'
import { OUTLINE_TEXT, textLookShadow, type TextLook } from '../../domain/fill'

/** Om flaten er en pille: da har teksten ingen dekorativ skygge (`textLookShadow`). */
export interface TextLookOptions {
  pill?: boolean
}

/** Variablene riktekst inni flaten leser: konturens bredde og skyggen. */
export function textLookVars(look: TextLook, options: TextLookOptions = {}): CSSProperties {
  return {
    '--slaids-text-stroke': look.outline ? OUTLINE_TEXT.stroke : '0px',
    '--slaids-text-halo': textLookShadow(look, options) ?? 'none',
  } as CSSProperties
}

/** En flates tekststil: fargen, skyggen for tekst utenfor riktekst, og variablene. */
export function textLookStyle(look: TextLook, options: TextLookOptions = {}): CSSProperties {
  return { color: look.color, textShadow: textLookShadow(look, options), ...textLookVars(look, options) }
}

/**
 * Stilen til ett tekstelement som ikke er riktekst (som en miniapps navn):
 * konturen settes på elementet selv, der skriftstørrelsen er.
 */
export function inlineTextLookStyle(look: TextLook): CSSProperties {
  return {
    color: look.color,
    textShadow: textLookShadow(look),
    ...(look.outline
      ? { WebkitTextStroke: `${OUTLINE_TEXT.stroke} ${OUTLINE_TEXT.strokeColor}`, paintOrder: 'stroke fill' }
      : null),
  }
}
