/**
 * Chrome and internal layout for zone content.
 *
 * Both the static renderer and the editable renderer use this, so a card looks
 * and measures identically whether it is being edited, presented or measured
 * offscreen.
 */

import { Fragment, type CSSProperties, type ReactNode } from 'react'
import {
  CARD_RADIUS,
  DEFAULT_VERTICAL_ALIGN,
  SUBFIELD_DIVIDER_THICKNESS,
} from '../../domain/constants'
import { CARD_TITLE_PART, subfieldPart } from '../../domain/fit'
import { cardShadow, cardShadowExtents, themeMetrics, zoneShadow, type ThemeMetrics } from '../../domain/metrics'
import {
  accentEffect,
  drawnSurfaceEffect,
  effectiveSurfaceEffects,
  surfaceLayers,
  themeCardSurfaceEffects,
} from '../../domain/surfaceEffect'
import { themeFont } from '../../domain/fonts'
import { inheritedPillFill, pillCardLayer } from '../../domain/accentPills'
import { surfaceText, type SurfaceLayer, type SurfaceText } from '../../domain/surfaceContrast'
import { WHITE } from '../../domain/color'
import { fillDividerColor, fillTextLook, type Fill } from '../../domain/fill'
import { titleAlign } from '../../domain/richdoc'
import { cardBodyElementId, cardTitleElementId, fieldElementId } from '../../domain/keyframes/elementIds'
import type {
  PresentationTheme,
  TextAlign,
  CardBody,
  ImagePanel,
  Subfield,
  TitledCardContent,
  TitledImageCardContent,
  VerticalAlign,
  VideoContent,
  ZoneContent,
} from '../../domain/types'
import { usePageColors, useSlideRender } from './SlideRenderContext'
import { pillTokenStyle } from './pillTokens'
import { AccentBackdropProvider, accentSurfaceMode, hasFilterPills, type AccentBackdrop } from './accentSurface'
import { surfaceBackground, tabLayeredStyle } from './surfaceLayers'
import { textLookStyle } from './textLook'
import { dividerPoseStyle, fieldPoseStyle, type ElementAttributes } from './elementPose'
import { usePoseContext } from './usePoseDrawing'

export interface ZoneContentFrameProps {
  content: ZoneContent
  renderTitle: (content: TitledCardContent | TitledImageCardContent) => ReactNode
  renderField: (field: Subfield, index: number) => ReactNode
  /**
   * The picture panel of a picture kind. Both renderers draw the same
   * `ImagePanelView`; the editor's version adds dragging and the ghost of the
   * hidden parts, which is why it is a prop rather than a branch in here.
   */
  renderImage: (panel: ImagePanel, variant: 'card' | 'body') => ReactNode
  /**
   * En videosone. Den statiske gjengivelsen tegner plassholderen (eller
   * spilleren, der flaten tillater det); editoren legger til «Legg inn video».
   */
  renderVideo: (content: VideoContent) => ReactNode
  /**
   * Noe å legge oppå delestreken etter delfelt `boundary` – editorens
   * dra-håndtak. Tegnes inni streken og tar ingen plass, så en redigert slide
   * og en presentert slide legges ut nøyaktig likt.
   */
  renderDivider?: (boundary: number) => ReactNode
}

/**
 * Where a field's flowed content sits inside the field.
 *
 * A field's content box is always the full height of the field — that is what
 * bounds a figure to the field it sits in, and what lets a click anywhere in
 * the field land in the text — so the field has no free space to distribute
 * and aligning the box itself moved nothing. The alignment is handed to the
 * box as a custom property instead and applied to the flow inside it.
 *
 * `safe` is what keeps the fit rule honest: with content taller than its
 * field, plain centring pushes the top of it out through the top edge, where
 * `scrollHeight` cannot see it and the overflow measurement reads half the
 * truth. Overflow then always grows downwards, which is the direction that is
 * measured.
 */
