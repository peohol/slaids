/**
 * A picture filling the box it is given, and the caption over it.
 *
 * Used by every renderer — the stage, a thumbnail, presentation mode, the
 * shared view, the offscreen fit measurement and the headless preview — so
 * what a crop hides here is what it hides everywhere. The editor adds
 * dragging and a ghost of the hidden parts on top of this, in
 * `EditableImagePanel`; nothing about the picture's geometry lives there.
 */

import type { CSSProperties, ReactNode, Ref } from 'react'
import {
  CAPTION_BLUR_PX,
  CAPTION_PADDING_X_EM,
  CAPTION_PADDING_Y_EM,
  CAPTION_RADIUS,
  CAPTION_TINT_OPACITY,
  CARD_RADIUS,
} from '../../domain/constants'
import { CAPTION_PART } from '../../domain/fit'
import { fillCss, type Fill } from '../../domain/fill'
import { themeMetrics, zoneShadow } from '../../domain/metrics'
import type { ElementId } from '../../domain/keyframes/types'
import type { CaptionPosition, ImageCaption, ImagePanel } from '../../domain/types'
import { ASSET_PENDING_ATTRIBUTE, useAssetUrl } from '../../state/assetSource'
import { Icon } from '../components/Icon'
import { RichDocView } from './RichDocView'
import { useSlideRender } from './SlideRenderContext'
import { usePoseContext } from './usePoseDrawing'

/**
 * Which corners a caption rounds, by where it hangs.
 *
 * A caption at the top hangs from the ceiling, so its top corners are the
 * picture's own and only the bottom two are rounded; at the bottom it stands on
 * the floor and the rule is mirrored. In the middle it touches nothing and is
 * rounded all the way round.
 */
const CAPTION_RADII: Record<CaptionPosition, string> = {
  top: `0 0 ${CAPTION_RADIUS}px ${CAPTION_RADIUS}px`,
  middle: `${CAPTION_RADIUS}px`,
  bottom: `${CAPTION_RADIUS}px ${CAPTION_RADIUS}px 0 0`,
}

/**
 * How the caption sits in the picture, and therefore which way it grows.
 *
 * `safe` on the middle case for the same reason the subfield flow uses it:
 * with a caption taller than the picture, plain centring pushes the top of it
 * out through the top edge where `scrollHeight` cannot see it, and the
 * overflow measurement would read half the truth.
 */
const CAPTION_ALIGN: Record<CaptionPosition, string> = {
  top: 'flex-start',
  middle: 'safe center',
  bottom: 'flex-end',
}

/**
 * The tint behind a caption.
 *
 * A caption with no colour of its own reads the deck's — the same
 * `--slaids-heading-pill` a heading pill reads (`pillTokenStyle`), which is
 * what keeps "follows the cover" true for captions the same way it is true for
 * headings and card headers. A caption's own fill is used the same way,
 * gradient or not (§ 14.1).
 *
 * The fill is painted at full strength on a layer of its own and the layer is
 * made translucent, as the progress bar's track is, rather than mixing the
 * opacity into the fill: `color-mix` cannot mix a gradient, and a mesh
 * gradient (§ 14.2) is a picture, so a caption then reuses the very picture the
 * headings show instead of needing a fainter copy of it.
 */
function captionTint(color: Fill | null): string {
  return color === null ? 'var(--slaids-heading-pill)' : fillCss(color)
}

/**
 * Where the frame sits over the picture, as CSS.
 *
 * `object-fit: cover` scales the file until it covers the frame in both
 * directions, and `object-position` then chooses which part of the overflow is
 * hidden — `0%` keeps the top/left edge, `100%` the bottom/right. So the whole
 * crop is two numbers and the browser does the arithmetic.
 */
export function focusPosition(focus: { x: number; y: number }): string {
  return `${focus.x * 100}% ${focus.y * 100}%`
}

