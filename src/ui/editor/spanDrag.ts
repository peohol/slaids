/**
 * Zone drags that change how much air there is, not only how the room is shared.
 *
 * `ratioDrag.ts` moves boundaries inside one split whose children never change.
 * The gestures here can also *add* negative space beside a group of zones —
 * compressing it, from one side or from both — and use up negative space the
 * author grows content into, until it is gone. They are built on the same
 * pieces and keep the same promises: every frame is one pure function of the
 * state the drag started from and of where the pointer is, a block of zones the
 * gesture scales keeps its insides exactly, and nothing is snapped until the
 * pointer is let go.
 *
 * Everything is measured in design-space pixels along the split rather than in
 * weights, because the number of children can change: a piece of air that
 * appears costs a gap as well as its own length. The trick that keeps that
 * continuous is that air may be *shorter than nothing* while the pointer is
 * down — down to minus one gap, where it takes no room at all (`splitRect`
 * draws it with zero length, and the next zone starts exactly where it would
 * have without it). So air is inserted at that length when the drag starts, in
 * the place it will appear, and grows from there; a zone expanding into air
 * shrinks it through zero to the same point, where it has vanished. Reversing
 * the pointer reverses all of it, because nothing about the structure is
 * decided until release.
 *
 * On release the live layout is a *wish*, and `arrangementCandidates` turns it
 * into the committed layouts closest to it: with or without each piece of air
 * the gesture shrank or created (air too thin to be worth a ratio of its own
 * goes), and only whole ratios that keep the scaled blocks' proportions.
 */

import { MAX_SPLIT_CHILDREN } from '../../domain/constants'
import { createNegativeSpace } from '../../domain/content'
import { computeLayoutRects, splitRect } from '../../domain/geometry'
import { collectLeaves, createLeaf, createSplit, findNode, findParent } from '../../domain/layout'
import { isNegativeSpace } from '../../domain/negativeSpace'
import { proportionalQuantizations, rankedRatioQuantizations } from '../../domain/ratios'
import type { Axis, LayoutNode, NodeId, Rect, SplitNode } from '../../domain/types'

/**
 * One split as a drag sees it: its children, each one's length along the axis
 * when the drag started, and how short each may get.
 */
export interface Span {
  /** The node a preview or a commit replaces: the split, or the zone it wraps. */
  replacedId: NodeId
  /** The split as it is drawn during the drag; its weights are `lengths`. */
  split: SplitNode
  lengths: number[]
  /** The shortest each child may be. Air may fade to minus one gap. */
  floors: number[]
  /** Each child's committed ratio before the drag, `null` for added air. */
  base: (number | null)[]
}

/** Which ends of a block a compression acts on. */
export type BlockSides = 'both' | 'start' | 'end'

/** A run of children `[from, to]`, inclusive. */
export interface Block {
  from: number
  to: number
}

/** The shortest a child may be along `axis`: what its content needs, or air's floor. */
export type FloorOf = (node: LayoutNode) => number

/** A split's span, measured in the rect it has. */
export function spanOfSplit(split: SplitNode, rect: Rect, gap: number, floorOf: FloorOf): Span {
  const along = (r: Rect): number => (split.axis === 'x' ? r.width : r.height)
  return {
    replacedId: split.id,
    split,
    lengths: splitRect(rect, split.axis, split.weights, gap).map(along),
    floors: split.children.map((child) => (isNegativeSpace(child) ? -gap : floorOf(child))),
    base: [...split.weights],
  }
}

/**
 * A zone with nothing beside it along `axis` — the root, or a zone in a split
 * running the other way — as the one child of a new split along `axis`.
 *
 * This is where air goes when a zone is compressed across its parent's
 * direction: not into the parent, whose children sit the other way, but into a
 * split of the right orientation made around the zone, on the zone's own level.
 */
export function wrappedSpan(node: LayoutNode, rect: Rect, axis: Axis, floorOf: FloorOf): Span {
  const along = axis === 'x' ? rect.width : rect.height
  return {
    replacedId: node.id,
    split: createSplit(axis, [along], [node]),
    lengths: [along],
    floors: [floorOf(node)],
    base: [1],
  }
}

