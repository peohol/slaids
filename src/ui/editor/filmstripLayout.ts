/**
 * Filmstripens mål: hvor store miniatyrene er, og hvor listen skal stå. Rene
 * funksjoner av plassen de får.
 */

import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../domain/constants'
import type { ContainerBox } from '../slide/useFitScale'

/**
 * The desktop strip's thumbnail, and the narrowest one anywhere.
 *
 * It is a column beside the stage there, so its width is a constant: the strip
 * has exactly as much room as `--filmstrip-width` gives it, whatever the deck.
 */
export const THUMB_WIDTH = 168

/** Miniatyren til et nøkkelbilde i stripen. */
const KEYFRAME_WIDTH = 148

/** The space between entries. Set from here so the arithmetic below owns it. */
export const STRIP_GAP = 10

/**
 * How much of the overview a single thumbnail may fill before the list starts
 * using columns instead.
 *
 * Not a taste: a page that fills the whole overview hides the fact that there
 * is anything under it, and the one thing a slide overview has to show is that
 * the deck goes on.
 */
const MAX_THUMB_SHARE = 0.6

export interface StripLayout {
  columns: number
  /** How wide each thumbnail is drawn, in CSS pixels. */
  width: number
}

/**
 * The overview's shape, from the room it actually has.
 *
 * Upright, a phone's panel is narrower than one thumbnail's comfortable height
 * allows, so the answer is one column of full-width pages. On its side the same
 * panel is wide and short, and the same rule answers with four smaller ones.
 * Nothing here is a breakpoint or a device: it is the box, divided until a page
 * fits in it twice over.
 */
export function stripLayout(box: ContainerBox): StripLayout {
  // Nothing measured yet: the desktop's own column, which is also the answer
  // for every surface until the observer reports one.
  if (box.width <= 0 || box.height <= 0) return { columns: 1, width: THUMB_WIDTH }
  const widest = box.height * MAX_THUMB_SHARE * (SLIDE_WIDTH / SLIDE_HEIGHT)
  const perColumn = (columns: number): number => (box.width - STRIP_GAP * (columns - 1)) / columns
  // Divide until a page is short enough to leave the next row showing — but
  // never into columns narrower than the strip draws one.
  let columns = 1
  while (perColumn(columns) > widest && perColumn(columns + 1) >= THUMB_WIDTH) columns += 1
  return { columns, width: perColumn(columns) }
}

/**
 * Hvor brede nøkkelbildenes miniatyrer er. Ved siden av dem står nummeret og
 * menyen. Stripen har nettopp plass til det; i oversikten fyller slidens egen
 * miniatyr hele bredden, så der er nøkkelbildene halvparten så store.
 */
export const keyframeWidth = (slideWidth: number, overview: boolean): number => (overview ? slideWidth / 2 : KEYFRAME_WIDTH)

/** Where a scroll box and one of its entries currently are, in CSS pixels. */
export interface ScrollGeometry {
  /** The box's current `scrollTop`. */
  scrollTop: number
  /** How much of the content the box shows at once (`clientHeight`). */
  viewHeight: number
  /** The whole content's height (`scrollHeight`). */
  contentHeight: number
  /** The entry's top, measured from the top of the box's visible area. */
  itemTop: number
  itemHeight: number
}

/**
 * The `scrollTop` that puts an entry in the middle of its scroll box — or as
 * near the middle as the box can get, when the entry is so close to either end
 * that centring it would mean scrolling past the content.
 */
export function centredScrollTop(geometry: ScrollGeometry): number {
  const { scrollTop, viewHeight, contentHeight, itemTop, itemHeight } = geometry
  const target = scrollTop + itemTop + itemHeight / 2 - viewHeight / 2
  return Math.min(Math.max(0, target), Math.max(0, contentHeight - viewHeight))
}
