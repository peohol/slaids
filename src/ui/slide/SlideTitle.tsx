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
 *
 * I begge tilfeller er boksen som klipper, settes mindre og merkes
 * `.slide-title`, så forminskingen (`titleFit.ts`), rasteriseringen og
 * editorens måling behandler dem likt. Den statiske sliden, miniatyrene,
 * presentasjonsmodus, PDF og editorens scene tegner alle tittelen herfra.
 */

import type { ReactNode } from 'react'
import { TITLE_LINE_HEIGHT } from '../../domain/constants'
import { fillTextLook } from '../../domain/fill'
import { themeMetrics } from '../../domain/metrics'
import type { Rect, TextAlign } from '../../domain/types'
import { usePageColors, useSlideRender } from './SlideRenderContext'
import { TitleFitLine } from './TitleFitLine'
import { textLookStyle } from './textLook'
import { TitlePill } from './TitlePill'
import type { TitleFitBox } from './titleFit'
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

export function SlideTitle({ rect, align, hidePill = false, marker, children, ...data }: SlideTitleProps) {
  const { theme } = useSlideRender()
  const colors = usePageColors()
  const fontSize = themeMetrics(theme).titleFontSize
  const position = { position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height } as const

  if (theme.slideTitleStyle !== 'pill') {
    return (
      <TitleFitLine
        {...data}
        className="slide-title"
        fontSize={fontSize}
        marker={marker}
        style={{
          ...position,
          ...textLookStyle(fillTextLook(colors.background)),
          fontFamily: themeFont(theme, 'titles'),
          lineHeight: TITLE_LINE_HEIGHT,
        }}
      >
        {children}
      </TitleFitLine>
    )
  }

  return (
    <div
      className="slide-title-zone"
      data-title-style="pill"
      style={{ ...position, justifyContent: PILL_PLACEMENT[align] }}
    >
      {!hidePill && (
        <TitlePill
          {...data}
          className="slide-title slide-title--pill"
          fill={colors.accent}
          fontSize={fontSize}
          marker={marker}
          // Border-box: sonens bredde minus pillens polstring er nøyaktig
          // linjen geometrien gir fit-kontrollen (`titleLineRectIn`).
          style={{ maxWidth: rect.width }}
        >
          {children}
        </TitlePill>
      )}
    </div>
  )
}
