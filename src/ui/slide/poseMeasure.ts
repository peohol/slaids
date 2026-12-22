/**
 * Målene bare den tegnede sliden kjenner (§ 24.2 E): hvor brede titler, faner,
 * delfelt og bildetekster faktisk er. `elementFrames` bruker dem i stedet for
 * den største boksen geometrien gir.
 *
 * Boksene er i slidens koordinater på ordinær plass, altså uten forskyvningen
 * elementet har nå, også midt i en bevegelse. De leses fra tegningen, så
 * skaleringen på skjermen regnes bort.
 */

import { SLIDE_WIDTH } from '../../domain/constants'
import type { MeasuredBoxes } from '../../domain/keyframes/offsets'
import type { ElementId } from '../../domain/keyframes/types'
import type { Rect } from '../../domain/types'
import { POSE_BOX_CLASS } from './elementPose'

/** Slidens eget element i `root`: `root` selv, eller det første i den. */
function slideElement(root: HTMLElement): HTMLElement | null {
  return root.matches('.slide') ? root : root.querySelector<HTMLElement>('.slide')
}

/** Forskyvningen boksen er tegnet med akkurat nå. */
function drawnOffset(box: Element): { x: number; y: number } {
  const [x = 0, y = 0] = getComputedStyle(box).translate.split(' ').map((part) => parseFloat(part) || 0)
  return { x, y }
}

/** Rammen rundt selve teksten i en tittel, uansett hvor bred boksen dens er. */
function inkRect(text: HTMLElement): DOMRect | null {
  const range = document.createRange()
  range.selectNodeContents(text.firstElementChild ?? text)
  return range.getBoundingClientRect?.() ?? null
}

/** Bredden av teksten i en tittel, i px av boksen den står i. */
export function inkWidth(text: HTMLElement): number {
  const unit = text.getBoundingClientRect().width / text.offsetWidth || 1
  return (inkRect(text)?.width ?? 0) / unit
}

/** Boksen elementet tegnes i. En tittel uten pille er selve teksten, ikke hele tittelsonen. */
function drawnRect(element: HTMLElement): DOMRect | null {
  if (element.matches('.slide-title-zone')) return element.querySelector('.title-pill')?.getBoundingClientRect() ?? null
  if (!element.matches('.slide-title')) return element.getBoundingClientRect()
  const text = element.querySelector<HTMLElement>('.rich-doc')
  return text && inkRect(text)
}

/** Bredden slidetittelens tekst tegnes med, i slidens px. 0 uten slidetittel. */
export function measureTitleText(root: HTMLElement): number {
  const text = slideElement(root)?.querySelector<HTMLElement>('.slide-title .rich-doc')
  return text ? inkWidth(text) : 0
}

/**
 * Mål elementene i `root`, som holder én slide tegnet i et nøkkelbilde.
 * `ids` begrenser målingen; ellers måles alt geometrien ikke kjenner bredden på.
 * Teksten i en tittel måles ikke for seg: den har rammen til pillen eller panelet.
 */
export function measureElements(root: HTMLElement, ids?: ReadonlySet<ElementId>): MeasuredBoxes {
  const measured = new Map<ElementId, Rect>()
  const slide = slideElement(root)
  const page = slide?.getBoundingClientRect()
  if (!slide || !page || page.width === 0) return measured
  const unit = page.width / SLIDE_WIDTH
  for (const element of slide.querySelectorAll<HTMLElement>('[data-element-id]:not(.slide-zone, .rich-doc)')) {
    const id = element.dataset.elementId!
    if (ids && !ids.has(id)) continue
    const rect = drawnRect(element)
    const box = element.closest(`.${POSE_BOX_CLASS}`)
    if (!rect || rect.width === 0 || !box) continue
    const offset = drawnOffset(box)
    measured.set(id, {
      x: (rect.left - page.left) / unit - offset.x,
      y: (rect.top - page.top) / unit - offset.y,
      width: rect.width / unit,
      height: rect.height / unit,
    })
  }
  return measured
}

/** Under dette (slide-px) er to mål det samme. */
const SAME_MEASURE = 0.05

export function sameMeasures(a: MeasuredBoxes, b: MeasuredBoxes): boolean {
  if (a.size !== b.size) return false
  return [...a].every(([id, one]) => {
    const other = b.get(id)
    return other !== undefined && (['x', 'y', 'width', 'height'] as const).every((key) => Math.abs(one[key] - other[key]) < SAME_MEASURE)
  })
}
