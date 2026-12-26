/**
 * Presentation and slide factories plus small pure queries.
 */

import { neutralThemeSurfaceEffects } from './surfaceEffect'
import {
  CURRENT_INTERACTIVE_STYLE_CONTRACT,
  DEFAULT_BACKGROUND_COLOR,
  DEFAULT_PILL_COLOR,
  DEFAULT_SLIDE_TITLE_STYLE,
  DEFAULT_TITLED_CARD_STYLE,
  type InteractiveStyleContract,
} from './constants'
import { defaultThemeFonts } from './fonts'
import { DEFAULT_BOX_SHADOW } from './boxShadow'
import type { Fill } from './fill'
import { DEFAULT_FONT_SCALE, DEFAULT_SPACING } from './metrics'
import { remapAssetIds } from './docs'
import { newAssetId, newPresentationId, newSandboxId, newSlideId } from './ids'
import { mapDeckSlides } from './deckSlides'
import { cloneContentWithNewIds, cloneSubtreeWithNewIds, createLeaf } from './layout'
import { mergeNegativeSpace } from './negativeSpace'
import { remapKeyframes } from './keyframes/integrity'
import { titleDoc } from './richdoc'
import { CURRENT_SCHEMA_VERSION } from './schema'
import type {
  CitationStyle,
  ContentSlide,
  DeckSlides,
  InteractiveSlide,
  LayoutNode,
  Presentation,
  PresentationSummary,
  PresentationTheme,
  SectionSlide,
  Slide,
  VideoMedia,
  VideoSlide,
} from './types'
import { cloneVideoMedia } from './video'

export function defaultTheme(): PresentationTheme {
  return {
    fonts: defaultThemeFonts(),
    spacing: DEFAULT_SPACING,
    fontScale: DEFAULT_FONT_SCALE,
    boxShadows: true,
    boxShadow: { ...DEFAULT_BOX_SHADOW },
    titledCardStyle: DEFAULT_TITLED_CARD_STYLE,
    slideTitleStyle: DEFAULT_SLIDE_TITLE_STYLE,
    cardEffects: neutralThemeSurfaceEffects(),
    progressIndicator: true,
  }
}

export interface CreateSectionInput {
  title?: string
  subtitle?: string
  /** Defaults to the deck's starting colours — see `addSection` for inheritance. */
  accentColor?: Fill
  backgroundColor?: Fill
}

/**
 * A section slide.
 *
 * The heading is what a section is for, so it is the one line a caller is
 * expected to supply; the subheading is left empty because nobody has written
 * it yet. Both are ordinary documents from there on.
 */
export function createSection(input: CreateSectionInput = {}): SectionSlide {
  return {
    id: newSlideId(),
    kind: 'section',
    title: titleDoc(input.title ?? ''),
    subtitle: titleDoc(input.subtitle ?? ''),
    accentColor: input.accentColor ?? DEFAULT_PILL_COLOR,
    backgroundColor: input.backgroundColor ?? DEFAULT_BACKGROUND_COLOR,
  }
}

export function createSlide(
  options: { hasTitle?: boolean; root?: LayoutNode; title?: string } = {},
): ContentSlide {
  const hasTitle = options.hasTitle ?? true
  return {
    id: newSlideId(),
    kind: 'content',
    title: hasTitle ? titleDoc(options.title ?? '') : null,
    root: options.root ?? createLeaf(),
  }
}

/**
 * An interactive slide, from a file that has already passed the door.
 *
 * A factory and nothing more: the name, the file name and the source are
 * stored as they arrive, and what may arrive is `domain/interactive.ts`'s
 * decision — `addInteractiveSlide` asks it before calling this.
 */
export function createInteractiveSlide(input: {
  name: string
  fileName: string
  html: string
  /** Which design contract it was written against. New slides get today's. */
  styleContract?: InteractiveStyleContract
}): InteractiveSlide {
  return {
    id: newSlideId(),
    kind: 'interactive',
    name: input.name,
    fileName: input.fileName,
    html: input.html,
    styleContract: input.styleContract ?? CURRENT_INTERACTIVE_STYLE_CONTRACT,
  }
}

/** En videoslide med en video som allerede er validert (`domain/video.ts`). */
export function createVideoSlide(video: VideoMedia): VideoSlide {
  return { id: newSlideId(), kind: 'video', video: cloneVideoMedia(video) }
}