export function CaptionBox({
  caption,
  elementId,
  children,
}: {
  caption: ImageCaption
  /** Bildeteksten som element i et nøkkelbilde (§ 24.2 B). Uten virkning ellers. */
  elementId?: ElementId
  children: ReactNode
}) {
  const { theme } = useSlideRender()
  const drawing = usePoseContext()
  const tokens = themeMetrics(theme)
  return (
    <div
      className="image-caption__layer"
      data-fit-scroll=""
      data-fit-part={CAPTION_PART}
      style={{
        alignItems: CAPTION_ALIGN[caption.position],
        padding: `0 ${tokens.captionSideGap}px`,
      }}
    >
      <div
        className="image-caption"
        data-caption-position={caption.position}
        {...(elementId && drawing?.part(elementId))}
        style={{
          backdropFilter: `blur(${CAPTION_BLUR_PX}px)`,
          WebkitBackdropFilter: `blur(${CAPTION_BLUR_PX}px)`,
          borderRadius: CAPTION_RADII[caption.position],
          fontSize: tokens.captionFontSize,
          padding: `${CAPTION_PADDING_Y_EM}em ${CAPTION_PADDING_X_EM}em`,
        } as CSSProperties}
      >
        <div
          className="image-caption__tint"
          aria-hidden="true"
          style={{ background: captionTint(caption.color), opacity: CAPTION_TINT_OPACITY }}
        />
        {children}
      </div>
    </div>
  )
}

/**
 * The picture itself, cropped to the frame.
 *
 * Uten fil viser rammen bildeikonet – og, der noen kan gjøre noe med det, det
 * `empty` legger til (editorens «Trykk her» og sideforholdet bildet skal lages
 * i). En presentasjon eller et miniatyrbilde har ingenting å be om.
 */
export function PanelImage({
  assetId,
  focus,
  empty,
}: {
  assetId: string | null
  focus: { x: number; y: number }
  empty?: ReactNode
}) {
  const url = useAssetUrl(assetId)
  if (!assetId) {
    return (
      <div className="image-panel__empty" data-testid="image-panel-empty">
        <Icon name="image" size={32} />
        {empty}
      </div>
    )
  }
  if (!url) {
    return (
      <div className="image-panel__empty" {...{ [ASSET_PENDING_ATTRIBUTE]: '' }}>
        Laster bilde …
      </div>
    )
  }
  return (
    <img
      className="image-panel__img"
      src={url}
      alt=""
      // A picture on a slide is a picture *of* the slide, not a file to carry
      // off it. Left draggable, the browser's own image drag takes over the
      // press and the gesture the zone was expecting never arrives.
      draggable={false}
      style={{ objectPosition: focusPosition(focus) }}
    />
  )
}

/**
 * The picture panel: a frame the picture fills to the edges, with the caption
 * floating over it.
 *
 * The frame rounds and shadows itself only when it *is* the card — a picture
 * under a title panel joined to it is the card's lower half, so it takes the
 * card's bottom corners and lets the card cast the shadow. Når tittelen er en
 * fane eller et eget kort, er bildet et eget kort igjen.
 */
export function ImagePanelView({
  panel,
  variant,
  captionId,
  renderCaption,
  overlay,
  empty,
  hostRef,
  children,
  ...rest
}: {
  panel: ImagePanel
  /** `card` is a picture that is the whole card; `body` sits under a header. */
  variant: 'card' | 'body'
  /** Bildetekstens element-id, der bildet kan vises i et nøkkelbilde. */
  captionId?: ElementId
  renderCaption?: (caption: ImageCaption) => ReactNode
  /** Editing chrome drawn outside the clipped frame (the crop ghost). */
  overlay?: ReactNode
  /** Redigeringshjelp under ikonet så lenge det ikke er noen fil. */
  empty?: ReactNode
  hostRef?: Ref<HTMLDivElement>
} & React.HTMLAttributes<HTMLDivElement>) {
  const { theme } = useSlideRender()
  const radius = variant === 'card' ? CARD_RADIUS : `0 0 ${CARD_RADIUS}px ${CARD_RADIUS}px`
  return (
    <div
      ref={hostRef}
      className="image-panel"
      data-image-variant={variant}
      style={{
        borderRadius: radius,
        ...(variant === 'card' ? { boxShadow: zoneShadow(theme) } : {}),
      }}
      {...rest}
    >
      {overlay}
      <div className="image-panel__frame" style={{ borderRadius: radius }}>
        <PanelImage assetId={panel.assetId} focus={panel.focus} empty={empty} />
        {panel.caption &&
          (renderCaption ? (
            renderCaption(panel.caption)
          ) : (
            <CaptionBox caption={panel.caption} elementId={captionId}>
              <RichDocView doc={panel.caption.doc} className="rich-doc--caption" field="title" />
            </CaptionBox>
          ))}
      </div>
      {children}
    </div>
  )
}