/**
 * The span a compression of `node` along `axis` works in when nothing beside
 * it runs that way, and the block it compresses there.
 *
 * A split that runs along `axis` already has the edges the compression moves:
 * its content, from the first zone to the last, is the block, and air it has
 * at either end is reused — wrapping it in a new split would put new air right
 * beside the old, two pieces on one edge. Anything else is wrapped
 * (`wrappedSpan`).
 */
export function ownSpan(
  node: LayoutNode,
  rect: Rect,
  axis: Axis,
  gap: number,
  floorOf: FloorOf,
): { span: Span; block: Block } {
  const content =
    node.kind === 'split' && node.axis === axis
      ? node.children.flatMap((child, index) => (isNegativeSpace(child) ? [] : [index]))
      : []
  if (node.kind !== 'split' || content.length === 0) {
    return { span: wrappedSpan(node, rect, axis, floorOf), block: { from: 0, to: 0 } }
  }
  return {
    span: spanOfSplit(node, rect, gap, floorOf),
    block: { from: content[0], to: content[content.length - 1] },
  }
}

/** The run of non-air children around `index` — the block it belongs to. */
export function contentBlockAround(span: Span, index: number): Block {
  const air = span.split.children.map(isNegativeSpace)
  let from = index
  let to = index
  while (from > 0 && !air[from - 1]) from -= 1
  while (to < air.length - 1 && !air[to + 1]) to += 1
  return { from, to }
}

/**
 * The span with a piece of air on each `side` of `block` that does not already
 * have one, inserted at no length at all — so the drawing does not change
 * until the gesture gives it room. Air already there is reused, which is what
 * keeps a repeated compression from stacking air on air.
 *
 * The live split may hold more children than a stored one can
 * (`MAX_SPLIT_CHILDREN`): it is only drawn. A full split is still compressed
 * like any other, and on release the block takes its new air with it one level
 * down (`withinChildLimit`), so the stored split stays within the limit.
 */
export function withAirBeside(span: Span, block: Block, sides: BlockSides, gap: number): {
  span: Span
  block: Block
} {
  const children = [...span.split.children]
  const lengths = [...span.lengths]
  const floors = [...span.floors]
  const base = [...span.base]
  let { from, to } = block
  const insert = (at: number): void => {
    children.splice(at, 0, createLeaf(createNegativeSpace()))
    lengths.splice(at, 0, -gap)
    floors.splice(at, 0, -gap)
    base.splice(at, 0, null)
  }
  const wantsStart = sides !== 'end'
  const wantsEnd = sides !== 'start'
  if (wantsEnd && !(to + 1 < children.length && isNegativeSpace(children[to + 1]))) insert(to + 1)
  if (wantsStart && !(from > 0 && isNegativeSpace(children[from - 1]))) {
    insert(from)
    from += 1
    to += 1
  }
  return {
    span: { ...span, split: { ...span.split, children, weights: lengths }, lengths, floors, base },
    block: { from, to },
  }
}

/**
 * The lengths for `block` grown by `change` (negative compresses it), the room
 * it frees or takes back going to the air beside it.
 *
 * The block is scaled by one factor, so the zones in it keep their proportions
 * exactly, and it stops at the first of them to reach its minimum. With
 * `sides: 'both'` the air on each side changes by the same amount, so a
 * centred block stays centred and two unequal pieces of air keep their
 * difference; growing then stops when the smaller piece is gone, rather than
 * carrying on into one side and moving the block. With one side, that side
 * takes the whole change.
 */
export function compressedLengths(
  span: Span,
  block: Block,
  change: number,
  sides: BlockSides,
): number[] | null {
  if (!Number.isFinite(change)) return null
  const { lengths, floors } = span
  const members: number[] = []
  for (let index = block.from; index <= block.to; index += 1) members.push(index)
  const content = members.reduce((sum, index) => sum + lengths[index], 0)
  if (content <= 0) return null

  const airAt = (index: number): number | null =>
    index >= 0 && index < lengths.length && isNegativeSpace(span.split.children[index]) ? index : null
  const receivers = [
    sides === 'end' ? null : airAt(block.from - 1),
    sides === 'start' ? null : airAt(block.to + 1),
  ].filter((index): index is number => index !== null)
  if (receivers.length === 0) return [...lengths]
  const wanted = sides === 'both' ? 2 : 1
  // Symmetric means both sides or not at all: one missing receiver leaves the
  // block nothing it can do symmetrically.
  if (receivers.length < wanted) return [...lengths]

  const floorFactor = Math.max(0, ...members.map((index) => floors[index] / lengths[index]))
  const largestCompression = content * (1 - floorFactor)
  const largestGrowth =
    receivers.length * Math.min(...receivers.map((index) => lengths[index] - floors[index]))
  const applied = Math.max(-largestCompression, Math.min(change, Math.max(0, largestGrowth)))

  const out = [...lengths]
  const factor = (content + applied) / content
  for (const index of members) out[index] = lengths[index] * factor
  for (const index of receivers) out[index] = lengths[index] - applied / receivers.length
  return out
}

