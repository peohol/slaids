/**
 * Rammene til elementene på en slide, og hvor langt de kan forskyves (§ 24.2 E).
 *
 * Rammen er boksen elementet tegnes i på sin ordinære plass, med skyggen når
 * det kaster en. Alt kommer fra den ene geometrien (`domain/geometry.ts`), så
 * redigeringsflaten, kommandoene og rendreren får de samme rammene.
 *
 * Bredden på en pille eller en fane kjenner bare rendreren, som gir den i
 * `measured`. Uten den er rammen den største boksen geometrien gir elementet:
 * Den omslutter alltid det som tegnes, så en grense den gir, aldri er trangere,
 * og et element aldri meldes skjult mens publikum ser det.
 */

import type { ShadowExtents } from '../boxShadow'
import { CARD_RADIUS, GEOMETRY_EPSILON, SLIDE_HEIGHT, SLIDE_WIDTH, SUBFIELD_DIVIDER_THICKNESS } from '../constants'
import { bodyOf, hasCardTitle } from '../content'
import {
  TITLE_NODE_ID,
  computeSectionGeometry,
  computeSlideGeometry,
  edgeTitleSide,
  resolveOptions,
  splitRect,
  type GeometryOptions,
  type SlideGeometry,
} from '../geometry'
import { collectLeaves } from '../layout'
import { cardShadowExtents, geometryForTheme, sectionGeometryForTheme, type ThemeMetrics } from '../metrics'
import type { CardBody, ContentSlide, PresentationTheme, Rect, TextAlign, ZoneContent } from '../types'
import {
  captionElementId,
  cardBodyElementId,
  cardTitleElementId,
  cardTitleTextElementId,
  fieldElementId,
  titleTextElementId,
} from './elementIds'
import { slideElements, type KeyframedSlide, type SlideElement } from './elements'
import type { ElementId, HorizontalEdge, SlidePose, VerticalEdge } from './types'

export type ElementFrames = ReadonlyMap<ElementId, Rect>

/** Det rammene regnes ut av, felles for alle slidene i et dekk. */
export interface FrameGeometry {
  options: GeometryOptions
  section: ReturnType<typeof sectionGeometryForTheme>
  shadow: ShadowExtents
}

/**
 * Grunnlaget for rammene i et tema. `options` er dekkets geometri
 * (`geometryForDeck`, i rendreren `useSlideGeometryOptions`), som også har
 * plassen logoen tar.
 */
export function frameGeometry(theme: PresentationTheme, options: GeometryOptions = geometryForTheme(theme)): FrameGeometry {
  return { options, section: sectionGeometryForTheme(theme), shadow: cardShadowExtents(theme) }
}

function withShadow(rect: Rect, shadow: ShadowExtents): Rect {
  return {
    x: rect.x - shadow.left,
    y: rect.y - shadow.top,
    width: rect.width + shadow.left + shadow.right,
    height: rect.height + shadow.top + shadow.bottom,
  }
}

function union(rects: readonly Rect[]): Rect {
  const x = Math.min(...rects.map((rect) => rect.x))
  const y = Math.min(...rects.map((rect) => rect.y))
  return {
    x,
    y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
  }
}

/** `rect` uten `top` øverst. */
function below(rect: Rect, top: number): Rect {
  return { ...rect, y: rect.y + top, height: Math.max(0, rect.height - top) }
}

function inset(rect: Rect, by: number): Rect {
  return { x: rect.x + by, y: rect.y + by, width: Math.max(0, rect.width - 2 * by), height: Math.max(0, rect.height - 2 * by) }
}

/**
 * Den største boksen hvert delfelt kan tegnes i.
 *
 * Tekst som ikke får plass, tegnes mindre, og da krymper polstringen og
 * luften mellom feltene med den. Hvert felts kanter flytter seg lineært med
 * dem, så boksen rundt ytterpunktene – med og uten polstring og luft –
 * omslutter feltet i enhver størrelse.
 */
function fieldBoxes(body: CardBody, area: Rect, tokens: ThemeMetrics, padding: number): Rect[] {
  const gap = 2 * tokens.subfieldGap + SUBFIELD_DIVIDER_THICKNESS
  const layouts = [0, padding].flatMap((pad) => [0, gap].map((between) => splitRect(inset(area, pad), body.axis, body.weights, between)))
  return body.subfields.map((_, index) => union(layouts.map((layout) => layout[index])))
}

