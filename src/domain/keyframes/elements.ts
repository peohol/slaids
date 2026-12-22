/**
 * Hierarkiet av elementer på en slide (§ 24.2 B): den eneste listen over hva
 * et nøkkelbilde kan styre. Editoren, agentene, valideringen og rendreren
 * bruker den samme.
 */

import { hasCardTitle, imagePanelOf, bodyOf } from '../content'
import { contentNames } from '../contentNames'
import { SECTION_SUBTITLE_NODE_ID, SECTION_TITLE_NODE_ID, TITLE_NODE_ID } from '../geometry'
import { collectContent } from '../layout'
import { isDocEmpty, titleAlign } from '../richdoc'
import type { LayoutNode, PresentationTheme, SectionSlide, Slide, TextAlign, TitleDoc, ZoneContent } from '../types'
import {
  captionElementId,
  cardBodyElementId,
  cardTitleElementId,
  cardTitleTextElementId,
  fieldElementId,
  titleTextElementId,
} from './elementIds'
import type { ElementClass, ElementId } from './types'

/** Hva elementet er i hierarkiet. Klassen (`ElementClass`) sier hva det støtter. */
export type ElementKind =
  | 'group'
  | 'content'
  | 'card-title'
  | 'card-title-text'
  | 'card-body'
  | 'field'
  | 'caption'
  | 'title'
  | 'section-title'
  | 'section-subtitle'
  | 'title-text'

export interface SlideElement {
  id: ElementId
  kind: ElementKind
  elementClass: ElementClass
  /** Elementet over, eller `null` øverst. */
  parentId: ElementId | null
  /** Innholdet elementet er eller er en del av. */
  contentId: string | null
  /**
   * Et annet element som er det samme visuelle objektet. Flaten viser bare
   * det andre, med egenskapene til begge, og det bærer dem de har felles: et
   * enslig delfelt peker på beholderen, teksten i en slidetittel uten pille på
   * tittelen, og en gruppe med ett barn på barnet – så en verdi på et enslig
   * kort aldri gjelder et nytt kort i gruppen. Kan gå i flere ledd.
   */
  sameAs: ElementId | null
  name: string
  /** Den ordinære justeringen, for elementene som har en justering. */
  ordinaryAlign: TextAlign | null
  /** Teksten er tom, så publikum ser ingenting av elementet uansett. */
  empty: boolean
}

/** Slidetypene som kan ha nøkkelbilder. */
export type KeyframedSlide = Extract<Slide, { kind: 'content' | 'section' }>

export function canHaveKeyframes(slide: Slide): slide is KeyframedSlide {
  return slide.kind === 'content' || slide.kind === 'section'
}

/** Om et innhold er et element: alt unntatt luft. Også video. */
export function isKeyframeContent(content: ZoneContent): boolean {
  return content.kind !== 'negative-space'
}

/** Et element der bare det som skiller det fra et vanlig, trenger å oppgis. */
function element(
  spec: Pick<SlideElement, 'id' | 'kind' | 'elementClass' | 'parentId' | 'name'> & Partial<SlideElement>,
): SlideElement {
  return { contentId: null, sameAs: null, ordinaryAlign: null, empty: false, ...spec }
}