/** The split as it is drawn for `lengths`. */
export function previewOf(span: Span, lengths: readonly number[]): SplitNode {
  return { ...span.split, weights: [...lengths] }
}

/** How many layouts per structure the commit is offered. */
const SNAPS_PER_STRUCTURE = 6

/**
 * How far down its own ranking a proportional snap looks for layouts that also
 * keep zones sharing a key equal — two mirrored pieces of air, or zones the
 * gesture keeps sharing a ratio — which that search cannot ask for directly,
 * and the nearest of which are not always among its first few.
 */
const EQUAL_SEARCH = SNAPS_PER_STRUCTURE * 8

/**
 * The committed layouts closest to the live one, best first.
 *
 * Air the gesture created or shrank may be kept or let go; every other child is
 * kept. For each such structure the closest whole ratios are offered — only
 * those that keep each of `groups` (child indices in the span) in exact
 * proportion, when there are any — and structures are ranked by how far the content
 * zones would end up from where the pointer left them, so a sliver of air too
 * thin to be worth a ratio of its own goes, while air the author clearly made
 * stays. A structure with one child left is that child, in place of the split.
 *
 * `mirrored` names two pieces of air a symmetric compression made, or found
 * equal, on either side of its block: they are kept or let go together and
 * snapped to the same ratio, so the block that was centred while the pointer
 * was down is centred when it is stored — even where the nearest whole ratios
 * would rather keep one and drop the other.
 *
 * `equalityKeys`, one per child, are the zones the gesture keeps sharing a
 * ratio (see `equalityKeysForDrag`): they are kept equal on the snap too.
 */
export function arrangementCandidates(
  span: Span,
  lengths: readonly number[],
  groups: readonly (readonly number[])[],
  rect: Rect,
  gap: number,
  mirrored: readonly [number, number] | null = null,
  equalityKeys: readonly (string | null)[] | null = null,
): LayoutNode[] {
  const children = span.split.children
  const optional = children
    .map((_, index) => index)
    .filter(
      (index) =>
        isNegativeSpace(children[index]) &&
        (span.base[index] === null || lengths[index] < span.lengths[index]),
    )
  const live = computeLayoutRects(previewOf(span, lengths), rect, gap)
  const error = (layout: LayoutNode): number => {
    const rects = computeLayoutRects(layout, rect, gap)
    let total = 0
    for (const leaf of collectLeaves(layout)) {
      if (isNegativeSpace(leaf)) continue
      const a = rects.get(leaf.id)
      const b = live.get(leaf.id)
      if (!a || !b) continue
      total +=
        Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height)
    }
    return total
  }

  const pair = mirrored && mirrored.every((index) => optional.includes(index)) ? mirrored : null
  const units: number[][] = [
    ...(pair ? [[...pair]] : []),
    ...optional.filter((index) => !pair?.includes(index)).map((index) => [index]),
  ]

  const structures: Array<{ layouts: LayoutNode[]; best: number }> = []
  for (let mask = 0; mask < 1 << units.length; mask += 1) {
    const dropped = new Set(units.filter((_, bit) => mask & (1 << bit)).flat())
    const kept = children.map((_, index) => index).filter((index) => !dropped.has(index))
    if (kept.length === 0) continue
    const twins = mirrored && mirrored.every((index) => kept.includes(index)) ? mirrored : null
    const layouts =
      kept.length === 1
        ? [children[kept[0]]]
        : kept.length > MAX_SPLIT_CHILDREN
          ? withinChildLimit(span, lengths, kept, groups, gap, twins)
          : snapped(span, lengths, kept, groups, twins, equalityKeys)
    if (layouts.length === 0) continue
    structures.push({ layouts, best: Math.min(...layouts.map(error)) })
  }
  structures.sort((a, b) => a.best - b.best)
  return structures.flatMap((structure) => structure.layouts)
}

