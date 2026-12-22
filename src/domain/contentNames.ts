/**
 * Navnet et innhold på en slide vises med, i editoren og for agentene.
 *
 * Det korttittelen sier, ellers bildeteksten eller første tekstlinje
 * (forkortet), ellers typen.
 */

import { CONTENT_KIND_LABELS } from './content'
import { docToPlainText } from './richdoc'
import type { CardBody, ZoneContent, ZoneContentKind } from './types'

const LABEL_MAX_CHARS = 32

function shorten(text: string): string {
  const line = text.split('\n').map((part) => part.trim()).find((part) => part !== '') ?? ''
  const chars = [...line]
  return chars.length > LABEL_MAX_CHARS ? `${chars.slice(0, LABEL_MAX_CHARS - 1).join('').trimEnd()}…` : line
}

function bodyText(body: CardBody): string {
  for (const field of body.subfields) {
    const text = shorten(docToPlainText(field.doc))
    if (text) return text
  }
  return ''
}

function contentText(content: ZoneContent): string {
  switch (content.kind) {
    case 'titled-card':
    case 'titled-image-card': {
      const title = shorten(docToPlainText(content.title))
      if (title) return title
      return content.kind === 'titled-image-card' ? shorten(docToPlainText(content.image.caption?.doc)) : bodyText(content.body)
    }
    case 'image':
      return shorten(docToPlainText(content.image.caption?.doc))
    case 'untitled-card':
    case 'container':
      return bodyText(content.body)
    default:
      return ''
  }
}

/** Navnet et element har når det ikke har noen tekst: typen. */
const UNNAMED_LABELS: Partial<Record<ZoneContentKind, string>> = {
  'untitled-card': 'Kort uten tekst',
  'titled-card': 'Kort uten tekst',
  container: 'Beholder uten tekst',
  image: 'Bilde',
  'titled-image-card': 'Bildekort',
}

function contentName(content: ZoneContent): string {
  return contentText(content) || UNNAMED_LABELS[content.kind] || CONTENT_KIND_LABELS[content.kind]
}

/**
 * Navnet på hvert innhold, etter innholdets id. To innhold som ellers ville
 * hett det samme – to tomme kort, to like titler – får et løpenummer i
 * lesefølge («Kort uten tekst 1», «Kort uten tekst 2»), så en beskrivelse
 * aldri nevner to ulike elementer med samme navn. Bare innhold som er et
 * element (`isElement`), teller med.
 */
export function contentNames(
  contents: readonly ZoneContent[],
  isElement: (content: ZoneContent) => boolean,
): ReadonlyMap<string, string> {
  const base = new Map(contents.map((content) => [content.id, contentName(content)]))
  const counts = new Map<string, number>()
  for (const content of contents.filter(isElement)) {
    const name = base.get(content.id)!
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const names = new Map<string, string>()
  const seen = new Map<string, number>()
  for (const content of contents) {
    const name = base.get(content.id)!
    if (!isElement(content) || (counts.get(name) ?? 0) < 2) {
      names.set(content.id, name)
      continue
    }
    const number = (seen.get(name) ?? 0) + 1
    seen.set(name, number)
    names.set(content.id, `${name} ${number}`)
  }
  return names
}
