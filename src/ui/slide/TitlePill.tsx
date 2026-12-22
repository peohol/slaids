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
 *
 * En kantforankret pille (`edge`, § 15.6 E) står ut over boksen sin til
 * slidekanten på den ene siden: fyllet går dit, polstringen på den siden er
 * nettopp den avstanden, så teksten står der den ellers ville stått, og bare
 * den innvendige enden er avrundet.
 */

import type { CSSProperties } from 'react'
import { SECTION_PILL_PADDING_X_EM, SECTION_PILL_PADDING_Y_EM, TITLE_LINE_HEIGHT } from '../../domain/constants'
import type { Fill } from '../../domain/fill'
import { cardShadow, zoneShadow } from '../../domain/metrics'
import { surfaceText } from '../../domain/surfaceContrast'
import { drawnSurfaceEffect, titlePillEffect } from '../../domain/surfaceEffect'
import { usePageColors, useSlideRender } from './SlideRenderContext'
import { surfaceBackground } from './surfaceLayers'
import { textLookStyle } from './textLook'
import { TitleFitLine, type TitleFitLineProps } from './TitleFitLine'
import { usePoseContext } from './usePoseDrawing'
import { themeFont } from '../../domain/fonts'

/** Siden en kantforankret pille går ut til, og hvor langt utenfor boksen kanten er. */
export interface TitlePillEdge {
  side: 'left' | 'right'
  outside: number
}

export type TitlePillProps = Omit<TitleFitLineProps, 'style'> & {
  /** Pillens fyll: aksentfargen til inndelingen som styrer siden. */
  fill: Fill
  /** Kantforankret til denne siden, eller fraværende for en vanlig pille. */
  edge?: TitlePillEdge | null
  /** Det som skiller denne pillen fra andre, som største bredde. */
  style?: CSSProperties
}

export function TitlePill({ fill, edge, fontSize, className, style, children, ...rest }: TitlePillProps) {
  const { theme } = useSlideRender()
  const { background } = usePageColors()
  const effect = drawnSurfaceEffect(titlePillEffect(theme), background)
  // I et nøkkelbilde tones skyggen med pillen (§ 24.2 H).
  const posed = usePoseContext() !== null
  const surface = surfaceBackground(fill, effect, { shadow: posed ? zoneShadow(theme) : cardShadow(theme) })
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
        ...pillShape(fontSize, edge),
        ...style,
      }}
    >
      {surface.layers}
      {children}
    </TitleFitLine>
  )
}

/**
 * Polstringen og formen: like mye luft til begge sider og avrundet i begge
 * ender, eller – kantforankret – fyllet ut til kanten på den ene siden, med
 * kantavstanden som polstring der og rette hjørner mot kanten.
 */
function pillShape(fontSize: number, edge: TitlePillEdge | null | undefined): CSSProperties {
  const y = fontSize * SECTION_PILL_PADDING_Y_EM
  const x = fontSize * SECTION_PILL_PADDING_X_EM
  if (!edge) return { padding: `${y}px ${x}px` }
  const left = edge.side === 'left'
  return {
    padding: left ? `${y}px ${x}px ${y}px ${edge.outside}px` : `${y}px ${edge.outside}px ${y}px ${x}px`,
    [left ? 'marginLeft' : 'marginRight']: -edge.outside,
    borderRadius: left ? '0 999px 999px 0' : '999px 0 0 999px',
  }
}