/** The closest whole-ratio versions of the span with only `kept` children. */
function snapped(
  span: Span,
  lengths: readonly number[],
  kept: readonly number[],
  groups: readonly (readonly number[])[],
  twins: readonly [number, number] | null,
  equalityKeys: readonly (string | null)[] | null,
): SplitNode[] {
  // Air kept at no length or less is still air the author keeps: it is offered
  // its smallest ratio by asking for very little of the split.
  const desired = desiredFor(kept.map((index) => lengths[index]))
  const position = new Map(kept.map((index, at) => [index, at]))
  const base = kept.map((index) => span.base[index] ?? 1)
  const preserved = groups
    .map((group) =>
      group.flatMap((index) => {
        const at = position.get(index)
        return at !== undefined && span.base[index] !== null ? [at] : []
      }),
    )
    .filter((members) => members.length > 1)

  const children = kept.map((index) => span.split.children[index])
  // A block the gesture promised to keep in proportion is held to it on the
  // snap as well: the plain ladder would gladly bend it for a closer total.
  const keys = kept.map((index) => mirrorKey(twins, index) ?? equalityKeys?.[index] ?? null)
  const layouts =
    preserved.length > 0
      ? proportionalQuantizations(desired, base, preserved, EQUAL_SEARCH)
          .filter((weights) => sharesKeys(weights, keys))
          .slice(0, SNAPS_PER_STRUCTURE)
      : rankedRatioQuantizations(desired, SNAPS_PER_STRUCTURE, { equalityKeys: keys })
  return layouts.map((weights) => ({ ...span.split, children, weights }))
}

/**
 * The closest layouts for a structure with more children than a split may
 * store — a full split that was given air.
 *
 * Only air the drag inserted can have pushed it over, and that air sits beside
 * the block it was made for. So the block and that air go one level down, into
 * a split of the same direction in the block's place: `a … j` compressed from
 * both sides is stored as `[n : [a … j] : n]`, with the block's own ratios
 * kept as they were — a block of one zone is not wrapped twice. Nothing moves:
 * a nested split of the same direction has its gaps exactly where the flat one
 * had them.
 */
function withinChildLimit(
  span: Span,
  lengths: readonly number[],
  kept: readonly number[],
  groups: readonly (readonly number[])[],
  gap: number,
  twins: readonly [number, number] | null,
): LayoutNode[] {
  const block = groups.find((group) => group.length > 0)
  if (!block) return []
  const inserted = (index: number): boolean => kept.includes(index) && span.base[index] === null
  const first = block[0]
  const last = block[block.length - 1]
  const from = inserted(first - 1) ? first - 1 : first
  const to = inserted(last + 1) ? last + 1 : last
  const { axis } = span.split
  const children = span.split.children
  const lengthOf = (indices: readonly number[]): number =>
    indices.reduce((sum, index) => sum + lengths[index], 0) + gap * (indices.length - 1)

  const members = block.map((index) => children[index])
  const inner =
    members.length === 1
      ? members[0]
      : createSplit(
          axis,
          block.map((index) => span.base[index] ?? 1),
          members,
        )
  // The block, with the air made for it on either side, one level down.
  const parts = [...(from < first ? [from] : []), first, ...(to > last ? [to] : [])]
  const wrapper =
    parts.length === 1
      ? inner
      : createSplit(
          axis,
          snappedWeights(
            parts.map((index) => (index === first ? lengthOf(block) : lengths[index])),
            parts.map((index) => mirrorKey(twins, index)),
          ),
          parts.map((index) => (index === first ? inner : children[index])),
        )

  const outside = kept.filter((index) => index < from || index > to)
  if (outside.length === 0) return [wrapper]
  const before = outside.filter((index) => index < from)
  const after = outside.filter((index) => index > to)
  const rowLengths = [
    ...before.map((index) => lengths[index]),
    lengthOf(blockMembers({ from, to })),
    ...after.map((index) => lengths[index]),
  ]
  const rowChildren = [
    ...before.map((index) => children[index]),
    wrapper,
    ...after.map((index) => children[index]),
  ]
  return rankedRatioQuantizations(desiredFor(rowLengths), SNAPS_PER_STRUCTURE).map((weights) => ({
    ...span.split,
    children: rowChildren,
    weights,
  }))
}

