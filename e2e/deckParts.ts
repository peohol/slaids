/** Byggeklossene testpresentasjonene deler. */

import type { AssetRef, RichDoc, TitledCardContent, UntitledCardContent } from '../src/domain/types'

/** Ett avsnitt per linje. */
export const paragraphs = (...lines: string[]): RichDoc => ({
  type: 'doc',
  content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
})

/** Kortet med `docs` i delfeltene sine, ett dokument per delfelt. */
export function withDocs<T extends UntitledCardContent | TitledCardContent>(card: T, ...docs: RichDoc[]): T {
  if (docs.length !== card.body.subfields.length) throw new Error('Ett dokument per delfelt')
  return { ...card, body: { ...card.body, subfields: card.body.subfields.map((field, index) => ({ ...field, doc: docs[index] })) } }
}

/** En liten SVG som bildeelement: går gjennom importens vanlige dør. */
export const IMAGE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">' +
  '<rect width="320" height="200" fill="#2f6fb0"/><circle cx="160" cy="100" r="60" fill="#f2c14e"/></svg>'

export const IMAGE_ASSET: AssetRef = {
  id: 'asset-trinn-bilde',
  name: 'sirkel.svg',
  mimeType: 'image/svg+xml',
  byteSize: new TextEncoder().encode(IMAGE_SVG).byteLength,
  width: 320,
  height: 200,
  isVector: true,
}

/** Filene til en presentasjon som viser bildet, til `openImportedDeck`. */
export const IMAGE_FILES = { [IMAGE_ASSET.id]: IMAGE_SVG }
