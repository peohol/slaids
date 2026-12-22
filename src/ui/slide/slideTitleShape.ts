/**
 * Hvor slidetittelen står i tittelsonen for hver justering, og formen pillen
 * har der (§ 24.2 H).
 *
 * Et nøkkelbilde flytter tittelen innenfor tittelsonen den ordinære
 * justeringen gir. Pillen er da like bred som teksten pluss polstringen, og
 * bare plassen, polstringen og endene er forskjellige. Alt regnes ut av
 * tekstens bredde, som måles én gang, så bevegelsen mellom to justeringer og
 * rammen elementet har i hver av dem, ikke trenger ny måling.
 */

import { SLIDE_WIDTH } from '../../domain/constants'
import { computeSlideGeometry, edgeTitleSide, type GeometryOptions } from '../../domain/geometry'
import type { TitlePillMetrics } from '../../domain/metrics'
import type { ContentSlide, Rect, TextAlign } from '../../domain/types'
import type { TitlePillEdge } from './TitlePill'

/** Andelen av den ledige plassen som er til venstre for noe med denne justeringen. */
export const ALIGN_SHARE = { left: 0, center: 0.5, right: 1 } as const satisfies Record<TextAlign, number>

/**
 * Kanten en tittelpille går ut til, eller `null` for en vanlig pille. Står
 * logoen i tittelraden på den siden, er det ingen kant å gå ut til.
 */
export function slideTitleEdge(
  pill: TitlePillMetrics | null | undefined,
  align: TextAlign,
  zone: Rect,
  logoSide: 'left' | 'right' | null,
): TitlePillEdge | null {
  const side = edgeTitleSide(pill, align)
  if (!side || side === logoSide) return null
  return { side, outside: side === 'left' ? zone.x : SLIDE_WIDTH - zone.x - zone.width }
}

/** Tittelen slik den står: i slidens px, og hvor avrundet hver ende er (0–1). */
export interface TitleShape {
  left: number
  width: number
  paddingLeft: number
  paddingRight: number
  roundLeft: number
  roundRight: number
}

/** Formen tittelen har med justeringen `align` når teksten er `textWidth` bred. */
export type TitleShapes = (align: TextAlign, textWidth: number) => TitleShape

/** Formene til tittelen på `slide`, eller `null` på en slide uten tittel. */
export function slideTitleShapes(slide: ContentSlide, options: GeometryOptions): TitleShapes | null {
  const { titleRect: zone, titleRow } = computeSlideGeometry(slide, options)
  if (!zone) return null
  const pill = options.titlePill ?? null
  const inside = pill?.paddingX ?? 0
  return (align, textWidth) => {
    const edge = slideTitleEdge(pill, align, zone, titleRow?.side ?? null)
    const paddingLeft = edge?.side === 'left' ? edge.outside : inside
    const paddingRight = edge?.side === 'right' ? edge.outside : inside
    const width = textWidth + paddingLeft + paddingRight
    const start = edge?.side === 'left' ? 0 : zone.x
    const end = edge?.side === 'right' ? SLIDE_WIDTH : zone.x + zone.width
    return {
      left: start + (end - start - width) * ALIGN_SHARE[align],
      width,
      paddingLeft,
      paddingRight,
      roundLeft: edge?.side === 'left' ? 0 : 1,
      roundRight: edge?.side === 'right' ? 0 : 1,
    }
  }
}