const VERTICAL_ALIGNMENT = {
  top: 'start',
  middle: 'safe center',
  bottom: 'safe end',
} as const satisfies Record<VerticalAlign, string>

/** Where a field's flowed content sits, defaulting to `DEFAULT_VERTICAL_ALIGN`. */
export function flowAlign(align: VerticalAlign | undefined): string {
  return VERTICAL_ALIGNMENT[align ?? DEFAULT_VERTICAL_ALIGN]
}

/** Hvor en tittelboks smalere enn kortet står: der tittelen er justert. */
const TITLE_BOX_ALIGN = {
  left: 'flex-start',
  center: 'center',
  right: 'flex-end',
} as const satisfies Record<TextAlign, string>

/** Inline-stilene til et kort med tittel: kortet, headeren og innholdet. */
export interface TitledCardStyles {
  card: CSSProperties
  header: CSSProperties
  /** Innholdets egen kortflate – hjørner, og skyggen når det er et eget kort. */
  body: CSSProperties
  /** Om et bildeinnhold er et eget kort i stedet for kortets nedre halvdel. */
  bodyIsCard: boolean
}

/**
 * Hvordan et kort med tittel settes sammen i temaets utseende
 * (`TITLED_CARD_STYLES`).
 *
 * Hvert tall er et token: headerens høyde, gapet en svevende header holder,
 * kortbredden en fane aldri tar (`cardTitleInset`) – de samme estimatoren og
 * bildebriefen leser fra `ThemeMetrics`, så det som tegnes her og det de
 * regner med, ikke kan gli fra hverandre. En header smalere enn kortet er
 * nøyaktig like bred som tittelen pluss polstring (`max-content`) og aldri
 * bredere enn plassen; en lengre tittel renner over sidelengs som enhver
 * korttittel, og det er det fit-målingen og tittelens forminskning leser.
 *
 * `posed` er et kort i et nøkkelbilde (§ 24.2 H). Der kan headeren og innholdet
 * i et sammenhengende kort være ulikt synlige, så hver av dem har skyggen klar
 * ved siden av kortets felles; stilarket avgjør hvor mye av hver som vises.
 */
export function titledCardStyles(
  tokens: ThemeMetrics,
  shadow: string,
  align: TextAlign,
  isImage: boolean,
  posed = false,
): TitledCardStyles {
  const height = tokens.cardHeaderHeight
  const padding = `0 ${tokens.cardPadding}px`
  if (tokens.titledCardStyle === 'joined') {
    const own = posed ? { boxShadow: shadow } : {}
    const bottom = `${CARD_RADIUS}px ${CARD_RADIUS}px`
    return {
      card: {
        borderRadius: CARD_RADIUS,
        boxShadow: shadow,
        /*
         * Headeren og innholdet har hver sine hjørner, så kortet har ingenting
         * eget å klippe – og et bildeinnhold trenger plassen: editoren tegner
         * de skjulte delene av en beskjæring *utenfor* rammen, og en klipping
         * her ville skjult akkurat det den forhåndsvisningen finnes for å vise.
         * Et tekstinnhold klippes av `.card-body` uansett.
         */
        overflow: isImage || posed ? 'visible' : 'hidden',
      },
      header: { height, padding, borderRadius: `${CARD_RADIUS}px ${CARD_RADIUS}px 0 0`, ...own },
      // Trekkes headeren ned bak innholdet, får innholdet runde øvre hjørner.
      body: { borderRadius: posed ? `var(--slaids-body-corner) var(--slaids-body-corner) ${bottom}` : `0 0 ${bottom}`, ...own },
      bodyIsCard: false,
    }
  }

  // Headeren og innholdet er to bokser som hver klipper sitt eget innhold og
  // kaster sin egen skygge – som et klippende kort rundt dem ville kuttet.
  // En fane holder like stor marg til begge kortkanter (`cardTitleInset / 2`,
  // én hjørneradius): den står aldri inn over innholdets avrundede øvre
  // hjørner, men begynner der hjørnebuen møter den rette overkanten.
  const room = `calc(100% - ${tokens.cardTitleInset}px)`
  const titleBox: CSSProperties = {
    alignSelf: TITLE_BOX_ALIGN[align],
    width: 'max-content',
    maxWidth: room,
    // En tom tittel er fortsatt en boks man kan se og klikke i.
    minWidth: `min(${height * 2}px, ${room})`,
    marginInline: tokens.cardTitleInset / 2,
    boxShadow: shadow,
  }
  const bodyCard: CSSProperties = { borderRadius: CARD_RADIUS, boxShadow: shadow }
  if (tokens.titledCardStyle === 'tab') {
    // Fanen går én hjørneradius ned bak innholdet, så dens egne nedre hjørner
    // aldri synes. Den delen ligger helt bak innholdets rette overkant.
    return {
      card: { overflow: 'visible' },
      header: {
        ...titleBox,
        height: height + CARD_RADIUS,
        padding: `0 ${tokens.cardPadding}px ${CARD_RADIUS}px`,
        marginBottom: -CARD_RADIUS,
        borderRadius: `${CARD_RADIUS}px ${CARD_RADIUS}px 0 0`,
      },
      body: bodyCard,
      bodyIsCard: true,
    }
  }
  return {
    card: { overflow: 'visible' },
    header: {
      ...titleBox,
      height,
      padding,
      marginBottom: tokens.cardBodyOffset - height,
      borderRadius: CARD_RADIUS,
    },
    body: bodyCard,
    bodyIsCard: true,
  }
}

