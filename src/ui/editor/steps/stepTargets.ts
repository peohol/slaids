/**
 * Mål for presentasjonstrinn sett fra scenen (§ 24.1 C og I): hvilket mål et
 * trykk på sliden treffer, og hvilken gruppe som står rundt et mål.
 *
 * Et element er innholdet i en endesone, og målets id er innholdets id, ikke
 * sonens: innholdet beholder id-en når det flyttes eller sonen deles. En
 * gruppe er en delingsnode og har nodens id. Hvilke innhold som kan være mål,
 * avgjør domenet (`eligibleElements`); her er bare veien mellom sonetreet og
 * målene.
 */

import { findNode, parentIdOf } from '../../../domain/layout'
import { eligibleElements } from '../../../domain/presentationSteps'
import type { ContentSlide, LayoutNode, NodeId } from '../../../domain/types'

/** Noden et mål tegnes i: endesonen et element står i, eller gruppens delingsnode. */
export function nodeOfTarget(root: LayoutNode, targetId: string): NodeId | null {
  const direct = findNode(root, targetId)
  if (direct) return direct.kind === 'split' ? direct.id : null
  let found: NodeId | null = null
  const walk = (node: LayoutNode): void => {
    if (found) return
    if (node.kind === 'leaf') {
      if (node.content?.id === targetId) found = node.id
    } else node.children.forEach(walk)
  }
  walk(root)
  return found
}

/** Elementet en endesone holder, når det kan være mål; ellers `null` (luft, tom sone, video). */
export function targetOfLeaf(slide: ContentSlide, leafId: NodeId): string | null {
  const node = findNode(slide.root, leafId)
  if (!node || node.kind !== 'leaf' || !node.content) return null
  return eligibleElements(slide).includes(node.content.id) ? node.content.id : null
}

/**
 * Gruppen rundt et mål: delingsnoden over endesonen (for et element) eller over
 * gruppen (for en gruppe). `null` når målet allerede er hele sliden.
 */
export function enclosingGroup(slide: ContentSlide, targetId: string): NodeId | null {
  const node = nodeOfTarget(slide.root, targetId)
  return node ? parentIdOf(slide.root, node) : null
}

/** Om en gruppe har en video under seg: videoen påvirkes aldri av trinnene (§ 24.1 G). */
export function groupHasVideo(slide: ContentSlide, targetId: string): boolean {
  const node = findNode(slide.root, targetId)
  if (!node || node.kind !== 'split') return false
  const walk = (current: LayoutNode): boolean =>
    current.kind === 'leaf' ? current.content?.kind === 'video' : current.children.some(walk)
  return walk(node)
}

/** Om målet er en gruppe (en delingsnode) og ikke et element. */
export function isGroupTarget(slide: ContentSlide, targetId: string): boolean {
  return findNode(slide.root, targetId)?.kind === 'split'
}
