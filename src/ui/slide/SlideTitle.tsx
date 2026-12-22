/**
 * Slidetittelen på en vanlig slide, i tittelsonen geometrien gir den.
 *
 * Temaet velger hvordan den tegnes (`SLIDE_TITLE_STYLES`):
 *
 *  - **Ren tekst**: linjen fyller hele tittelsonen og står i slidens
 *    bakgrunnsfarge.
 *  - **Tittelpille**: linjen står i en pille (`TitlePill`) i aksentfargen til
 *    inndelingen som styrer sliden. Pillen er like bred som teksten pluss
 *    polstringen, aldri bredere enn sonen, og står til venstre, midt på eller
 *    til høyre etter tittelens justering. Sonen er høy nok til hele pillen
 *    (`titlePillZoneHeightFor`), og teksten har sonens bredde minus pillens
 *    polstring – den samme linjen fit-kontrollen måler mot (`titleLineRect`).
 *  - **Kantforankret pille**: som tittelpillen, men en venstre- eller
 *    høyrejustert tittel får fyllet ut til slidekanten på den siden
 *    (`edgeTitleSide`). Fyllet går utenfor sonen og klippes av sliden; teksten
 *    står der ren tekst ville stått. Midtstilt er den en vanlig pille.
 *
 * I begge tilfeller er boksen som klipper, settes mindre og merkes
 * `.slide-title`, så forminskingen (`titleFit.ts`), rasteriseringen og
 * editorens måling behandler dem likt. Den statiske sliden, miniatyrene,
 * presentasjonsmodus, PDF og editorens scene tegner alle tittelen herfra.
 */

import type { ReactNode } from 'react'
import { TITLE_LINE_HEIGHT } from '../../domain/constants'
import { TITLE_NODE_ID } from '../../domain/geometry'
import { fillTextLook } from '../../domain/fill'
import { themeMetrics } from '../../domain/metrics'
import type { Rect, TextAlign } from '../../domain/types'
import { usePageColors, useSlideRender } from './SlideRenderContext'
import { TitleFitLine } from './TitleFitLine'
import { textLookStyle } from './textLook'
import { TitlePill } from './TitlePill'
import { slideTitleEdge } from './slideTitleShape'
import type { TitleFitBox } from './titleFit'
import { usePoseContext } from './usePoseDrawing'
import { themeFont } from '../../domain/fonts'

const PILL_PLACEMENT: Record<TextAlign, string> = {
  left: 'flex-start',
  center: 'center',
  right: 'flex-end',
}

export interface SlideTitleProps {
  /** Tittelsonen (`SlideGeometry.titleRect`). */
  rect: Rect
  /** Tittelens justering (`titleAlign`): hvor en tittelpille står i sonen. */
  align: TextAlign
  /** Siden logoen står på når den deler rad med tittelen (`SlideGeometry.titleRow`). */
  logoSide?: 'left' | 'right' | null
  /**
   * Tegn ingen pille. Den ferdige sliden gir det for en tom tittel – en farget
   * flate uten noe i er ikke innhold, akkurat som en tom linje på en
   * inndelingsside. Editoren tegner pillen likevel, så det er noe å klikke på
   * og skrive i.
   */
  hidePill?: boolean
  /** Tegnes rundt boksen mens linjen er forminsket; bare editoren gir en. */
  marker?: (box: TitleFitBox) => ReactNode
  'data-testid'?: string
  'data-fit-scroll'?: string
  'data-fit-axis'?: string
  children?: ReactNode
}

export function SlideTitle({ rect, align: ordinaryAlign, logoSide = null, hidePill = false, marker, children, ...data }: SlideTitleProps) {
  const { theme } = useSlideRender()
  const colors = usePageColors()
  const metrics = themeMetrics(theme)
  const fontSize = metrics.titleFontSize
  const drawing = usePoseContext()
  const box = drawing?.box(TITLE_NODE_ID)
  // Et nøkkelbilde kan flytte tittelen i sonen sin (§ 24.2 H).
  const posedAlign = drawing?.pose.get(TITLE_NODE_ID)?.align ?? undefined
  const align = posedAlign ?? ordinaryAlign
  const position = { position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height } as const

  if (!metrics.titlePill) {
    return (
      <TitleFitLine
        {...data}
        {...box?.attributes}
        data-pose-align={posedAlign}
        className={box ? `slide-title ${box.className}` : 'slide-title'}
        fontSize={fontSize}
        marker={marker}
        style={{
          ...position,
          ...textLookStyle(fillTextLook(colors.background)),
          fontFamily: themeFont(theme, 'titles'),
          lineHeight: TITLE_LINE_HEIGHT,
          ...box?.style,
        }}
      >
        {children}
      </TitleFitLine>
    )
  }

  const edge = slideTitleEdge(metrics.titlePill, align, rect, logoSide)
  // En kantpille har plass til litt lengre tekst enn en vanlig: bare polstringen
  // på den ene siden er inne i sonen. Skifter tittelen justering mellom
  // nøkkelbildene, får teksten den minste plassen i alle, så skriften er like
  // stor hele veien.
  const paddedSides = edge && !drawing?.titleRealigned ? 1 : 2

  return (
    <div
      {...box?.attributes}
      className={box ? `slide-title-zone ${box.className}` : 'slide-title-zone'}
      data-title-style={edge ? 'edge-pill' : 'pill'}
      style={{ ...position, justifyContent: PILL_PLACEMENT[align], ...box?.style }}
    >
      {!hidePill && (
        <TitlePill
          {...data}
          className="slide-title slide-title--pill"
          fill={colors.accent}
          edge={edge}
          fontSize={fontSize}
          marker={marker}
          // Sonens bredde minus pillens polstring er nøyaktig linjen geometrien
          // gir fit-kontrollen (`titleLineRectIn`). Bredden er tekstens, uten
          // polstringen, så plassen skriften tilpasses, er det samme tallet i
          // hver justering og mens polstringen er i bevegelse.
          style={{ boxSizing: 'content-box', maxWidth: rect.width - metrics.titlePill.paddingX * paddedSides }}
        >
          {children}
        </TitlePill>
      )}
    </div>
  )
}