/** Boksen tittelpanelet i et kort tegnes i, så bred den kan bli. */
function cardTitleBox(card: Rect, tokens: ThemeMetrics): Rect {
  const side = tokens.cardTitleInset / 2
  return {
    x: card.x + side,
    y: card.y,
    width: Math.max(0, card.width - 2 * side),
    // En fane går én hjørneradius ned bak innholdet.
    height: tokens.cardHeaderHeight + (tokens.titledCardStyle === 'tab' ? CARD_RADIUS : 0),
  }
}

/** Boksene i ett innhold, uten skygge. */
function contentBoxes(content: ZoneContent, rect: Rect, tokens: ThemeMetrics): Map<ElementId, Rect> {
  const boxes = new Map<ElementId, Rect>([[content.id, rect]])
  const titled = hasCardTitle(content)
  const inside = titled ? below(rect, tokens.cardBodyOffset) : rect
  if (titled) {
    const title = cardTitleBox(rect, tokens)
    boxes.set(cardTitleElementId(content.id), title)
    boxes.set(cardTitleTextElementId(content.id), title)
    boxes.set(cardBodyElementId(content.id), inside)
  }
  const body = bodyOf(content)
  if (body) {
    const fields = fieldBoxes(body, inside, tokens, content.kind === 'container' ? 0 : tokens.cardPadding)
    body.subfields.forEach((field, index) => boxes.set(fieldElementId(content.id, field.id), fields[index]))
  }
  // Bildeteksten står alltid inne i bildet.
  boxes.set(captionElementId(content.id), inside)
  return boxes
}

/**
 * Den største boksen slidetittelen kan tegnes i med justeringen `align`:
 * tittelsonen, og for en kantforankret pille også stykket ut til slidekanten.
 * Står logoen i tittelraden på den siden, er pillen en vanlig pille der (§ 24.2 H).
 */
function slideTitleBox(geometry: SlideGeometry, zone: Rect, options: GeometryOptions, align: TextAlign): Rect {
  const side = edgeTitleSide(options.titlePill, align)
  if (side === null || side === geometry.titleRow?.side) return zone
  if (side === 'left') return { ...zone, x: 0, width: zone.x + zone.width }
  return { ...zone, width: SLIDE_WIDTH - zone.x }
}

function slideBoxes(slide: ContentSlide, options: GeometryOptions, titleAlignment: TextAlign | null): Map<ElementId, Rect> {
  const geometry = computeSlideGeometry(slide, options)
  const { metrics } = resolveOptions(options)
  const boxes = new Map<ElementId, Rect>()
  if (geometry.titleRect && titleAlignment) {
    const title = slideTitleBox(geometry, geometry.titleRect, options, titleAlignment)
    boxes.set(TITLE_NODE_ID, title)
    boxes.set(titleTextElementId(TITLE_NODE_ID), title)
  }
  for (const leaf of collectLeaves(slide.root)) {
    const rect = geometry.rects.get(leaf.id)
    if (!leaf.content || !rect) continue
    for (const [id, box] of contentBoxes(leaf.content, rect, metrics)) boxes.set(id, box)
  }
  return boxes
}

/** Om elementet er en flate som kaster temaets skygge. */
function castsShadow(element: SlideElement, contents: ReadonlyMap<string, ZoneContent>, options: GeometryOptions): boolean {
  switch (element.kind) {
    case 'content':
      return contents.get(element.id)?.kind !== 'container'
    case 'card-title':
    case 'card-body':
    case 'section-title':
    case 'section-subtitle':
      return true
    case 'title':
      return !!options.titlePill
    default:
      return false
  }
}

/** Målte bokser i slidens koordinater, på ordinær plass, uten skygge og uten forskyvning. */
export type MeasuredBoxes = ReadonlyMap<ElementId, Rect>

/**
 * Rammen til hvert element på sliden, før forskyvning.
 *
 * `pose` avgjør bare hvor tittelen er justert; `null` er den ordinære
 * utformingen. `measured` er rendrerens mål av titlene, delfeltene og
 * bildetekstene i det nøkkelbildet; en målt pille gjelder også teksten i den.
 * Innhold og grupper følger alltid geometrien, også når de er målt.
 */