function SubfieldStack({
  contentId,
  body,
  dividerColor,
  gap,
  renderField,
  renderDivider,
}: {
  /** Innholdet feltene hører til: hvert felt er et element i et nøkkelbilde. */
  contentId: string
  body: CardBody
  dividerColor: string
  gap: number
  renderField: (field: Subfield, index: number) => ReactNode
  renderDivider?: (boundary: number) => ReactNode
}) {
  const drawing = usePoseContext()
  const total = body.weights.reduce((sum, weight) => sum + weight, 0) || body.subfields.length
  return (
    <div
      className="subfields"
      style={{
        flexDirection: body.axis === 'x' ? 'row' : 'column',
        gap,
      }}
    >
      {body.subfields.map((field, index) => (
        <Fragment key={field.id}>
          {index > 0 && (
            <div
              className="subfield-divider"
              style={{
                background: dividerColor,
                borderRadius: SUBFIELD_DIVIDER_THICKNESS,
                ...(body.axis === 'x'
                  ? { width: SUBFIELD_DIVIDER_THICKNESS, alignSelf: 'stretch' }
                  : { height: SUBFIELD_DIVIDER_THICKNESS, alignSelf: 'stretch' }),
                ...(drawing && dividerPoseStyle(index - 1)),
              }}
            >
              {renderDivider?.(index - 1)}
            </div>
          )}
          <div
            className="subfield"
            data-fit-scroll=""
            data-fit-part={subfieldPart(field.id)}
            data-subfield-id={field.id}
            {...drawing?.part(fieldElementId(contentId, field.id))}
            data-align={field.verticalAlign ?? DEFAULT_VERTICAL_ALIGN}
            style={
              {
                flexGrow: (body.weights[index] ?? 1) / total,
                flexBasis: 0,
                '--slaids-flow-align': flowAlign(field.verticalAlign),
                ...(drawing && fieldPoseStyle(index)),
              } as CSSProperties
            }
          >
            {renderField(field, index)}
          </div>
        </Fragment>
      ))}
    </div>
  )
}

