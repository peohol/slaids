/**
 * Håndtakene på en markert sones kanter (`zoneEdges`).
 *
 * Regelen som prøves er den generelle: hver sone som ikke er luft, har
 * nøyaktig ett håndtak på hver av sine fire kanter. Der annet innhold ligger
 * inntil i sonens egen deling, er håndtaket delestreken mot det innholdet;
 * ellers er det et eget håndtak som komprimerer sonen innover.
 */

import { describe, expect, it } from 'vitest'
import { createContainer, createNegativeSpace } from '../../domain/content'
import { collectNodes, createLeaf, createSplit, findParent } from '../../domain/layout'
import { isNegativeSpace } from '../../domain/negativeSpace'
import type { LayoutNode } from '../../domain/types'
import { zoneEdges } from './spanDrag'

const text = (): LayoutNode => createLeaf(createContainer())
const air = (): LayoutNode => createLeaf(createNegativeSpace())

/** Oppsett med innhold og luft på ulike nivåer og i begge retninger. */
const layouts: Record<string, () => LayoutNode> = {
  'én sone': text,
  'tre over/under': () => createSplit('y', [1, 1, 1], [text(), text(), text()]),
  'side ved side med luft': () => createSplit('x', [1, 3, 1], [air(), text(), air()]),
  'luft mellom to soner': () => createSplit('x', [2, 1, 2], [text(), air(), text()]),
  nøstet: () =>
    createSplit('y', [1, 2], [
      text(),
      createSplit('x', [1, 1, 1], [text(), createSplit('y', [1, 1], [text(), air()]), text()]),
    ]),
}

describe('zoneEdges', () => {
  for (const [name, build] of Object.entries(layouts)) {
    it(`gir hver sone ett håndtak på hver kant: ${name}`, () => {
      const root = build()
      for (const node of collectNodes(root)) {
        const edges = zoneEdges(root, node.id)
        if (isNegativeSpace(node)) {
          expect(edges).toEqual([])
          continue
        }
        const sides = edges.map((edge) => `${edge.axis}-${edge.side}`).sort()
        expect(sides).toEqual(['x-end', 'x-start', 'y-end', 'y-start'])

        const parent = findParent(root, node.id)
        const index = parent ? parent.children.indexOf(node) : -1
        for (const edge of edges) {
          const neighbourIndex = edge.side === 'start' ? index - 1 : index + 1
          const neighbour = parent?.axis === edge.axis ? parent.children[neighbourIndex] : undefined
          const besideContent = neighbour !== undefined && !isNegativeSpace(neighbour)
          if (!besideContent) {
            expect(edge.kind).toBe('grip')
            continue
          }
          // Delestreken mellom sonen og naboen: den etter det første av dem.
          expect(edge).toMatchObject({
            kind: 'divider',
            splitId: parent?.id,
            boundary: Math.min(index, neighbourIndex),
          })
        }
      }
    })
  }
})
