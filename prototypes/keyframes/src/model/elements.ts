/**
 * Elementhierarkiet på en slide, lest av den ordinære sliden. Ingenting lagres:
 * id-ene er slidens egne (innhold, delingsnoder og delfelt).
 *
 * En endesone og innholdet i den er samme ting for øyet, så de er ett element.
 */

import { CONTENT_KIND_LABELS } from '../../../../src/domain/content'
import { docToPlainText, isDocEmpty } from '../../../../src/domain/richdoc'
import type { CardBody, ContentSlide, LayoutNode, RichDoc, SectionSlide, Slide, ZoneContent } from '../../../../src/domain/types'
import type { ElementDef, ElementKind, PresetFamily, Property } from './types'

export type ElementTree = ReadonlyMap<string, ElementDef>

const OBJECT: readonly Property[] = ['opacity', 'offset', 'timing']
const TEXT: readonly Property[] = ['opacity', 'text', 'timing']
const SURFACE: readonly Property[] = ['opacity', 'timing']

const CAPABILITIES: Record<ElementKind, { properties: readonly Property[]; family: PresetFamily }> = {
  group: { properties: OBJECT, family: 'object' },
  card: { properties: OBJECT, family: 'object' },
  container: { properties: OBJECT, family: 'object' },
  image: { properties: OBJECT, family: 'object' },
  video: { properties: OBJECT, family: 'object' },
  title: { properties: ['opacity', 'offset', 'align', 'timing'], family: 'title' },
  'title-text': { properties: TEXT, family: 'text' },
  panel: { properties: ['opacity', 'panel', 'align', 'timing'], family: 'panel' },
  'panel-text': { properties: TEXT, family: 'text' },
  body: { properties: SURFACE, family: 'surface' },
  field: { properties: TEXT, family: 'text' },
  caption: { properties: TEXT, family: 'text' },
}