export function ZoneContentFrame({
  content,
  renderTitle,
  renderField,
  renderImage,
  renderVideo,
  renderDivider,
}: ZoneContentFrameProps) {
  const { theme } = useSlideRender()
  const colors = usePageColors()
  const drawing = usePoseContext()
  const tokens = themeMetrics(theme)
  // Temaets effekter, med innholdets egne valg per egenskap (§ 14.3).
  const effects = effectiveSurfaceEffects(themeCardSurfaceEffects(theme), content)

  /*
   * Aksentpiller med filter i et nøkkelbilde: kortet kan ikke tones som én
   * gruppe, så en heldekkende flate tegnes også som et lag som kan tones for seg.
   */
  const layeredBody =
    drawing !== null && 'body' in content && content.body.subfields.some(({ doc }) => hasFilterPills(theme, doc))

  if (content.kind === 'negative-space') {
    /*
     * Deliberate air draws nothing — not a placeholder, not a border, not a
     * background. The box is still here because the zone is: it keeps the
     * element tree the same shape as every other zone's, so hit-testing, the
     * drop targets and the editor's outlines need no branch of their own, and
     * an author can select the air and change their mind about it.
     */
    return (
      <div
        className="zone-content zone-content--negative-space"
        data-content-kind="negative-space"
      />
    )
  }

  if (content.kind === 'container') {
    // A container is a card without the card: same subfields, same dividers,
    // but drawn on the slide background, so the divider follows the text colour
    // the background dictates rather than a card's own palette.
    return (
      <div
        className="zone-content zone-content--container"
        data-content-kind="container"
        style={textLookStyle(fillTextLook(colors.background))}
      >
        <SubfieldStack
          contentId={content.id}
          body={content.body}
          dividerColor={fillDividerColor(colors.background)}
          gap={tokens.subfieldGap}
          renderField={renderField}
          renderDivider={renderDivider}
        />
      </div>
    )
  }

  /*
   * A picture filling the zone is a card whose whole face is the picture: the
   * same rounded corners and the same shadow, so it sits among the cards
   * around it rather than reading as a hole cut in the slide. Nothing is
   * letterboxed — see `ImagePanel`.
   */
  if (content.kind === 'image') {
    return (
      <div className="zone-content zone-content--image" data-content-kind="image">
        {renderImage(content.image, 'card')}
      </div>
    )
  }

  /*
   * En video er sin egen flate: ingen tittel, ingen tekst og ingenting lagt
   * over den. Hjørner og skygge som et bilde, så den står blant kortene.
   */
  if (content.kind === 'video') {
    return (
      <div
        className="zone-content zone-content--video"
        data-content-kind="video"
        style={{ borderRadius: CARD_RADIUS, boxShadow: cardShadow(theme) }}
      >
        {renderVideo(content)}
      </div>
    )
  }

  if (content.kind === 'untitled-card') {
    const text = surfaceText(content.backgroundColor, effects.card, colors.background)
    const layer = pillCardLayer(content, effects, colors.background)!
    const surface = surfaceBackground(layer.fill, layer.effect, { shadow: zoneShadow(theme), layered: layeredBody })
    const accent = cardAccentScope(theme, inheritedPillFill(content, colors.accent), layer, colors.background)
    return (
      <div
        className={surface.layered ? 'zone-content zone-content--card surface--layered' : 'zone-content zone-content--card'}
        data-content-kind="untitled-card"
        style={{
          ...surface.style,
          ...textLookStyle(text),
          ...accent?.style,
          borderRadius: CARD_RADIUS,
          padding: tokens.cardPadding,
        }}
      >
        {surface.layers}
        {withAccentBackdrop(
          accent,
          <SubfieldStack
            contentId={content.id}
            body={content.body}
            dividerColor={text.divider}
            gap={tokens.subfieldGap}
            renderField={renderField}
            renderDivider={renderDivider}
          />,
        )}
      </div>
    )
  }

  /*
   * A card with no header colour of its own takes the deck's heading pill
   * colour — the same rule a heading with no stored colour follows — so
   * changing the section repaints every such title panel without touching a
   * single stored document.
   */
  const titled = content
  const isImage = titled.kind === 'titled-image-card'
  const headerColor = inheritedPillFill(titled, colors.accent)
  const headerText = surfaceText(headerColor, effects.cardTitle, colors.background)
  const titleId = cardTitleElementId(titled.id)
  const posedAlign = drawing?.pose.get(titleId)?.align ?? undefined
  const align = posedAlign ?? titleAlign(titled.title)
  const look = titledCardStyles(tokens, zoneShadow(theme), align, isImage, drawing !== null)
  const { boxShadow: headerShadow, ...headerLook } = look.header
  const isTab = tokens.titledCardStyle === 'tab'
  /*
   * En fane går ned bak innholdet. Er innholdet gjennomsiktig, ville fanens
   * farge ha synt gjennom det som en stripe, så fanen tegnes da med lag og
   * slutter ved innholdets overkant – også når den selv er heldekkende. Bildet
   * i et bildekort har ingen effekt.
   */
  const bodyLayered = !isImage && surfaceLayers(effects.card) !== null
  const bodyText = surfaceText(WHITE, effects.card, colors.background)
  const header = surfaceBackground(headerColor, drawnSurfaceEffect(effects.cardTitle, colors.background), {
    shadow: headerShadow,
    layered: isTab && (bodyLayered || layeredBody),
  })
  const headerBox =
    isTab && header.layered ? { ...headerLook, ...tabLayeredStyle(tokens.cardHeaderHeight, tokens.cardPadding) } : headerLook
  const cardHeader = (
    <div
      className={header.layered ? 'card-header surface--layered' : 'card-header'}
      data-fit-scroll=""
      data-fit-axis="x"
      data-fit-part={CARD_TITLE_PART}
      data-pose-align={posedAlign}
      {...drawing?.part(titleId)}
      style={{
        ...headerBox,
        ...header.style,
        ...textLookStyle(headerText),
        fontFamily: themeFont(theme, 'cardTitles'),
      }}
    >
      {header.layers}
      {renderTitle(titled)}
    </div>
  )
  return (
    /*
     * The card paints nothing itself: the header and the body each carry their
     * own colour and their own corners.
     *
     * A white card behind a coloured header is what put a pale hairline along
     * the top of the header. The header is clipped to the card's rounded
     * corner, and the clip is antialiased — so along that edge the header
     * colour was blended with the white *underneath* it, and the slide is drawn
     * at a fractional scale, which lands the straight top edge on a half pixel
     * and shows the same white the whole way across. With nothing painted
     * behind the header, the only thing left to blend with is the slide
     * background, which is what an edge is supposed to blend with.
     */
    <div
      className="zone-content zone-content--card zone-content--titled"
      data-content-kind={titled.kind}
      data-titled-style={tokens.titledCardStyle}
      style={{
        ...look.card,
        background: 'transparent',
        /*
         * A caption with no colour of its own reads `--slaids-heading-pill`
         * (see `captionTint`), the same variable a heading pill reads. Scoping
         * it to the header's own colour here — rather than leaving the deck's
         * default in force — is what makes the picture's caption follow this
         * card's header instead of the section whenever the header has one of
         * its own, while still falling back to the section when it doesn't,
         * because `headerColor` already carries that fallback.
         */
        ...pillTokenStyle(headerColor),
        /*
         * Hvor langt headeren og skyggen dens når ned bak innholdet, og om det
         * dekker dem (`.card-header-window`). Et bilde kan ha gjennomsiktige
         * deler, og en tom bilderamme er halvt gjennomsiktig.
         */
        '--slaids-header-reach': `${CARD_RADIUS + cardShadowExtents(theme).bottom}px`,
        '--slaids-body-solid': isImage || bodyLayered ? 0 : 1,
        ...(drawing && { '--slaids-panel-travel': `${tokens.cardBodyOffset}px` }),
      } as CSSProperties}
    >
      {/* Vinduet klipper headeren og skyggen dens der et gjennomsiktig innhold begynner (`slide.css`). */}
      <div className="card-header-window">{cardHeader}</div>
      {titled.kind === 'titled-image-card' ? (
        /*
         * The picture *is* the body: no padding and no white beneath it, so the
         * card reads as a title panel over a photograph rather than as a
         * photograph mounted on a card. Når tittelen er en egen boks, er bildet
         * et eget kort igjen, med egne hjørner og egen skygge.
         */
        <div
          className="card-body card-body--image"
          {...drawing?.part(cardBodyElementId(titled.id))}
          // Bildet er kortets nedre halvdel og har ingen egen skygge der.
          style={drawing && !look.bodyIsCard ? look.body : undefined}
        >
          <div className="fit-region" data-fit-region="">
            {renderImage(titled.image, look.bodyIsCard ? 'card' : 'body')}
          </div>
        </div>
      ) : (
        <TitledCardBody
          look={look.body}
          layer={pillCardLayer(titled, effects, colors.background)!}
          layered={layeredBody}
          text={bodyText}
          background={colors.background}
          pill={headerColor}
          padding={tokens.cardPadding}
          attributes={drawing?.part(cardBodyElementId(titled.id))}
        >
          {/*
            Innholdet er sitt eget område for forminsking (`ZoneFitBox`): tekst
            som ikke får plass her, tegnes mindre uten at tittelen gjør det.
          */}
          <div className="fit-region" data-fit-region="">
            <SubfieldStack
              contentId={titled.id}
              body={titled.body}
              dividerColor={bodyText.divider}
              gap={tokens.subfieldGap}
              renderField={renderField}
              renderDivider={renderDivider}
            />
          </div>
        </TitledCardBody>
      )}
    </div>
  )
}