function contentElements(content: ZoneContent, parentId: ElementId | null, name: string): SlideElement[] {
  const { id } = content
  const elements = [element({ id, kind: 'content', elementClass: 'object', parentId, contentId: id, name })]
  const titled = hasCardTitle(content)
  if (titled) {
    const panel = cardTitleElementId(id)
    elements.push(
      element({
        id: panel,
        kind: 'card-title',
        elementClass: 'card-title',
        parentId: id,
        contentId: id,
        name: 'Tittelpanel',
        ordinaryAlign: titleAlign(content.title),
      }),
      element({
        id: cardTitleTextElementId(id),
        kind: 'card-title-text',
        elementClass: 'text',
        parentId: panel,
        contentId: id,
        name: 'Titteltekst',
        empty: isDocEmpty(content.title),
      }),
      element({ id: cardBodyElementId(id), kind: 'card-body', elementClass: 'panel', parentId: id, contentId: id, name: 'Innhold' }),
    )
  }
  const inside = titled ? cardBodyElementId(id) : id
  const fields = bodyOf(content)?.subfields ?? []
  for (const [index, field] of fields.entries()) {
    elements.push(
      element({
        id: fieldElementId(id, field.id),
        kind: 'field',
        elementClass: 'text',
        parentId: inside,
        contentId: id,
        sameAs: content.kind === 'container' && fields.length === 1 ? id : null,
        name: fields.length === 1 ? 'Tekst' : `Delfelt ${index + 1}`,
        empty: isDocEmpty(field.doc),
      }),
    )
  }
  const caption = imagePanelOf(content)?.caption
  if (caption) {
    elements.push(
      element({
        id: captionElementId(id),
        kind: 'caption',
        elementClass: 'text',
        parentId: inside,
        contentId: id,
        name: 'Bildetekst',
        empty: isDocEmpty(caption.doc),
      }),
    )
  }
  return elements
}

function treeElements(root: LayoutNode): SlideElement[] {
  const names = contentNames(collectContent(root), isKeyframeContent)
  const visit = (node: LayoutNode, parentId: ElementId | null): SlideElement[] => {
    if (node.kind === 'leaf') {
      const { content } = node
      return content && isKeyframeContent(content) ? contentElements(content, parentId, names.get(content.id)!) : []
    }
    const below = node.children.flatMap((child) => visit(child, node.id))
    // En gruppe uten innhold under seg er bare luft, og ikke et element.
    if (below.length === 0) return []
    const children = below.filter((entry) => entry.parentId === node.id)
    return [
      element({
        id: node.id,
        kind: 'group',
        elementClass: 'object',
        parentId,
        name: `Gruppe med ${children.length === 1 ? '1 element' : `${children.length} elementer`}`,
        sameAs: children.length === 1 ? children[0].id : null,
      }),
      ...below,
    ]
  }
  return visit(root, null)
}

/** En tittellinje og teksten i den. */
function titleElements(
  title: Pick<SlideElement, 'id' | 'kind' | 'elementClass' | 'name'>,
  doc: TitleDoc,
  textIsTitle: boolean,
): SlideElement[] {
  const empty = isDocEmpty(doc)
  return [
    element({ ...title, parentId: null, ordinaryAlign: title.elementClass === 'title' ? titleAlign(doc) : null, empty }),
    element({
      id: titleTextElementId(title.id),
      kind: 'title-text',
      elementClass: 'text',
      parentId: title.id,
      sameAs: textIsTitle ? title.id : null,
      name: 'Tekst',
      empty,
    }),
  ]
}

function sectionElements(section: SectionSlide): SlideElement[] {
  return [
    ...titleElements({ id: SECTION_TITLE_NODE_ID, kind: 'section-title', elementClass: 'object', name: 'Tittel' }, section.title, false),
    ...titleElements(
      { id: SECTION_SUBTITLE_NODE_ID, kind: 'section-subtitle', elementClass: 'object', name: 'Undertittel' },
      section.subtitle,
      false,
    ),
  ]
}

/**
 * Alt et nøkkelbilde kan styre på sliden, i lesefølge og med hvert element
 * etter det over seg. Tom for slidetyper uten nøkkelbilder.
 *
 * Temaet avgjør bare om slidetittelen og teksten i den er samme objekt
 * (`sameAs`); uten det regnes tittelen som ren tekst, som i standardtemaet.
 */
export function slideElements(slide: Slide, theme?: Pick<PresentationTheme, 'slideTitleStyle'>): SlideElement[] {
  if (slide.kind === 'section') return sectionElements(slide)
  if (slide.kind !== 'content') return []
  const plainTitle = (theme?.slideTitleStyle ?? 'text') === 'text'
  const title = slide.title
    ? titleElements({ id: TITLE_NODE_ID, kind: 'title', elementClass: 'title', name: 'Slidetittel' }, slide.title, plainTitle)
    : []
  return [...title, ...treeElements(slide.root)]
}
