/**
 * Read-only invariant checking for a whole presentation.
 *
 * Nothing here repairs anything. Every function answers one question — "what is
 * wrong with this document right now" — and returns a list, so the same check
 * can back an agent's `validate_slide`/`validate_presentation` (see
 * `IMPLEMENTATION_PLAN.md` §44, "Validering") and, later, a warning in the
 * editor, without either of them owning a private idea of what "valid" means.
 *
 * The checks are the invariants that already exist elsewhere in the domain,
 * gathered rather than reimplemented: the layout tree from `layout.ts`, the
 * rectangles and minimum sizes from `geometry.ts`, content fit from
 * `commands/fitGuard.ts`, the stored shape from `schema.ts`. What this module
 * adds on its own is only the referential part — a zone pointing at a file that
 * is not in the document, a citation pointing at a reference that is not — which
 * no single one of those can see.
 *
 * Fit is only checked when a checker is supplied, for the same reason the
 * commands take one: the domain layer does not measure text itself. A headless
 * caller passes the deterministic estimator and gets the same answer the
 * commands would have given.
 */

import { geometryForDeck, themeAssetIds } from './logo'
import { contentAssetIds, contentDocs, videoOf } from './content'
import {
  fitContextFor,
  nodeIdOfKey,
  partOfKey,
  sectionOverflow,
  slideOverflow,
} from './commands/fitGuard'
import { FIT_TOLERANCE, MAX_INTERACTIVE_HTML_TOTAL_BYTES } from './constants'
import { interactiveHtmlBytesIn, storedInteractiveRefusal } from './interactive'
import { collectLeaves, validateTree } from './layout'
import { TITLE_NODE_ID, validateSlideGeometry } from './geometry'
import { collectCitationIds } from './richdoc'
import { presentationSchema } from './schema'
import type { StructuralOptions } from './commands/types'
import type {
  ContentSlide,
  NodeId,
  Presentation,
  RichDoc,
  SectionSlide,
  Slide,
  VideoMedia,
  ZoneContent,
} from './types'
import { videoMediaRefusal } from './video'

export type InvariantCode =
  /** The stored document does not match the schema at all. */
  | 'INVALID_DOCUMENT'
  /** The layout tree breaks one of the tree invariants. */
  | 'INVALID_STRUCTURE'
  /** A rect escapes its parent or the slide. */
  | 'INVALID_GEOMETRY'
  /** A zone is smaller than what the content in it needs to be drawn. */
  | 'ZONE_TOO_SMALL'
  | 'CONTENT_DOES_NOT_FIT'
  | 'TITLE_DOES_NOT_FIT'
  | 'ASSET_NOT_FOUND'
  | 'REFERENCE_NOT_FOUND'
  /** The deck holds more miniapp source than the budget allows. */
  | 'INTERACTIVE_BUDGET_EXCEEDED'
  /** A stored interactive slide holds a file the commands would have refused. */
  | 'INTERACTIVE_SOURCE_INVALID'
  /** En lagret video som kommandoene ville ha avvist (`domain/video.ts`). */
  | 'VIDEO_INVALID'

/**
 * One problem, addressed the way a caller would act on it.
 *
 * `nodeId` is the zone it is about; for something that belongs to the slide
 * itself rather than to a zone — a title that does not fit — it is the title
 * zone's own id, which is the same id the fit guard reports.
 */
export interface InvariantIssue {
  code: InvariantCode
  message: string
  slideId?: string
  nodeId?: NodeId
  details?: Record<string, unknown>
}

/** Everything drawn on a slide, with the zone it is drawn in. */
function slideDocuments(slide: ContentSlide): { nodeId: NodeId; doc: RichDoc }[] {
  const docs: { nodeId: NodeId; doc: RichDoc }[] = slide.title
    ? [{ nodeId: TITLE_NODE_ID, doc: slide.title }]
    : []
  for (const leaf of collectLeaves(slide.root)) {
    if (!leaf.content) continue
    for (const doc of contentDocs(leaf.content)) docs.push({ nodeId: leaf.id, doc })
  }
  return docs
}

function missingAssetIssues(
  content: ZoneContent,
  known: ReadonlySet<string>,
  where: Pick<InvariantIssue, 'slideId' | 'nodeId' | 'details'>,
): InvariantIssue[] {
  const issues: InvariantIssue[] = []
  for (const assetId of new Set(contentAssetIds(content))) {
    if (known.has(assetId)) continue
    issues.push({
      code: 'ASSET_NOT_FOUND',
      message: 'Innholdet peker på en fil som ikke finnes i presentasjonen.',
      ...where,
      details: { ...where.details, assetId },
    })
  }
  return issues
}

function videoIssues(
  video: VideoMedia | null,
  where: Pick<InvariantIssue, 'slideId' | 'nodeId'>,
): InvariantIssue[] {
  const refusal = video ? videoMediaRefusal(video) : null
  return refusal ? [{ code: 'VIDEO_INVALID', message: refusal.error.message, ...where }] : []
}

