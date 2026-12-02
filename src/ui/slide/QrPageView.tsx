/**
 * The derived QR page.
 *
 * It is the last page of a shared deck and exists only while sharing is on. It
 * is not a slide: there is no zone tree behind it, nothing stores it, and no
 * command can reach it — which is exactly why it cannot be deleted, moved,
 * duplicated or edited.
 *
 * It still lives in the same 1600 × 900 design space as every slide, painted
 * with the deck's own background, fonts and spacing, so it does not arrive
 * looking like it came from somewhere else.
 */

import { QRCodeSVG } from 'qrcode.react'
import {
  PROGRESS_BAR_HEIGHT,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  TITLE_LINE_HEIGHT,
} from '../../domain/constants'
import { fillCss, fillTextColor, fillTextShadow } from '../../domain/fill'
import { geometryForTheme, themeMetrics } from '../../domain/metrics'
import { QR_PAGE_ID } from '../../domain/pages'
import { useSectionColorsFor, useSlideRender } from './SlideRenderContext'
import { slideTokenStyle } from './SlideView'

/** Big enough to scan across a room, small enough to leave the page airy. */
const QR_SIZE = 380
/** The quiet zone a scanner needs, drawn as the card's padding. */
const QR_PADDING = 28

export function QrPageView({ url }: { url: string }) {
  const { theme } = useSlideRender()
  const colors = useSectionColorsFor(QR_PAGE_ID)
  const metrics = themeMetrics(theme)
  const gap = geometryForTheme(theme).gap
  const foreground = fillTextColor(colors.background)

  return (
    <div
      className="slide qr-page"
      data-testid="qr-page"
      style={{
        width: SLIDE_WIDTH,
        height: SLIDE_HEIGHT,
        background: fillCss(colors.background),
        gap,
        // The page has no zone tree for the geometry engine to reserve the
        // indicator's strip in, so the one column it does have is kept clear of
        // it here instead. The indicator itself is `DeckPageView`'s.
        paddingBottom: PROGRESS_BAR_HEIGHT,
        boxSizing: 'border-box',
        ...slideTokenStyle(theme, colors.accent),
      }}
    >
      <p
        className="qr-page__heading"
        style={{
          color: foreground,
          fontFamily: theme.headingFontFamily,
          fontSize: metrics.titleFontSize,
          lineHeight: TITLE_LINE_HEIGHT,
          textShadow: fillTextShadow(colors.background),
        }}
      >
        Se presentasjonen
      </p>

      {/*
        Always dark-on-white inside its own card, whatever the theme is. A QR
        code drawn in theme colours is a QR code that may not scan.
      */}
      <div className="qr-page__code" style={{ padding: QR_PADDING }}>
        <QRCodeSVG value={url} size={QR_SIZE} level="M" marginSize={0} />
      </div>

      <p
        className="qr-page__url"
        style={{
          color: foreground,
          fontSize: metrics.bodyFontSize,
          textShadow: fillTextShadow(colors.background),
        }}
      >
        {url}
      </p>
    </div>
  )
}
