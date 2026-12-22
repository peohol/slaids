/**
 * Renders a slide inside the fixed 1600x900 design space.
 *
 * Every box is positioned from `computeSlideGeometry`, which is why the editor,
 * the thumbnails, presentation mode and offscreen measurement can never drift
 * apart.
 *
 * A zone a person made smaller than its content needs at normal size is drawn
 * scaled down to fit (`ZoneFitBox`) — here, in presentation mode and in every
 * thumbnail alike, since all of them draw a slide through this component.
 */

import { useRef, type ReactNode } from 'react'
import {
  BODY_LINE_HEIGHT,
  CARD_RADIUS,
  DEFAULT_PILL_COLOR,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
} from '../../domain/constants'
import { TITLE_NODE_ID, computeSlideGeometry, titlePlacementOf, type GeometryOptions } from '../../domain/geometry'
import { scaledZoneClipMargin, themeMetrics } from '../../domain/metrics'
import { slideLogoRect } from '../../domain/logo'
import { collectLeaves } from '../../domain/layout'
import { fillCss, type Fill } from '../../domain/fill'
import { isDocEmpty, titleAlign } from '../../domain/richdoc'
import { pillTokenStyle } from './pillTokens'
import { accentSurfaceAttributes } from './accentSurface'
import { accentEffect } from '../../domain/surfaceEffect'

export { pillTokenStyle }
import type { ContentSlide, LeafNode, PresentationTheme, Rect } from '../../domain/types'
import {
  PageColorsProvider,
  useSectionColorsFor,
  useSlideGeometryOptions,
  useSlideRender,
} from './SlideRenderContext'
import { ThemeLogoImage } from './ThemeLogoImage'
import { RichDocView } from './RichDocView'
import { SlideTitle } from './SlideTitle'
import { ZoneContentView } from './ZoneContentView'
import { ZoneFitBox } from './ZoneFitBox'
import { PoseDrawingProvider, usePoseDrawing } from './usePoseDrawing'
import { titleTextElementId } from '../../domain/keyframes/elementIds'
import { themeFont } from '../../domain/fonts'

/**
 * Typography and spacing tokens exposed to CSS.
 *
 * `constants.ts` holds the base values and `metrics.ts` scales them by the
 * theme, so the stylesheet, the React styles and the headless estimator are all
 * reading the same numbers.
 */
export function slideTokenStyle(
  theme: PresentationTheme,
  pillColor: Fill = DEFAULT_PILL_COLOR,
  /** Slidens bakgrunn: aksentpillene tegnes over den (§ 14.4). Utelatt i målingen, som bare ser geometrien. */
  background?: Fill,
): React.CSSProperties {
  const tokens = themeMetrics(theme)
  return {
    ...pillTokenStyle(
      pillColor,
      background === undefined ? undefined : { effect: accentEffect(theme), backdrop: { background, below: [] } },
    ),
    fontFamily: themeFont(theme, 'body'),
    '--slaids-body-font-size': `${tokens.bodyFontSize}px`,
    '--slaids-body-line-height': String(BODY_LINE_HEIGHT),
    '--slaids-heading-font-size': `${tokens.headingFontSize}px`,
    '--slaids-card-header-font-size': `${tokens.cardHeaderFontSize}px`,
    '--slaids-card-radius': `${CARD_RADIUS}px`,
    '--slaids-zone-clip-margin': `${scaledZoneClipMargin(theme)}px`,
    '--slaids-card-padding': `${tokens.cardPadding}px`,
    '--slaids-block-spacing': `${tokens.blockSpacing}px`,
    '--slaids-paragraph-spacing': `${tokens.paragraphSpacing}px`,
    '--slaids-reference-gap': `${tokens.referenceEntryGap}px`,
    '--slaids-heading-spacing': `${tokens.headingSpacing}px`,
    '--slaids-list-indent': `${tokens.listIndent}px`,
    '--slaids-quote-indent': `${tokens.quoteIndent}px`,
    '--slaids-heading-font-family': themeFont(theme, 'titles'),
  } as React.CSSProperties
}

export function absoluteStyle(rect: Rect): React.CSSProperties {
  return { position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height }
}

export interface SlideViewProps {
  slide: ContentSlide
  geometryOptions?: GeometryOptions
  /** Editor hooks: replace how a leaf's content is rendered. */
  renderLeaf?: (leaf: LeafNode, rect: Rect) => ReactNode
  renderTitle?: (rect: Rect) => ReactNode
  /** Overlays drawn on top of the slide (zone editing chrome). */
  children?: ReactNode
  className?: string
}

export function SlideView({
  slide,
  geometryOptions,
  renderLeaf,
  renderTitle,
  children,
  className,
}: SlideViewProps) {
  const { theme, logo } = useSlideRender()
  const rootRef = useRef<HTMLDivElement>(null)
  const drawing = usePoseDrawing(slide, rootRef)
  const colors = useSectionColorsFor(slide.id)
  const options = { ...useSlideGeometryOptions(), ...geometryOptions }
  const geometry = computeSlideGeometry(slide, options)
  const leaves = collectLeaves(slide.root)

  return (
    <PageColorsProvider colors={colors}>
    <PoseDrawingProvider value={drawing}>
    <div
      ref={rootRef}
      className={className ? `slide ${className}` : 'slide'}
      data-slide-id={slide.id}
      {...accentSurfaceAttributes(accentEffect(theme))}
      style={{
        width: SLIDE_WIDTH,
        height: SLIDE_HEIGHT,
        background: fillCss(colors.background),
        ...slideTokenStyle(theme, colors.accent, colors.background),
      }}
    >
      {geometry.titleRect &&
        (renderTitle ? (
          renderTitle(geometry.titleRect)
        ) : (
          <SlideTitle
            rect={geometry.titleRect}
            align={slide.title ? titleAlign(slide.title) : 'center'}
            logoSide={geometry.titleRow?.side}
            hidePill={!slide.title || isDocEmpty(slide.title)}
          >
            {slide.title && <RichDocView doc={slide.title} className="rich-doc--title" field="title" elementId={titleTextElementId(TITLE_NODE_ID)} />}
          </SlideTitle>
        ))}

      {leaves.map((leaf) => {
        const rect = geometry.rects.get(leaf.id)
        if (!rect) return null
        // Et nøkkelbilde (§ 24.2 H) flytter og toner bare tegningen; rektangelet er det samme.
        const box = drawing?.box(leaf.content?.id)
        return (
          <div
            key={leaf.id}
            className={box ? `slide-zone ${box.className}` : 'slide-zone'}
            data-node-id={leaf.id}
            {...box?.attributes}
            style={box ? { ...absoluteStyle(rect), ...box.style } : absoluteStyle(rect)}
          >
            {renderLeaf
              ? renderLeaf(leaf, rect)
              : leaf.content && (
                  <ZoneFitBox width={rect.width} height={rect.height}>
                    <ZoneContentView content={leaf.content} />
                  </ZoneFitBox>
                )}
          </div>
        )
      })}

      {logo && (
        <ThemeLogoImage assetId={logo.assetId} rect={slideLogoRect(logo, titlePlacementOf(slide), options)} />
      )}

      {children}
    </div>
    </PoseDrawingProvider>
    </PageColorsProvider>
  )
}