function missingReferenceIssues(
  doc: RichDoc,
  known: ReadonlySet<string>,
  where: Pick<InvariantIssue, 'slideId' | 'nodeId' | 'details'>,
): InvariantIssue[] {
  const issues: InvariantIssue[] = []
  for (const referenceId of new Set(collectCitationIds(doc))) {
    if (known.has(referenceId)) continue
    issues.push({
      code: 'REFERENCE_NOT_FOUND',
      message: 'En citation peker på en referanse som ikke finnes i presentasjonen.',
      ...where,
      details: { ...where.details, referenceId },
    })
  }
  return issues
}

/**
 * Everything wrong with one slide, measured in the presentation it belongs to.
 *
 * The presentation is an argument and not a convenience: the theme decides the
 * gap and the type size the rects are computed with, and citation numbering
 * comes from first-occurrence order across the whole deck, so a slide cannot be
 * judged on its own.
 */
export function findSlideIssues(
  presentation: Presentation,
  slide: Slide,
  options: StructuralOptions = {},
): InvariantIssue[] {
  if (slide.kind === 'section') return findSectionIssues(presentation, slide, options)
  /*
   * An interactive slide has no zones, no text of the deck's and no files, so
   * nothing below applies to it. What it does have is a file, and the one
   * question worth asking about it is the one the commands ask on the way in —
   * asked here of what a document already holds, so `validate_presentation`
   * reports a slide a hand-written archive smuggled past them. The deck-wide
   * budget is the presentation's, asked in `findPresentationIssues`.
   */
  if (slide.kind === 'interactive') {
    const refusal = storedInteractiveRefusal(slide)
    return refusal
      ? [
          {
            code: 'INTERACTIVE_SOURCE_INVALID',
            message: refusal.error.message,
            details: { slideId: slide.id, fileName: slide.fileName },
          },
        ]
      : []
  }
  /*
   * En videoslide har heller ingen soner. Videoen spørres det samme spørsmålet
   * som kommandoene stiller på vei inn, så et håndskrevet arkiv som har sneket
   * forbi dem blir rapportert.
   */
  if (slide.kind === 'video') return videoIssues(slide.video, { slideId: slide.id })

  const issues: InvariantIssue[] = []
  const slideId = slide.id

  const structural = validateTree(slide.root)
  for (const violation of structural) {
    issues.push({
      code: 'INVALID_STRUCTURE',
      message: violation.message,
      slideId,
      nodeId: violation.nodeId,
    })
  }

  // Rects and fit are derived from the layout the tree describes, and a tree
  // that breaks its own invariants does not describe one: weights that are not
  // numbers have no rectangles, and asking anyway is how a read-only check ends
  // up throwing at the caller it exists to inform. The structural finding is
  // the answer; the rest becomes answerable once it is fixed. What follows —
  // the files and references the content points at — is a plain traversal and
  // holds either way.
  if (structural.length === 0) {
    const geometry = { ...geometryForDeck(presentation), ...options.geometry }
    for (const violation of validateSlideGeometry(slide, geometry)) {
      issues.push({
        code: violation.kind === 'below-minimum' ? 'ZONE_TOO_SMALL' : 'INVALID_GEOMETRY',
        message:
          violation.kind === 'below-minimum'
            ? 'Sonen er for liten for innholdet som står i den.'
            : violation.detail,
        slideId,
        nodeId: violation.nodeId,
        details: { kind: violation.kind },
      })
    }

    // Only when a checker was supplied: the domain layer never measures text on
    // its own, and a validation run without one is a structural run.
    //
    // One issue per *region* rather than per zone: a card whose header and
    // whose body are both clipped is two things to repair, and reporting only
    // the worse of them is how the other one gets fixed and the slide still
    // does not come out right. `part` names which region, in the same
    // vocabulary the commands refuse with.
    for (const [key, overflow] of slideOverflow(slide, fitContextFor(presentation, options.citationStyle), options)) {
      if (overflow <= FIT_TOLERANCE) continue
      const nodeId = nodeIdOfKey(key)
      const part = partOfKey(key)
      const isTitle = nodeId === TITLE_NODE_ID
      issues.push({
        code: isTitle ? 'TITLE_DOES_NOT_FIT' : 'CONTENT_DOES_NOT_FIT',
        message: isTitle
          ? 'Overskriften får ikke plass i tittelsonen.'
          : 'Innholdet får ikke plass i sonen.',
        slideId,
        nodeId,
        details: { overflow, ...(part ? { part } : {}) },
      })
    }
  }

  issues.push(...findSlideLinkIssues(presentation, slide))
  return issues
}

