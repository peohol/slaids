/**
 * Fra tilstanden i et nøkkelbilde til det som står i DOM-en (§ 24.2 H).
 *
 * Hvert innhold og hver tittellinje har én **boks** på sliden: sonen
 * (`.slide-zone`), tittelsonen eller pillen. Alt et nøkkelbilde sier om det som
 * er i boksen, settes på boksen selv – forskyvningen som `translate`, og
 * opasitetene som CSS-egenskaper, én per nivå. `slide.css` («Nøkkelbilder»)
 * ganger dem der de tegnes. Ingenting settes på delene inni: innholdet i en
 * sone overvåkes av forminskingen (`ZoneFitBox`), som ellers ville målt på nytt
 * for hvert nøkkelbilde.
 *
 * Grupper tegner ingenting selv. Hver boks har derfor nivåene over seg som egne
 * egenskaper, så en gruppe og et kort med ulik varighet animeres hver for seg.
 */

import type { CSSProperties } from 'react'
import { slideElements, type KeyframedSlide } from '../../domain/keyframes/elements'
import type { ElementId, ResolvedElement, ResolvedPose, SlidePose } from '../../domain/keyframes/types'
import type { TextAlign } from '../../domain/types'

/** Klassen boksene har på en slide som vises i et nøkkelbilde. */
export const POSE_BOX_CLASS = 'pose-box'

/** Det en tegnet opasitet kan være: helt vist, nedtonet eller borte for publikum. */
export type ShownState = 'visible' | 'partial' | 'hidden'

/** Attributtene et element i et nøkkelbilde har. Testkroker, og stilarkets nøkkel. */
export interface ElementAttributes {
  'data-element-id'?: ElementId
  'data-element-state'?: ShownState
  /** Justeringen nøkkelbildet gir en tittel, når den er en annen enn den ordinære. */
  'data-pose-align'?: TextAlign
  /** `false` når teksten ikke er skrevet ennå. Plassen den tar, er den samme. */
  'data-element-written'?: false
  inert?: boolean
  'aria-hidden'?: boolean
}

/** Attributtene som skifter med nøkkelbildet uten at noe skal måles på nytt. */
const STATE_ATTRIBUTES = new Set(['data-element-state', 'data-pose-align', 'data-element-written', 'inert', 'aria-hidden'])

/** Om en endring i DOM-en bare er et nytt nøkkelbilde, og ikke nytt innhold. */
export function isPoseChange(record: MutationRecord): boolean {
  return record.type === 'attributes' && STATE_ATTRIBUTES.has(record.attributeName ?? '')
}

/** Egenskapen opasiteten til nivå `index` står i, regnet fra den ytterste gruppen. */
export const levelProperty = (index: number): string => `--slaids-level-${index}`

/** Egenskapen opasiteten til delfelt `index` står i. */
export const fieldProperty = (index: number): string => `--slaids-part-field-${index}`

/** Hvor langt oppe tittelpanelet i boksen er: 1 er oppe, 0 er helt bak innholdet. */
export const PANEL_PROPERTY = '--slaids-panel-up'

/**
 * Klassen til en tekst med aksentpiller som har filter mot det bak seg (§ 14.4).
 * Opasitet og beskjæring på en forfader ville tatt effekten fra dem, så
 * stilarket og skrivingen legger begge deler på lagene i hver pille.
 */
export const PILL_DOC_CLASS = 'rich-doc--pills'

/**
 * Klassen til et sitat eller en tabell med en slik pille i, og til hver del av
 * tabellen. Den tones og beskjæres ikke selv, bare det som er i den.
 */
export const OPEN_CLASS = 'rd-open'

/** Egenskapen beskjæringen av lagene i en slik pille står i mens den skrives. */
export const WRITTEN_PROPERTY = '--slaids-written-clip'

/** 1 når rammen til en åpen celle, eller merket til et åpent sitat, er skrevet. Ellers 0. */
export const REACHED_PROPERTY = '--slaids-reached'

/** En boks, og hva i hierarkiet som virker på den. */
export interface PoseBox {
  /** Innholdet eller tittellinjen boksen er. */
  id: ElementId
  /** Gruppene over, ytterst først, og til slutt elementet selv. */
  levels: readonly ElementId[]
  /** Delene inni boksen, og egenskapen hver av dem har opasiteten sin i. */
  parts: ReadonlyMap<ElementId, string>
}

