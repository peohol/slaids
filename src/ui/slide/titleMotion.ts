/**
 * Å flytte en tittel fra én justering til en annen (§ 24.2 H).
 *
 * Tittelen er alt tegnet med justeringen den skal ende i. Her regnes det ut
 * hvor mye den må forskyves, og for en slidepille hvilken form den må ha, for å
 * se ut som der den kommer fra. Teksten måles én gang, før bevegelsen
 * begynner, og verken bredden på den, skriften eller et panel endres underveis.
 */

import type { TextAlign } from '../../domain/types'
import { inkWidth } from './poseMeasure'
import { ALIGN_SHARE, type TitleShape, type TitleShapes } from './slideTitleShape'

const ALIGNMENTS = ['left', 'center', 'right'] as const satisfies readonly TextAlign[]

/**
 * En justering, eller et sted mellom flere når en bevegelse er avbrutt: hvor
 * mye av venstre, midten og høyre. Summen er 1.
 */
export type AlignMix = readonly number[]

export const alignMix = (align: TextAlign): AlignMix => ALIGNMENTS.map((one) => (one === align ? 1 : 0))

/** Verdien `of` har for blandingen. */
const mixed = (mix: AlignMix, of: (align: TextAlign) => number): number =>
  ALIGNMENTS.reduce((sum, align, index) => sum + mix[index] * of(align), 0)

const share = (mix: AlignMix): number => mixed(mix, (align) => ALIGN_SHARE[align])

/** Én animasjon: `add` legger seg til plassen elementet har fra før. */
export interface TitleMove {
  element: HTMLElement
  keyframes: Keyframe[]
  composite: CompositeOperation
}

function slide(element: HTMLElement, distance: number): TitleMove[] {
  if (Math.abs(distance) < 0.01) return []
  return [{ element, keyframes: [{ translate: `${distance}px 0px` }, { translate: '0px 0px' }], composite: 'add' }]
}

/** Teksten i en boks den ikke fyller. */
function textMoves(box: HTMLElement, distance: number): TitleMove[] {
  const text = box.querySelector<HTMLElement>('.rich-doc')
  return text ? slide(text, distance * Math.max(0, text.offsetWidth - inkWidth(text))) : []
}

/** Tittelpanelet i et kort. Er det smalere enn kortet, flyttes hele panelet; ellers bare teksten. */
export function cardTitleMoves(header: HTMLElement, from: AlignMix, to: AlignMix): TitleMove[] {
  const distance = share(from) - share(to)
  const { marginLeft, marginRight } = getComputedStyle(header)
  const room = (header.parentElement?.clientWidth ?? 0) - (parseFloat(marginLeft) || 0) - (parseFloat(marginRight) || 0)
  return [...slide(header, distance * Math.max(0, room - header.offsetWidth)), ...textMoves(header, distance)]
}

/** Slidetittelen: teksten i tittelsonen, eller pillen med plass, polstring og ender. */
export function slideTitleMoves(title: HTMLElement, shapes: TitleShapes | null, from: AlignMix, to: AlignMix): TitleMove[] {
  if (title.matches('.slide-title')) return textMoves(title, share(from) - share(to))
  const pill = title.querySelector<HTMLElement>('.title-pill')
  if (!pill || !shapes) return []
  // Bredden er tekstens, uten polstringen (`SlideTitle`).
  const text = parseFloat(getComputedStyle(pill).width)
  if (!(text >= 0)) return []
  const shape = (mix: AlignMix): TitleShape => {
    const at = (key: keyof TitleShape): number => mixed(mix, (align) => shapes(align, text)[key])
    return {
      left: at('left'),
      width: at('width'),
      paddingLeft: at('paddingLeft'),
      paddingRight: at('paddingRight'),
      roundLeft: at('roundLeft'),
      roundRight: at('roundRight'),
    }
  }
  const start = shape(from)
  const end = shape(to)
  const radius = pill.offsetHeight / 2
  // Sonen legger pillen etter målets justering også mens den er smalere eller bredere.
  const laidOut = end.left + (end.width - start.width) * share(to)
  // Bredden animeres ikke: teksten er like bred hele veien, og polstringen gir resten.
  const frame = ({ paddingLeft, paddingRight, roundLeft, roundRight }: TitleShape, distance: number): Keyframe => ({
    translate: `${distance}px 0px`,
    flexShrink: '0',
    paddingLeft: `${paddingLeft}px`,
    paddingRight: `${paddingRight}px`,
    borderRadius: [roundLeft, roundRight, roundRight, roundLeft].map((round) => `${round * radius}px`).join(' '),
  })
  return [{ element: pill, keyframes: [frame(start, start.left - laidOut), frame(end, 0)], composite: 'replace' }]
}
