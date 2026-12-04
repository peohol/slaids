/**
 * Tittelpillen: én tittellinje i en avrundet flate i en aksentfarge.
 *
 * Både pillene på en inndelingsside (`SectionFrame`) og slidetittelen når temaet
 * tegner den som pille (`SlideTitle`) er denne komponenten, så formen – polstring
 * i em av linjens egen skrift, radius, skygge og flate – står ett sted.
 *
 * Polstringen er i piksler av linjens normale skriftstørrelse, ikke i em av den
 * tegnede: en linje som settes mindre for å få plass (`titleFit.ts`), skal ikke
 * gjøre pillen lavere eller polstringen smalere. Geometrien regner med de samme
 * tallene (`computeSectionGeometry`, `titleLineRectIn`), så plassen en linje
 * måles mot og plassen den får, er den samme.
 *
 * Flaten tegnes med `surfaceBackground` og effekten temaet gir tittelpiller
 * (`titlePillEffect`). Med en nøytral effekt er fyllet pillens egen bakgrunn,
 * nøyaktig som før.
 */

import type { CSSProperties } from 'react'
import { SECTION_PILL_PADDING_X_EM, SECTION_PILL_PADDING_Y_EM, TITLE_LINE_HEIGHT } from '../../domain/constants'
import type { Fill } from '../../domain/fill'
import { cardShadow } from '../../domain/metrics'
import { surfaceText } from '../../domain/surfaceContrast'
import { drawnSurfaceEffect, titlePillEffect } from '../../domain/surfaceEffect'
import { usePageColors, useSlideRender } from './SlideRenderContext'
import { surfaceBackground } from './surfaceLayers'
import { textLookStyle } from './textLook'
import { TitleFitLine, type TitleFitLineProps } from './TitleFitLine'
import { themeFont } from '../../domain/fonts'

export type TitlePillProps = Omit<TitleFitLineProps, 'style'> & {
  /** Pillens fyll: aksentfargen til inndelingen som styrer siden. */
  fill: Fill
  /** Det som skiller denne pillen fra andre, som største bredde. */
  style?: CSSProperties
}

export function TitlePill({ fill, fontSize, className, style, children, ...rest }: TitlePillProps) {
  const { theme } = useSlideRender()
  const { background } = usePageColors()
  const effect = drawnSurfaceEffect(titlePillEffect(theme), background)
  const surface = surfaceBackground(fill, effect, { shadow: cardShadow(theme) })
  // Teksten leses mot pillen slik den tegnes: heldekkende er det pillens fyll,
  // gjennomsiktig er det fyllet over bakgrunnen etter uskarphet og lysstyrke.
  const text = surfaceText(fill, effect, background)
  const classes = ['title-pill', surface.layered && 'surface--layered', className].filter(Boolean).join(' ')
  return (
    <TitleFitLine
      {...rest}
      className={classes}
      fontSize={fontSize}
      style={{
        ...surface.style,
        ...textLookStyle(text, { pill: true }),
        fontFamily: themeFont(theme, 'titles'),
        lineHeight: `${fontSize * TITLE_LINE_HEIGHT}px`,
        padding: `${fontSize * SECTION_PILL_PADDING_Y_EM}px ${fontSize * SECTION_PILL_PADDING_X_EM}px`,
        ...style,
      }}
    >
      {surface.layers}
      {children}
    </TitleFitLine>
  )
}