export {
  asDeckSlides,
  isContentSlide,
  isInteractiveSlide,
  isVideoSlide,
  isSectionSlide,
  mapDeckSlides,
} from './deckSlides'

/**
 * The section whose colours a slide is drawn in: itself, or the nearest one
 * before it.
 *
 * Total, because the deck's first slide is a section — the same guarantee
 * `deckSectionColors` leans on for the pages a deck renders. This is the
 * lookup for the places that hold a slide id rather than a page list: the
 * editor chrome, a new section inheriting from the one before it.
 */
export function sectionGoverning(presentation: Presentation, slideId: string): SectionSlide {
  const index = slideIndexOf(presentation, slideId)
  const upTo = index < 0 ? presentation.slides.length : index + 1
  for (let i = upTo - 1; i >= 0; i -= 1) {
    const slide = presentation.slides[i]
    if (slide.kind === 'section') return slide
  }
  return presentation.slides[0]
}

export interface CreatePresentationInput {
  title: string
  theme?: Partial<PresentationTheme>
  folderId?: string | null
  firstSlideHasTitle?: boolean
  /**
   * The deck's front page — its first section. The title defaults to the
   * presentation's own name, which is the one line the author has demonstrably
   * already written.
   */
  frontTitle?: string
  frontSubtitle?: string
  /** The colours the first section sets, and every slide after it inherits. */
  accentColor?: Fill
  backgroundColor?: Fill
  /** Henvisningsstilen – eierens standardvalg (`UserSettings.citationStyle`). Nummerert når utelatt. */
  citationStyle?: CitationStyle
}

export function createPresentation(input: CreatePresentationInput): Presentation {
  const now = new Date().toISOString()
  const title = input.title.trim() || 'Uten tittel'
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: newPresentationId(),
    title,
    folderId: input.folderId ?? null,
    theme: { ...defaultTheme(), ...input.theme },
    slides: [
      createSection({
        title: input.frontTitle ?? title,
        subtitle: input.frontSubtitle,
        accentColor: input.accentColor,
        backgroundColor: input.backgroundColor,
      }),
      createSlide({ hasTitle: input.firstSlideHasTitle ?? true }),
    ],
    references: [],
    sandbox: [],
    // No seeded categories: an empty list says what it is for, and a category
    // is something you make when you have enough notes to want one.
    ideas: [],
    assets: [],
    // Alltid skrevet ut, så presentasjonen beholder stilen selv om standardvalget endres.
    citationStyle: input.citationStyle ?? 'numbered',
    createdAt: now,
    updatedAt: now,
  }
}

/** What a copy is called when nobody named it. */
export function copyTitleFor(title: string): string {
  return `${title} (kopi)`
}

export interface DuplicatedPresentation {
  presentation: Presentation
  /**
   * Source asset id → the copy's own asset id.
   *
   * Handed out rather than kept inside, because the document is only half of a
   * duplication: somebody has to move the bytes too, and the map is the only
   * thing that says which file becomes which. See `persistence/library.ts`.
   */
  assetIds: Map<string, string>
}

/**
 * A deck copied whole, with every identity inside it made new.
 *
 * Pure: it produces a document and a map, writes nothing and reads nothing. The
 * two writes a real duplication needs — the document, then the files — are the
 * repository's half of the job.
 *
 * Two rules decide what is renewed and what is kept, and they are not the same
 * rule:
 *
 *  - **Asset ids are renewed because they are global.** An asset row is keyed by
 *    its id alone, whichever presentation it belongs to, and files are deleted
 *    with the deck that owns them. A copy that pointed at the original's files
 *    would be one deletion away from a deck full of missing pictures, so the
 *    files are copied and the document is remapped onto the copies.
 *  - **Everything inside the document is renewed because a copy is a separate
 *    object.** Slides, zones, content, subfields and sandbox items all get fresh
 *    ids, so nothing an editor or an agent addresses in one deck can be the same
 *    thing in the other. It is stricter than storage requires — those ids are
 *    only ever looked up within one document — and the strictness is the point:
 *    "no identity is shared with the original" is a property that can be checked,
 *    where "shared, but only where it happens not to matter" is one that has to
 *    be re-argued every time either side grows a feature.
 *
 * Reference and idea ids are the deliberate exception. A citation names its
 * reference by id from inside rich text, so renewing one means rewriting every
 * citation that points at it — the copy would be identical either way, and the
 * only thing gained is a rename that can go wrong.
 */