export type PoseBoxes = ReadonlyMap<ElementId, PoseBox>

/** Boksene på sliden, i lesefølge. */
export function poseBoxes(slide: KeyframedSlide): PoseBoxes {
  const groups = new Map<ElementId, readonly ElementId[]>()
  const boxes = new Map<ElementId, PoseBox & { parts: Map<ElementId, string> }>()
  let fields = 0
  for (const { id, kind, parentId, contentId } of slideElements(slide)) {
    const above = (parentId !== null && groups.get(parentId)) || []
    const box = boxes.get(contentId ?? parentId ?? '')
    switch (kind) {
      case 'group':
        groups.set(id, [...above, id])
        break
      case 'content':
      case 'title':
      case 'section-title':
      case 'section-subtitle':
        boxes.set(id, { id, levels: [...above, id], parts: new Map() })
        fields = 0
        break
      case 'card-title':
        box?.parts.set(id, '--slaids-part-title')
        break
      case 'card-title-text':
      case 'title-text':
        box?.parts.set(id, '--slaids-part-text')
        break
      case 'card-body':
        box?.parts.set(id, '--slaids-part-body')
        break
      case 'caption':
        box?.parts.set(id, '--slaids-part-caption')
        break
      case 'field':
        box?.parts.set(id, fieldProperty(fields))
        fields += 1
        break
    }
  }
  return boxes
}

function shownState({ hidden, opacity }: ResolvedElement): ShownState {
  if (hidden) return 'hidden'
  return opacity < 1 ? 'partial' : 'visible'
}

/**
 * Et skjult element beholder plassen, men kan verken trykkes, få fokus eller
 * leses opp – fra det øyeblikket overgangen begynner. Det samme gjelder en tekst
 * som ikke er skrevet. Skrives den, er hele teksten der fra første tegn.
 */
export function elementAttributes(id: ElementId, pose: SlidePose, resolved: ResolvedPose): ElementAttributes {
  const element = resolved.get(id)
  if (!element) return {}
  const unwritten = pose.get(id)?.written === false
  return {
    'data-element-id': id,
    'data-element-state': shownState(element),
    ...(unwritten && { 'data-element-written': false as const }),
    ...((element.hidden || unwritten) && { inert: true, 'aria-hidden': true }),
  }
}

/** Selve teksten i et element som kan skrives: elementet selv, eller teksten i delfeltet eller bildeteksten. */
export function writtenText(element: HTMLElement | undefined): HTMLElement | null {
  if (!element) return null
  return element.matches('.rich-doc') ? element : element.querySelector<HTMLElement>('.rich-doc')
}

/** Boksens stil i nøkkelbildet. Ordinære verdier skrives ikke. */
export function poseBoxStyle(box: PoseBox, pose: SlidePose, resolved: ResolvedPose): CSSProperties {
  const style: Record<string, string | number> = {
    '--slaids-factor': `calc(${box.levels.map((_, index) => `var(${levelProperty(index)}, 1)`).join(' * ')})`,
  }
  const setOpacity = (id: ElementId, property: string): void => {
    const opacity = pose.get(id)?.opacity ?? 1
    if (opacity !== 1) style[property] = opacity
  }
  box.levels.forEach((id, index) => setOpacity(id, levelProperty(index)))
  for (const [id, property] of box.parts) {
    setOpacity(id, property)
    if (pose.get(id)?.panel === 'down') style[PANEL_PROPERTY] = 0
  }
  const { x, y } = resolved.get(box.id) ?? { x: 0, y: 0 }
  if (x !== 0 || y !== 0) style.translate = `${x}px ${y}px`
  return style as CSSProperties
}

/** Delfeltets opasitet, lest fra boksen. Den samme teksten i alle nøkkelbilder. */
export function fieldPoseStyle(index: number): CSSProperties {
  return { '--slaids-field': `var(${fieldProperty(index)}, 1)` } as CSSProperties
}

/** En delestrek hører til feltene på begge sider, og er aldri tydeligere enn den svakeste av dem. */
export function dividerPoseStyle(boundary: number): CSSProperties {
  return {
    '--slaids-field': `min(var(${fieldProperty(boundary)}, 1), var(${fieldProperty(boundary + 1)}, 1))`,
  } as CSSProperties
}