export function elementFrames(
  slide: KeyframedSlide,
  geometry: FrameGeometry,
  pose: SlidePose | null,
  measured?: MeasuredBoxes,
): ElementFrames {
  const elements = slideElements(slide)
  const titleElement = elements.find((element) => element.id === TITLE_NODE_ID)
  const alignment = pose?.get(TITLE_NODE_ID)?.align ?? titleElement?.ordinaryAlign ?? null
  const boxes = slide.kind === 'content' ? slideBoxes(slide, geometry.options, alignment) : null
  const contents = new Map(
    slide.kind === 'content' ? collectLeaves(slide.root).flatMap(({ content }) => (content ? [[content.id, content] as const] : [])) : [],
  )
  // En inndeling med én linje tegnes ulikt i editoren og for publikum, så en
  // umålt linje kan stå hvor som helst i høyden.
  const sectionArea = computeSectionGeometry(geometry.section).areaRect

  const frames = new Map<ElementId, Rect>()
  const children = new Map<ElementId, Rect[]>()
  // Barna før gruppen over dem, så gruppen kan omslutte dem.
  for (const element of [...elements].reverse()) {
    let frame: Rect
    if (element.kind === 'group') {
      frame = union(children.get(element.id)!)
    } else {
      const own = element.kind === 'content' ? undefined : (measured?.get(element.id) ?? parentMeasure(element, measured))
      const box = own ?? boxes?.get(element.id) ?? sectionArea
      frame = castsShadow(element, contents, geometry.options) ? withShadow(box, geometry.shadow) : box
    }
    frames.set(element.id, frame)
    if (element.parentId !== null) children.set(element.parentId, [...(children.get(element.parentId) ?? []), frame])
  }
  return new Map(elements.map((element) => [element.id, frames.get(element.id)!]))
}

/** En tittellinjes tekst står inne i pillen eller panelet sitt. */
function parentMeasure(element: SlideElement, measured: MeasuredBoxes | undefined): Rect | undefined {
  const isTitleText = element.kind === 'title-text' || element.kind === 'card-title-text'
  return isTitleText && element.parentId !== null ? measured?.get(element.parentId) : undefined
}

/* ------------------------------------------------------------------ *
 * Grenser
 * ------------------------------------------------------------------ */

export interface Offset {
  x: number
  y: number
}

export interface AxisLimits {
  min: number
  max: number
}

export interface OffsetLimits {
  x: AxisLimits
  y: AxisLimits
}

const NO_OFFSET: Offset = Object.freeze({ x: 0, y: 0 })

/**
 * Utover til hele px, så grensen selv alltid er et tall som kan lagres og som
 * setter elementet helt utenfor.
 */
function outwards(distance: number): number {
  return Math.ceil(distance - GEOMETRY_EPSILON)
}

function axisLimits(start: number, length: number, slideLength: number, above: number): AxisLimits {
  // `+ 0` gjør et negativt null til null.
  return {
    min: Math.min(0, -outwards(start + length) - above) + 0,
    max: Math.max(0, outwards(slideLength - start) - above) + 0,
  }
}

/**
 * Hvor langt et element selv kan forskyves: akkurat så langt at det er helt
 * utenfor den aktuelle kanten, når `above` er forskyvningen av alt over det.
 * Ingen forskyvning er alltid lov.
 */
export function offsetLimits(frame: Rect, above: Offset = NO_OFFSET): OffsetLimits {
  return {
    x: axisLimits(frame.x, frame.width, SLIDE_WIDTH, above.x),
    y: axisLimits(frame.y, frame.height, SLIDE_HEIGHT, above.y),
  }
}

/** Et tall eller et kantnavn som hele px innenfor grensene. */
export function offsetInPixels(value: number | HorizontalEdge | VerticalEdge, limits: AxisLimits): number {
  if (value === 'left' || value === 'top') return limits.min
  if (value === 'right' || value === 'bottom') return limits.max
  return Math.min(limits.max, Math.max(limits.min, value))
}

/** Om rammen, flyttet med `offset`, ligger helt utenfor sliden. */
export function isOutsideSlide(frame: Rect, offset: Offset): boolean {
  const x = frame.x + offset.x
  const y = frame.y + offset.y
  return (
    x + frame.width <= GEOMETRY_EPSILON ||
    y + frame.height <= GEOMETRY_EPSILON ||
    x >= SLIDE_WIDTH - GEOMETRY_EPSILON ||
    y >= SLIDE_HEIGHT - GEOMETRY_EPSILON
  )
}