export function duplicatePresentationDocument(
  source: Presentation,
  options: { title?: string } = {},
): DuplicatedPresentation {
  const now = new Date().toISOString()
  const assetIds = new Map(source.assets.map((asset) => [asset.id, newAssetId()]))
  const title = options.title?.trim() || copyTitleFor(source.title)

  // Hvor innholdet ble av i kopien, så bildeplanen følger med over på det.
  const ids = new Map<string, string>()
  const slides = cloneSlides(source.slides, ids)

  const copy: Presentation = {
    ...source,
    id: newPresentationId(),
    title,
    createdAt: now,
    updatedAt: now,
    slides,
    sandbox: source.sandbox.map((item) => ({
      ...item,
      id: newSandboxId(),
      content: cloneContentWithNewIds(item.content, ids),
    })),
    sandboxSlides: source.sandboxSlides?.map((slide) => cloneContentSlide(slide, ids)),
  }
  if (source.imagePlan) {
    copy.imagePlan = source.imagePlan.map((entry) => ({
      ...entry,
      contentId: (entry.contentId !== null && ids.get(entry.contentId)) || null,
    }))
  }

  // Last, and over the whole document: the remap has to reach the sandbox and
  // the inline images in rich text as well as the zones, and it is the same
  // function import and paste use for exactly that reason.
  return { presentation: remapAssetIds(copy, assetIds), assetIds }
}

/** The UTF-8 length of the JSON a value is stored as. */
export function documentByteSize(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength
}

/**
 * How much room a presentation takes in the store.
 *
 * The document itself, plus the bytes of every file it lists. The files are
 * counted from the document's own asset list rather than by asking the store,
 * for two reasons that are really one: `AssetRef.byteSize` is the size of the
 * bytes that were actually stored (see `domain/assetIngress.ts`), and a listing
 * that had to open every file to say how big a deck is would download the
 * library to describe it. Both stores report the same number this way — Dexie
 * by computing it as it lists, Supabase by storing it in a column on every
 * save — so the library shows one figure whichever of them is live.
 */
export function presentationByteSize(presentation: Presentation): number {
  return (
    documentByteSize(presentation) +
    presentation.assets.reduce((sum, asset) => sum + asset.byteSize, 0)
  )
}

/**
 * The library's view of a document.
 *
 * `deletedAt` is not in the document — see `PresentationSummary` — so the store
 * that knows it hands it in; a summary built from the document alone is of a
 * presentation in the library.
 */
export function summarize(
  presentation: Presentation,
  deletedAt: string | null = null,
): PresentationSummary {
  return {
    id: presentation.id,
    title: presentation.title,
    folderId: presentation.folderId,
    slideCount: presentation.slides.length,
    byteSize: presentationByteSize(presentation),
    createdAt: presentation.createdAt,
    updatedAt: presentation.updatedAt,
    deletedAt,
  }
}

/** Every slide copied, with every identity inside it made new. */
function cloneSlides(slides: DeckSlides, ids: Map<string, string>): DeckSlides {
  return mapDeckSlides(slides, { ...SLIDE_CLONERS, content: (slide) => cloneContentSlide(slide, ids) })
}

const SLIDE_CLONERS = {
  section: cloneSection,
  interactive: cloneInteractiveSlide,
  video: (slide: VideoSlide): VideoSlide => ({ ...slide, id: newSlideId(), video: cloneVideoMedia(slide.video) }),
}

/**
 * Én slide kopiert, hvilken type den enn er, med hver identitet i den fornyet.
 * Innstillingene (overgangen) følger med, og nøkkelbildene gjelder kopiens
 * elementer (§ 24.2 D). `ids` fylles med hvilken id hver av originalens fikk.
 */
export function cloneSlide(slide: Slide, ids?: Map<string, string>): Slide {
  switch (slide.kind) {
    case 'section':
      return SLIDE_CLONERS.section(slide)
    case 'content':
      return cloneContentSlide(slide, ids)
    case 'interactive':
      return SLIDE_CLONERS.interactive(slide)
    case 'video':
      return SLIDE_CLONERS.video(slide)
  }
}