function findSlideLinkIssues(presentation: Presentation, slide: ContentSlide): InvariantIssue[] {
  const issues: InvariantIssue[] = []
  const slideId = slide.id
  const knownAssets = new Set(presentation.assets.map((asset) => asset.id))
  for (const leaf of collectLeaves(slide.root)) {
    if (!leaf.content) continue
    issues.push(...missingAssetIssues(leaf.content, knownAssets, { slideId, nodeId: leaf.id }))
    issues.push(...videoIssues(videoOf(leaf.content), { slideId, nodeId: leaf.id }))
  }

  const knownReferences = new Set(presentation.references.map((reference) => reference.id))
  for (const { nodeId, doc } of slideDocuments(slide)) {
    issues.push(...missingReferenceIssues(doc, knownReferences, { slideId, nodeId }))
  }

  return issues
}

/**
 * Everything wrong with a section slide.
 *
 * A section has no zone tree, no files and no citations, so the only thing that
 * can be wrong with it is a line the audience cannot read — measured by the
 * very function the guard uses, with the same tolerance and the same code a
 * slide title gets.
 */
function findSectionIssues(
  presentation: Presentation,
  section: SectionSlide,
  options: StructuralOptions,
): InvariantIssue[] {
  const issues: InvariantIssue[] = []
  for (const [key, overflow] of sectionOverflow(
    section,
    fitContextFor(presentation, options.citationStyle),
    options,
  )) {
    if (overflow <= FIT_TOLERANCE) continue
    issues.push({
      code: 'TITLE_DOES_NOT_FIT',
      message: 'Teksten får ikke plass på inndelingssliden.',
      slideId: section.id,
      nodeId: nodeIdOfKey(key),
      details: { overflow },
    })
  }
  return issues
}

/** Ids that occur more than once in a list. */
function duplicates(ids: readonly string[]): string[] {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) repeated.add(id)
    seen.add(id)
  }
  return [...repeated]
}

/**
 * Everything wrong with a presentation: its stored shape, its slides, and the
 * items parked in the sandbox.
 *
 * The sandbox is included because it is part of the document and holds real
 * content: an item citing a reference that no longer exists is broken the day
 * it is placed back on a slide, and finding that out then is finding out too
 * late.
 */
export function findPresentationIssues(
  presentation: Presentation,
  options: StructuralOptions = {},
): InvariantIssue[] {
  const issues: InvariantIssue[] = []

  // Everything below reads the document as the schema describes it. When it is
  // not that shape, saying so is the whole finding: the checks that follow
  // would be answering questions about a document that does not exist.
  //
  // The shape only — the layout-tree invariants are checked per slide below, so
  // a broken tree is one finding with one code rather than two with two.
  const stored = presentationSchema.safeParse(presentation)
  if (!stored.success) {
    return stored.error.issues.map((issue) => ({
      code: 'INVALID_DOCUMENT' as const,
      message: issue.message,
      details: { path: issue.path.map((segment) => String(segment)).join('.') },
    }))
  }

  for (const [label, ids] of [
    ['slideId', presentation.slides.map((slide) => slide.id)],
    ['referenceId', presentation.references.map((reference) => reference.id)],
    ['assetId', presentation.assets.map((asset) => asset.id)],
  ] as const) {
    for (const id of duplicates(ids)) {
      issues.push({
        code: 'INVALID_STRUCTURE',
        message: `Den samme ${label}-en finnes flere ganger.`,
        details: { [label]: id },
      })
    }
  }

  for (const slide of presentation.slides) {
    issues.push(...findSlideIssues(presentation, slide, options))
  }
  for (const slide of presentation.sandboxSlides ?? []) {
    issues.push(...findSlideLinkIssues(presentation, slide))
  }

  // Deck-wide by nature: every slide can be within its own limit while the deck
  // as a whole is over the budget every transport is sized for.
  const interactiveBytes = interactiveHtmlBytesIn(presentation)
  if (interactiveBytes > MAX_INTERACTIVE_HTML_TOTAL_BYTES) {
    issues.push({
      code: 'INTERACTIVE_BUDGET_EXCEEDED',
      message: 'Presentasjonen holder mer miniapp-kilde enn budsjettet tillater.',
      details: { byteSize: interactiveBytes, maxTotalByteSize: MAX_INTERACTIVE_HTML_TOTAL_BYTES },
    })
  }

  const knownAssets = new Set(presentation.assets.map((asset) => asset.id))
  const knownReferences = new Set(presentation.references.map((reference) => reference.id))
  for (const assetId of themeAssetIds(presentation.theme)) {
    if (knownAssets.has(assetId)) continue
    issues.push({
      code: 'ASSET_NOT_FOUND',
      message: 'Logoen i temaet peker på en fil som ikke finnes i presentasjonen.',
      details: { assetId, theme: 'logo' },
    })
  }
  for (const item of presentation.sandbox) {
    const where = { details: { sandboxItemId: item.id } }
    issues.push(...missingAssetIssues(item.content, knownAssets, where))
    for (const doc of contentDocs(item.content)) {
      issues.push(...missingReferenceIssues(doc, knownReferences, where))
    }
  }

  return issues
}
