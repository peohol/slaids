/**
 * Hva som skjer i et nøkkelbilde, sagt med ord (§ 24.2 M).
 *
 * Det første beskrives som avvik fra den ordinære utformingen, de andre som
 * endringer fra det forrige. Bare egne verdier: hva publikum faktisk ser, sier
 * `resolvePose`.
 */

import { joinNames, quoted } from '../nameList'
import type { PresentationTheme, Slide } from '../types'
import { canHaveKeyframes, slideElements, type SlideElement } from './elements'
import { shownElement } from './levels'
import { poseOf, slidePoseAt } from './pose'
import type { ElementId, ElementPose, HorizontalEdge, SlidePose, VerticalEdge } from './types'

/** Et element som skifter tilstand, med de egne verdiene før og etter. */
export interface ElementChange {
  elementId: ElementId
  from: ElementPose
  to: ElementPose
}

/** Elementene som er ulike i de to tilstandene, i lesefølge. */
export function poseChanges(before: SlidePose, after: SlidePose): ElementChange[] {
  return [...after].flatMap(([elementId, to]) => {
    const from = before.get(elementId)
    const same = !from || (Object.keys(to) as (keyof ElementPose)[]).every((property) => from[property] === to[property])
    return same ? [] : [{ elementId, from, to }]
  })
}

/** Navnet på et element der hierarkiet rundt det ikke er synlig: «tittelpanelet i «Metode»». */
export function elementReference(elements: readonly SlideElement[], id: ElementId): string {
  const byId = new Map(elements.map((element) => [element.id, element]))
  const element = byId.get(shownElement(byId, id))
  if (!element) return 'ukjent element'
  const within = (part: string): string => `${part} i ${elementReference(elements, element.contentId ?? element.parentId!)}`
  switch (element.kind) {
    case 'content':
      return quoted(element.name)
    case 'group': {
      const names = groupContents(elements, element.id).map((content) => quoted(content.name))
      return `gruppen med ${joinNames(names)}`
    }
    case 'title':
      return 'slidetittelen'
    case 'section-title':
      return 'tittelen'
    case 'section-subtitle':
      return 'undertittelen'
    case 'title-text':
      return within('teksten')
    case 'card-title':
      return within('tittelpanelet')
    case 'card-title-text':
      return within('tittelteksten')
    case 'card-body':
      return within('innholdet')
    case 'caption':
      return within('bildeteksten')
    case 'field':
      return within(element.name === 'Tekst' ? 'teksten' : element.name.toLowerCase())
  }
}

function groupContents(elements: readonly SlideElement[], groupId: ElementId): SlideElement[] {
  return elements
    .filter((element) => element.parentId === groupId)
    .flatMap((element) => (element.kind === 'group' ? groupContents(elements, element.id) : [element]))
}

const EDGE_NAMES: Readonly<Record<HorizontalEdge | VerticalEdge, string>> = {
  left: 'venstre',
  right: 'høyre',
  top: 'øvre',
  bottom: 'nedre',
}
const ALIGN_NAMES = { left: 'til venstre', center: 'i midten', right: 'til høyre' } as const

const percent = (opacity: number): string => `${Math.round(opacity * 100)} %`

function offsetText({ x, y }: ElementPose): string {
  const edges = [x, y].flatMap((value) => (typeof value === 'string' ? [EDGE_NAMES[value]] : []))
  return edges.length > 0 ? `utenfor ${edges.join(' og ')} kant` : `til x ${x}, y ${y}`
}

/** Setningene endringen gir, med `{}` der navnet på elementet skal stå. */
function phrases({ from, to }: ElementChange, ordinaryAlign: SlideElement['ordinaryAlign'], initial: boolean): string[] {
  const result: string[] = []
  const say = (state: string, action: string) => result.push(initial ? state : action)
  if (from.opacity !== to.opacity) {
    const shown = percent(to.opacity)
    if (to.opacity === 0) say('{} er skjult', 'Skjul {}')
    else if (from.opacity > 0) say(`{} vises med ${shown}`, `Sett {} til ${shown}`)
    else result.push(to.opacity === 1 ? 'Vis {}' : `Vis {} med ${shown}`)
  }
  if (from.x !== to.x || from.y !== to.y) {
    const where = offsetText(to)
    say(`{} er flyttet ${where}`, to.x === 0 && to.y === 0 ? 'Flytt {} på plass' : `Flytt {} ${where}`)
  }
  if (from.align !== to.align) {
    const align = to.align ?? ordinaryAlign
    if (align) say(`{} står ${ALIGN_NAMES[align]}`, `Flytt {} ${align === 'center' ? 'til midten' : ALIGN_NAMES[align]}`)
  }
  if (from.panel !== to.panel) say('{} er nede', to.panel === 'down' ? 'Trekk ned {}' : 'Skyv opp {}')
  if (from.written !== to.written) say('{} er uskrevet', to.written ? 'Skriv {}' : 'Visk ut {}')
  return result
}

/**
 * Beskrivelsen av nøkkelbilde `index` (0 er det første), for eksempel «Vis
 * «Metode» · Sett «Mål» til 30 %». Tom når nøkkelbildet ikke finnes.
 */
export function describeKeyframe(slide: Slide, index: number, theme?: Pick<PresentationTheme, 'slideTitleStyle'>): string {
  const after = slidePoseAt(slide, index)
  if (!after || !canHaveKeyframes(slide)) return ''
  const initial = index === 0
  const before = initial ? poseOf(slide, {}) : slidePoseAt(slide, index - 1)!
  const elements = slideElements(slide, theme)
  const alignments = new Map(elements.map((element) => [element.id, element.ordinaryAlign]))
  const named = new Map<string, Set<string>>()
  for (const change of poseChanges(before, after)) {
    for (const phrase of phrases(change, alignments.get(change.elementId) ?? null, initial)) {
      named.set(phrase, (named.get(phrase) ?? new Set()).add(elementReference(elements, change.elementId)))
    }
  }
  const sentences = [...named].map(([phrase, names]) => phrase.replace('{}', () => joinNames([...names])))
  if (initial) return `Utgangstilstand: ${sentences.length > 0 ? sentences.join(' · ') : 'alt vises i vanlig utforming'}`
  return sentences.length > 0 ? sentences.join(' · ') : 'Ingen endring'
}