/** Lengths as something to quantise: air at no length or less still asks for a little. */
function desiredFor(lengths: readonly number[]): number[] {
  const scale = Math.max(...lengths.map(Math.abs), 1)
  return lengths.map((length) => Math.max(length, scale * 1e-6))
}

/** The closest whole ratios for `lengths`, with indices sharing a key kept equal. */
function snappedWeights(lengths: readonly number[], equalityKeys: readonly (string | null)[]): number[] {
  return rankedRatioQuantizations(desiredFor(lengths), 1, { equalityKeys })[0]
}

/** Whether every two zones sharing a key share a ratio. */
function sharesKeys(weights: readonly number[], keys: readonly (string | null)[]): boolean {
  const seen = new Map<string, number>()
  return keys.every((key, index) => {
    if (key === null) return true
    const value = seen.get(key)
    if (value === undefined) seen.set(key, weights[index])
    return value === undefined || value === weights[index]
  })
}

/** The equality key that holds the two `twins` to one ratio. */
function mirrorKey(twins: readonly [number, number] | null, index: number): string | null {
  return twins?.includes(index) ? 'mirrored' : null
}

/** The indices of a block, in order. */
export function blockMembers(block: Block): number[] {
  return Array.from({ length: block.to - block.from + 1 }, (_, offset) => block.from + offset)
}

/**
 * The block a press on the divider after child `boundary` compresses: the run
 * of content on either side of it, or — beside air — the content it borders.
 */
export function blockAtBoundary(span: Span, boundary: number): Block {
  const children = span.split.children
  return contentBlockAround(span, isNegativeSpace(children[boundary]) ? boundary + 1 : boundary)
}

/** An edge of a zone: across which axis it lies, and at which end. */
export interface EdgeGrip {
  axis: Axis
  side: 'start' | 'end'
}

/**
 * En av sonens fire kanter, og hva et drag i den gjør.
 *
 * `grip`: bare luft eller delingens egen kant ligger inntil, så kanten dras
 * innover for å komprimere sonen fra den siden.
 *
 * `divider`: annet innhold ligger inntil i sonens egen deling. Delestreken
 * mellom de to (`boundary` i `splitId`) er håndtaket der — den flytter grensen,
 * og dratt på tvers komprimerer den de to som én blokk.
 */
export type ZoneEdge = EdgeGrip &
  ({ kind: 'grip' } | { kind: 'divider'; splitId: NodeId; boundary: number })

/**
 * Alle kantene til sonen `nodeId` som et drag kan ta tak i — alle fire, som
 * eget håndtak eller som delestreken mot naboen — slik at en markert sone
 * alltid har et håndtak på hver side. Luft har ingen: der er det ingenting å
 * komprimere.
 *
 * En kant langs foreldrens retning er kanten av blokken sonen hører til, så den
 * er et eget håndtak der blokken slutter: ved delingens egen kant eller mot
 * luft. En kant på tvers har ingenting ved siden av seg på dette nivået, så den
 * er alltid et eget håndtak — å komprimere den legger sonen i en deling med
 * riktig retning.
 */
export function zoneEdges(root: LayoutNode, nodeId: NodeId): ZoneEdge[] {
  const node = findNode(root, nodeId)
  if (!node || isNegativeSpace(node)) return []
  const parent = findParent(root, nodeId)
  const index = parent ? parent.children.findIndex((child) => child.id === nodeId) : -1
  const edges: ZoneEdge[] = []
  for (const axis of ['x', 'y'] as const) {
    for (const side of ['start', 'end'] as const) {
      const neighbourIndex = side === 'start' ? index - 1 : index + 1
      const neighbour = parent && parent.axis === axis ? parent.children[neighbourIndex] : undefined
      if (parent && neighbour && !isNegativeSpace(neighbour)) {
        edges.push({ kind: 'divider', axis, side, splitId: parent.id, boundary: Math.min(index, neighbourIndex) })
      } else {
        edges.push({ kind: 'grip', axis, side })
      }
    }
  }
  return edges
}