/**
 * Innholdet i et kort med tittel: en hvit flate, med kortets effekt (§ 14.3).
 * Fargen er fast hvit; bare dekkevnen og uskarpheten kan endres. Teksten er
 * svart på den heldekkende flaten, og leses mot det som synes gjennom den
 * gjennomsiktige.
 */
function TitledCardBody({
  look,
  layer,
  layered,
  text,
  background,
  pill,
  padding,
  attributes,
  children,
}: {
  look: CSSProperties
  /** Den hvite flaten slik den tegnes, med kortets effekt (`pillCardLayer`). */
  layer: SurfaceLayer
  /** Tegn også en heldekkende flate som et lag. */
  layered: boolean
  text: SurfaceText
  background: Fill
  /** Aksentpillenes farge i kortet: kortets tittelfarge. */
  pill: Fill
  padding: number
  /** Innholdet som element i et nøkkelbilde. */
  attributes?: ElementAttributes
  children: ReactNode
}) {
  const { theme } = useSlideRender()
  const { boxShadow, ...rest } = look
  const surface = surfaceBackground(layer.fill, layer.effect, { shadow: boxShadow, layered })
  const accent = cardAccentScope(theme, pill, layer, background)
  return (
    <div
      className={surface.layered ? 'card-body surface--layered' : 'card-body'}
      {...attributes}
      style={{ ...rest, ...surface.style, padding, ...textLookStyle(text), ...accent?.style }}
    >
      {surface.layers}
      {withAccentBackdrop(accent, children)}
    </div>
  )
}

/**
 * Aksentpillene på en kortflate (§ 14.4). En gjennomsiktig pille ser kortets
 * ferdige flate, så teksten i den velges mot kortet og det som synes gjennom
 * det, og overskrifter med egen farge får det samme å regne mot. `null` når
 * aksentformateringen er heldekkende: da er alt nøyaktig som før.
 */
function cardAccentScope(
  theme: PresentationTheme,
  pill: Fill,
  card: SurfaceLayer,
  background: Fill,
): { style: CSSProperties; backdrop: AccentBackdrop } | null {
  const effect = accentEffect(theme)
  if (!accentSurfaceMode(effect)) return null
  const backdrop = { background, below: [card] }
  return { style: pillTokenStyle(pill, { effect, backdrop }), backdrop }
}

function withAccentBackdrop(scope: { backdrop: AccentBackdrop } | null, children: ReactNode): ReactNode {
  return scope ? <AccentBackdropProvider value={scope.backdrop}>{children}</AccentBackdropProvider> : children
}