/** The source is an immutable string, so the only thing to renew is the id. */
function cloneInteractiveSlide(slide: InteractiveSlide): InteractiveSlide {
  return { ...slide, id: newSlideId() }
}

function cloneSection(slide: SectionSlide): SectionSlide {
  return {
    ...slide,
    id: newSlideId(),
    title: structuredClone(slide.title),
    subtitle: structuredClone(slide.subtitle),
    ...(slide.keyframes ? { keyframes: remapKeyframes(slide.keyframes, new Map()) } : {}),
  }
}

function cloneContentSlide(slide: ContentSlide, ids = new Map<string, string>()): ContentSlide {
  const copy: ContentSlide = {
    ...slide,
    id: newSlideId(),
    title: slide.title ? structuredClone(slide.title) : null,
    root: cloneSubtreeWithNewIds(slide.root, ids),
  }
  return slide.keyframes ? { ...copy, keyframes: remapKeyframes(slide.keyframes, ids) } : copy
}

export function findSlide(presentation: Presentation, slideId: string): Slide | null {
  return presentation.slides.find((slide) => slide.id === slideId) ?? null
}

/** The slide, when it is one with zones. Sections have none of the above. */
export function findContentSlide(
  presentation: Presentation,
  slideId: string,
): ContentSlide | null {
  const slide = findSlide(presentation, slideId)
  return slide && slide.kind === 'content' ? slide : null
}

export function findSectionSlide(
  presentation: Presentation,
  slideId: string,
): SectionSlide | null {
  const slide = findSlide(presentation, slideId)
  return slide && slide.kind === 'section' ? slide : null
}

export function findInteractiveSlide(
  presentation: Presentation,
  slideId: string,
): InteractiveSlide | null {
  const slide = findSlide(presentation, slideId)
  return slide && slide.kind === 'interactive' ? slide : null
}

export function findVideoSlide(presentation: Presentation, slideId: string): VideoSlide | null {
  const slide = findSlide(presentation, slideId)
  return slide && slide.kind === 'video' ? slide : null
}

export function slideIndexOf(presentation: Presentation, slideId: string): number {
  return presentation.slides.findIndex((slide) => slide.id === slideId)
}

/**
 * A slide as it may be written into a deck: a content slide with its layout
 * normalised — adjacent negative space merged, see `mergeNegativeSpace`. The
 * same slide when there is nothing to change, so a caller can tell.
 *
 * Both doors a slide enters a deck through apply it: `withSlide` for one slide
 * replaced, and `withSlides` for a rebuilt list — a slide added from a template
 * or by the agent is held to the same rule as one edited in place.
 */
export function normalizedSlide<S extends Slide>(slide: S): S {
  if (slide.kind !== 'content') return slide
  const root = mergeNegativeSpace(slide.root)
  return root === slide.root ? slide : { ...slide, root }
}

/** Return a copy with a fresh `updatedAt`. Every command funnels through this. */
export function touch(presentation: Presentation): Presentation {
  return { ...presentation, updatedAt: new Date().toISOString() }
}

/**
 * Replace one slide, preserving order, and bump `updatedAt`.
 *
 * A replacement keeps the slide's kind — that is what the signature says — so
 * this cannot be the way the first page stops being a section. Turning one kind
 * of slide into another is not an edit to a slide; it would be a command of its
 * own, and there is none.
 *
 * A content slide's layout is written down in canonical form: adjacent pieces
 * of negative space are merged here, whichever command put them side by side
 * — see `domain/negativeSpace.ts`.
 */
export function withSlide(presentation: Presentation, written: Slide): Presentation {
  const slide = normalizedSlide(written)
  const index = slideIndexOf(presentation, slide.id)
  if (index < 0) return presentation
  const [first, ...rest] = presentation.slides
  if (index === 0) {
    // The narrowing *is* the rule: a first slide that is not a section cannot
    // be written down, so no cast stands between the check and the result.
    if (slide.kind !== 'section') return presentation
    return touch({ ...presentation, slides: [slide, ...rest] })
  }
  if (rest[index - 1].kind !== slide.kind) return presentation
  const tail = [...rest]
  tail[index - 1] = slide
  return touch({ ...presentation, slides: [first, ...tail] })
}