function excerpt(doc: RichDoc | null | undefined, max = 26): string {
  const text = docToPlainText(doc).replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

function named(name: string, text: string): string {
  return text ? `${name} «${text}»` : name
}

export const TITLE_ID = 'title'
export const SUBTITLE_ID = 'subtitle'
export const textOf = (id: string): string => `${id}/tekst`
export const panelOf = (contentId: string): string => `${contentId}/tittelpanel`
export const bodyOf = (contentId: string): string => `${contentId}/innhold`
export const captionOf = (contentId: string): string => `${contentId}/bildetekst`

class TreeBuilder {
  readonly elements = new Map<string, ElementDef>()

  add(id: string, kind: ElementKind, label: string, parent: string | null, extra: Partial<ElementDef> = {}): string {
    this.elements.set(id, { id, kind, label, parent, children: [], ...CAPABILITIES[kind], ...extra })
    if (parent) this.elements.get(parent)?.children.push(id)
    return id
  }

  fields(body: CardBody, parent: string, nodeId: string): void {
    const single = body.subfields.length === 1
    body.subfields.forEach((field, fieldIndex) => {
      const label = single ? 'Tekst' : named(`Delfelt ${fieldIndex + 1}`, excerpt(field.doc, 18))
      this.add(field.id, 'field', label, parent, { nodeId, fieldIndex })
    })
  }

  content(content: ZoneContent, parent: string | null, nodeId: string): void {
    const name = CONTENT_KIND_LABELS[content.kind]
    const zone = { nodeId }
    switch (content.kind) {
      case 'negative-space':
        return
      case 'video':
        this.add(content.id, 'video', name, parent, zone)
        return
      case 'image':
        this.add(content.id, 'image', name, parent, zone)
        if (content.image.caption) this.add(captionOf(content.id), 'caption', 'Bildetekst', content.id, zone)
        return
      case 'container':
      case 'untitled-card': {
        const kind = content.kind === 'container' ? 'container' : 'card'
        const text = excerpt(content.body.subfields[0]?.doc, 20)
        this.add(content.id, kind, named(kind === 'card' ? 'Kort' : 'Tekst', text), parent, zone)
        this.fields(content.body, content.id, nodeId)
        return
      }
      case 'titled-card':
      case 'titled-image-card': {
        const isImage = content.kind === 'titled-image-card'
        this.add(content.id, 'card', named(isImage ? 'Bildekort' : 'Kort', excerpt(content.title)), parent, zone)
        const panel = this.add(panelOf(content.id), 'panel', 'Tittelpanel', content.id, zone)
        this.add(textOf(panel), 'panel-text', 'Titteltekst', panel, zone)
        const body = this.add(bodyOf(content.id), 'body', isImage ? 'Bildet' : 'Innholdspanel', content.id, zone)
        if (content.kind === 'titled-card') this.fields(content.body, body, nodeId)
        else if (content.image.caption) this.add(captionOf(content.id), 'caption', 'Bildetekst', body, zone)
      }
    }
  }

  node(node: LayoutNode, parent: string | null, label: string): void {
    if (node.kind === 'leaf') {
      if (node.content) this.content(node.content, parent, node.id)
      return
    }
    const group = this.add(node.id, 'group', label, parent, { nodeId: node.id })
    const word = node.axis === 'x' ? 'Kolonne' : 'Rad'
    node.children.forEach((child, index) => this.node(child, group, `${word} ${index + 1}`))
  }
}

function contentElements(slide: ContentSlide): ElementTree {
  const tree = new TreeBuilder()
  if (slide.title && !isDocEmpty(slide.title)) {
    tree.add(TITLE_ID, 'title', named('Slidetittel', excerpt(slide.title)), null)
    tree.add(textOf(TITLE_ID), 'title-text', 'Titteltekst', TITLE_ID)
  }
  tree.node(slide.root, null, 'Alt innhold')
  return tree.elements
}

function sectionElements(slide: SectionSlide): ElementTree {
  const tree = new TreeBuilder()
  for (const [id, doc, name] of [
    [TITLE_ID, slide.title, 'Tittel'],
    [SUBTITLE_ID, slide.subtitle, 'Undertittel'],
  ] as const) {
    if (isDocEmpty(doc)) continue
    // Linjene på en forside står alltid midtstilt, så de har ingen justering.
    tree.add(id, 'title', named(name, excerpt(doc)), null, { properties: OBJECT, family: 'object' })
    tree.add(textOf(id), 'title-text', 'Tekst', id)
  }
  return tree.elements
}

const cache = new WeakMap<Slide, ElementTree>()

export function elementsOf(slide: Slide): ElementTree {
  let tree = cache.get(slide)
  if (!tree) {
    tree = slide.kind === 'content' ? contentElements(slide) : slide.kind === 'section' ? sectionElements(slide) : new Map()
    cache.set(slide, tree)
  }
  return tree
}

/** Fra det ytterste nivået ned til elementet selv. */
export function pathTo(tree: ElementTree, id: string): ElementDef[] {
  const path: ElementDef[] = []
  for (let element = tree.get(id); element; element = element.parent ? tree.get(element.parent) : undefined) path.unshift(element)
  return path
}

export function isWithin(tree: ElementTree, id: string, ancestor: string): boolean {
  return pathTo(tree, id).some((element) => element.id === ancestor)
}

/** Objektet elementet hører til: kortet, bildet eller tittelen, aldri en gruppe. */
export function objectOf(tree: ElementTree, id: string): string {
  return pathTo(tree, id).find((element) => element.kind !== 'group')?.id ?? id
}

/** Det nærmeste nivået som kan forskyves: et tittelpanel dras som hele kortet sitt. */
export function movableOf(tree: ElementTree, id: string): string | null {
  return pathTo(tree, id).reverse().find((element) => element.properties.includes('offset'))?.id ?? null
}

/** Uten elementer som ligger inni et annet i listen, så ingen flyttes eller dempes dobbelt. */
export function outermost(tree: ElementTree, ids: readonly string[]): string[] {
  return ids.filter((id) => !pathTo(tree, id).some((element) => element.id !== id && ids.includes(element.id)))
}

/** Objektene som avdekkes ett og ett: innholdet i leserekkefølge, uten slidetittelen. */
export function revealOrder(tree: ElementTree): string[] {
  const objects = [...tree.values()].filter((element) => element.kind !== 'group' && objectOf(tree, element.id) === element.id)
  const content = objects.filter((element) => element.kind !== 'title')
  return (content.length > 0 ? content : objects).map((element) => element.id)
}
