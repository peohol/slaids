/**
 * Creating a deck, and reading one.
 *
 * These are the operations an agent starts and orients itself with. Everything
 * else addresses a slide or a zone by id, so there has to be a way to learn the
 * ids without handing out the raw document: `get_presentation` says which slides
 * exist, and `inspect_slide` describes one of them — the structure, the geometry
 * engine's own rectangles, the text as agent blocks, and whether what sits in
 * each zone fits. Never a JSON blob for the agent to edit and post back. See
 * `IMPLEMENTATION_PLAN.md` §44, "Identifikatorer og inspeksjon".
 *
 * Both reads answer with the presentation's `revision`, which is the same value
 * a later mutation may send back as `expectedRevision` — that is how an agent
 * that read before somebody else wrote is told so instead of overwriting them.
 */

import { hasSurfaces, type SurfaceEffectOverrides } from '../../domain/surfaceEffect'
import { geometryForDeck } from '../../domain/logo'
import { z } from 'zod'
import { agentFillSchema } from '../fill'
import {
  IMAGE_BRIEF_RULE,
  IMAGE_PLAN_RULE,
} from '../design'
import {
  createDeck,
  fitContextFor,
  setImageContext,
  setPresentationTitle,
  updateImagePlan,
} from '../../domain/commands'
import type { ImageDeposit } from '../../domain/imageDeposit'
import {
  checkImagePlan,
  composeImageBrief,
  composeImageGenerationPrompt,
  detachedPlannedImages,
  imageIsAwaited,
  resolveImagePlan,
  type ImagePlanIssue,
  type PlannedImageStatus,
} from '../../domain/imagePlan'
import type { PlannedImage } from '../../domain/plannedImages'
import {
  composeImageWorkflowStatus,
  type ImageWorkflowStatus,
} from '../../domain/imageWorkflow'
import {
  bodyOf,
  contentAssetIds,
  contentCitationIds,
  hasCardTitle,
  IMAGE_CONTENT_KINDS,
  imagePanelOf,
} from '../../domain/content'
import {
  DEFAULT_VERTICAL_ALIGN,
  MAX_IMAGE_CONTEXT_CHARS,
  MAX_IMAGE_SERIES_CHARS,
  MAX_PLANNED_IMAGES,
  MAX_PLANNED_IMAGE_FIELD_CHARS,
  REQUIRED_PLANNED_IMAGE_FIELDS,
  plannedImageFieldIsBlank,
  type PlannedImageField,
  type InteractiveStyleContract,
} from '../../domain/constants'
import { estimateFit } from '../../domain/fit'
import { availableContentKinds, contentKindFitsRect } from '../../domain/contentSize'
import { interactiveByteSize } from '../../domain/interactive'
import { computeSlideGeometry } from '../../domain/geometry'
import { themeMetrics } from '../../domain/metrics'
import { findSlide } from '../../domain/presentation'
import { isKeyframeContent, slideElements } from '../../domain/keyframes/elements'
import { keyframeCount } from '../../domain/keyframes/pose'
import { showsShareQrPage } from '../../domain/pages'
import { deckCitationStyle } from '../../domain/references'
import { presentationRevision } from '../../domain/revision'
import { docToPlainText } from '../../domain/richdoc'
import type { FitContext } from '../../domain/fit'
import type {
  Axis,
  CaptionPosition,
  CitationStyle,
  ContentSlide,
  LayoutNode,
  Presentation,
  PresentationSummary,
  Rect,
  Slide,
  VerticalAlign,
  VideoMedia,
  VideoProvider,
  ZoneContent,
  ZoneContentKind,
} from '../../domain/types'
import { videoSourceId, videoWatchUrl } from '../../domain/video'
import { ok } from '../../domain/result'
import {
  defineOperation,
  expectedRevisionSchema,
  nodeIdSchema,
  presentationIdSchema,
  slideIdSchema,
} from '../operation'
import {
  loadPresentation,
  missingFolder,
  mutatePresentation,
  savePresentation,
  storageFailure,
  structuralOptions,
} from '../presentation'
import {
  docToBlocks,
  docToTitleAlign,
  docToTitleSpans,
  type InspectedBlock,
  type TextAlign,
  type TextSpan,
} from '../text'
import { agentErr, agentOk, type AgentContext, type AgentResult } from '../types'
import { themeView, type ThemeView } from './theme'
import {
  keyframeIndex,
  keyframeRefSchema,
  presetViews,
  slideKeyframesView,
  type KeyframePresetView,
  type SlideKeyframesView,
} from './keyframesView'
import {
  deckTransitionView,
  transitionSettingView,
  transitionView,
  type TransitionSettingView,
  type TransitionView,
} from './transitions'
import { effectiveSlideStart } from '../../domain/slideStart'
import { slideStartSettingView, slideStartView, type SlideStartSettingView, type SlideStartView } from './slideStart'
import type { Fill } from '../../domain/fill'

/* ------------------------------------------------------------------ *
 * list_presentations
 * ------------------------------------------------------------------ */

export const listPresentations = defineOperation({
  name: 'list_presentations',
  summary: 'Presentasjonene som finnes, med id, tittel og antall slides.',
  mutates: false,
  scopes: ['presentations:read'],
  input: z.strictObject({}),
  async run(context): Promise<AgentResult<{ presentations: PresentationSummary[] }>> {
    return agentOk({ presentations: await context.repository.listPresentations() })
  },
})

/* ------------------------------------------------------------------ *
 * get_presentation
 * ------------------------------------------------------------------ */

/**
 * One slide in the deck's overview.
 *
 * `kind` is what tells the two apart, and it decides which of the remaining
 * fields mean anything: a content slide has a title *zone* that may be absent
 * and a tree of zones, a section has a heading it always has and the two
 * colours it hands to the slides after it.
 */
export type SlideSummary =
  | ContentSlideSummary
  | SectionSlideSummary
  | InteractiveSlideSummary
  | VideoSlideSummary

/**
 * Det alle slidetyper har i oversikten: overgangen inn til sliden (§ 24.1 B) –
 * slidens eget valg (`own`, `null` = arver) og hva som faktisk gjelder, med
 * opphav. Se `set_transition`.
 */
interface SlideSummaryBase {
  slideId: string
  index: number
  transition: TransitionView
  /** Om sliden begynner ved et trykk eller av seg selv (§ 24.3). Se `set_slide_start`. */
  start: SlideStartView
}

export interface ContentSlideSummary extends SlideSummaryBase {
  kind: 'content'
  hasTitle: boolean
  /** The title as plain text; the stored form is rich text. */
  title: string
  /** Hvor mange nøkkelbilder sliden har (§ 24.2); 0 = ingen. */
  keyframeCount: number
}

export interface SectionSlideSummary extends SlideSummaryBase {
  kind: 'section'
  /**
   * Overgangen inndelingen gir seg selv og slidene fram til neste inndeling,
   * der de ikke har sin egen (`null` = presentasjonens). Se `set_transition`
   * med `scope: 'section'`.
   */
  sectionTransition: TransitionSettingView | null
  /** The heading as plain text; the stored form is rich text. */
  title: string
  /** Empty when the section has no subheading — then the heading stands alone. */
  subtitle: string
  /** Pills and uncoloured headings from here to the next section. */
  accentColor: Fill
  /** The page colour from here to the next section. */
  backgroundColor: Fill
  /** Hvor mange nøkkelbilder inndelingen har (§ 24.2); 0 = ingen. */
  keyframeCount: number
}

/**
 * An interactive slide, as a listing describes it.
 *
 * The name, the file's name and how big the file is — and never the source.
 * A listing is read by every caller that holds `presentations:read`, and a
 * megabyte of somebody's HTML in every `get_presentation` would make the
 * overview unreadable long before it became a data question; the source is
 * what `set_interactive_slide` takes in, not what a summary hands out.
 */
export interface InteractiveSlideSummary extends SlideSummaryBase {
  kind: 'interactive'
  /** What the cover shows. */
  name: string
  fileName: string
  /** The size of the stored source, in bytes of UTF-8. */
  htmlByteSize: number
  /**
   * The design contract the file was written against.
   *
   * Here because it decides what the app inherits — which CSS variables it is
   * given and what an unstyled element looks like. See
   * `get_interactive_contract`.
   */
  styleContract: InteractiveStyleContract
}

/**
 * En video slik en agent leser den – i en videoslide og i en videosone.
 *
 * Feltene har de samme navnene som `add_video_slide`, `set_video_slide` og
 * `set_zone_video` tar imot, så en agent som har lest en video kan endre ett
 * valg uten å oversette noe. Alt er lest av det lagrede dokumentet; ingenting
 * er hentet fra leverandøren, så svaret sier ingenting om at videoen faktisk kan
 * spilles av.
 */
export interface InspectedVideo {
  provider: VideoProvider
  /** Videoens id hos leverandøren; for Google Drive er det filens id. */
  videoId: string
  /** Den normaliserte lenken, bygget fra id-en og starttiden – aldri det som ble limt inn. */
  link: string
  /** `null` når videoen ikke har egen etikett; da viser Slaids en standardtekst. */
  label: string | null
  startSeconds: number
  /** `null` betyr til videoens naturlige slutt. */
  endSeconds: number | null
  autoplay: boolean
  muted: boolean
}

export function inspectVideo(video: VideoMedia): InspectedVideo {
  return {
    provider: video.source.provider,
    videoId: videoSourceId(video.source),
    link: videoWatchUrl(video),
    label: video.label ?? null,
    startSeconds: video.playback.startSeconds,
    endSeconds: video.playback.endSeconds,
    autoplay: video.playback.autoplay,
    muted: video.playback.muted,
  }
}

/**
 * En videoslide, slik en oversikt beskriver den: hele videoen fyller sliden,
 * så det finnes verken soner, tekst eller filer å rapportere – bare videoen.
 */
export interface VideoSlideSummary extends SlideSummaryBase {
  kind: 'video'
  video: InspectedVideo
}

export interface PresentationView {
  presentationId: string
  title: string
  folderId: string | null
  updatedAt: string
  /** Send this back as `expectedRevision` to write against exactly this reading. */
  revision: string
  /**
   * What the whole deck is drawn in, and what `set_theme` takes back.
   *
   * Here rather than in an operation of its own: the theme is global and small,
   * every plan for a slide depends on it, and an agent that has read the
   * presentation should not need a second call to know how much room its
   * typography leaves. See `operations/theme.ts`.
   */
  theme: ThemeView
  /**
   * The deck's shared visual context for its pictures, or `null` when it has
   * none — see `set_image_context`.
   *
   * Here rather than in an operation of its own, for the same reason the theme
   * is: it is one small thing that applies to the whole deck, and every picture
   * planned for a slide is made against it. An agent that has read the
   * presentation should not need a second call to know what its pictures are
   * supposed to look like. The brief itself is generated rather than stored, so
   * it has its own read (`get_image_brief`) and is not duplicated here.
   */
  imageContext: string | null
  /**
   * Om presentasjonen slutter med QR-kodesiden når den er delt (standard
   * `true`). Se `set_share_qr_page`.
   */
  shareQrPage: boolean
  /** Hvordan henvisningene vises. Se `set_citation_style`. */
  citationStyle: CitationStyle
  /**
   * Presentasjonens standardovergang mellom slides (§ 24.1); `none` når ingen
   * er valgt. Se `set_transition` med `scope: 'deck'`.
   */
  transition: TransitionSettingView
  /** Når slidene begynner, der de ikke har sitt eget valg (§ 24.3). Se `set_slide_start`. */
  slideStart: SlideStartSettingView
  /** Presentasjonens egne hurtiginnstillinger for nøkkelbilder (§ 24.2 K). */
  keyframePresets: KeyframePresetView[]
  slideCount: number
  assetCount: number
  referenceCount: number
  /** How much is parked in the sandbox. `list_sandbox_items` reads it. */
  sandboxCount: number
  slides: SlideSummary[]
}

function summarizeSlide(presentation: Presentation, slide: Slide, index: number): SlideSummary {
  const base = {
    slideId: slide.id,
    index,
    transition: transitionView(presentation, slide.id)!,
    start: slideStartView(presentation, slide),
  }
  switch (slide.kind) {
    case 'section':
      return {
        ...base,
        kind: 'section',
        sectionTransition: slide.sectionTransition ? transitionSettingView(slide.sectionTransition) : null,
        title: docToPlainText(slide.title).trim(),
        subtitle: docToPlainText(slide.subtitle).trim(),
        accentColor: slide.accentColor,
        backgroundColor: slide.backgroundColor,
        keyframeCount: keyframeCount(slide),
      }
    case 'interactive':
      return {
        ...base,
        kind: 'interactive',
        name: slide.name,
        fileName: slide.fileName,
        htmlByteSize: interactiveByteSize(slide),
        styleContract: slide.styleContract,
      }
    case 'video':
      return { ...base, kind: 'video', video: inspectVideo(slide.video) }
    case 'content':
      return {
        ...base,
        kind: 'content',
        hasTitle: slide.title !== null,
        title: docToPlainText(slide.title),
        keyframeCount: keyframeCount(slide),
      }
  }
}

export function presentationView(presentation: Presentation): PresentationView {
  return {
    presentationId: presentation.id,
    title: presentation.title,
    folderId: presentation.folderId,
    updatedAt: presentation.updatedAt,
    revision: presentationRevision(presentation),
    theme: themeView(presentation),
    imageContext: presentation.imageContext ?? null,
    shareQrPage: showsShareQrPage(presentation),
    citationStyle: deckCitationStyle(presentation),
    transition: deckTransitionView(presentation),
    slideStart: slideStartSettingView(effectiveSlideStart(presentation)),
    keyframePresets: presetViews(presentation),
    slideCount: presentation.slides.length,
    assetCount: presentation.assets.length,
    referenceCount: presentation.references.length,
    sandboxCount: presentation.sandbox.length,
    slides: presentation.slides.map((slide, index) => summarizeSlide(presentation, slide, index)),
  }
}

export const getPresentation = defineOperation({
  name: 'get_presentation',
  summary:
    'En presentasjon i agenttermer: tittel, revisjon, tema (også kortenes bakgrunnseffekter – opasitet, uskarphet og lysstyrke –, cardEffects, og logoen, som settes med set_theme_logo, og stripen den tar på slidene), slides med inndelingenes farger og gradienter, og hvor mange filer og referanser den har.',
  mutates: false,
  scopes: ['presentations:read'],
  input: z.strictObject({ presentationId: presentationIdSchema }),
  async run(context, input): Promise<AgentResult<PresentationView>> {
    const loaded = await loadPresentation(context, input.presentationId)
    if (!loaded.ok) return loaded
    return agentOk(presentationView(loaded.value))
  },
})

/* ------------------------------------------------------------------ *
 * create_presentation
 * ------------------------------------------------------------------ */

export const createPresentationOperation = defineOperation({
  name: 'create_presentation',
  summary:
    'Opprett en ny presentasjon: en inndelingsslide som forside, og én tom slide etter den. Forsiden er alltid første slide, og fargene den settes i arves av slidene fram til neste inndeling. Presentasjonen får standardtemaet; har brukeren en standard temamal (isDefault i list_theme_templates), bruk den med apply_theme_template rett etterpå, slik editoren gjør med nye presentasjoner.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    title: z.string().trim().min(1).max(200).describe('Tittelen på presentasjonen.'),
    folderId: z
      .string()
      .min(1)
      .nullish()
      .describe('Mappen den skal ligge i. Utelatt legger den på rotnivå.'),
    firstSlideHasTitle: z
      .boolean()
      .default(true)
      .describe('Om den første sliden får en overskriftssone.'),
    frontTitle: z
      .string()
      .max(400)
      .optional()
      .describe('Overskriften på forsiden. Utelatt bruker presentasjonens egen tittel.'),
    frontSubtitle: z.string().max(400).optional().describe('Underoverskriften på forsiden.'),
    accentColor: agentFillSchema(
      'Hex-farge eller gradient for piller og overskrifter uten egen farge, fra forsiden og fram til neste inndeling.',
    ).optional(),
    backgroundColor: agentFillSchema(
      'Hex-farge eller gradient for sidene, fra forsiden og fram til neste inndeling.',
    ).optional(),
    citationStyle: z
      .enum(['numbered', 'author-year'])
      .optional()
      .describe('Hvordan henvisninger vises. Utelatt bruker brukerens standardvalg, slik editoren gjør.'),
  }),
  async run(context, input): Promise<AgentResult<PresentationView>> {
    // A named folder has to be one the library actually has, for the same reason
    // `move_presentation` checks: a deck whose `folderId` points at nothing is
    // shown neither at the root nor in any folder. Same check, same code, so the
    // two doors into a folder cannot disagree.
    const missing = await missingFolder(context, input.folderId ?? null)
    if (missing) return missing

    // Henvisningsstilen er brukerens standardvalg når agenten ikke velger selv,
    // som for en presentasjon laget i biblioteket.
    let citationStyle = input.citationStyle
    if (!citationStyle) {
      try {
        citationStyle = (await context.repository.getUserSettings(null)).citationStyle
      } catch (error) {
        return storageFailure(error, 'Kunne ikke hente brukerens standardvalg.', { operation: 'create_presentation' })
      }
    }

    // The same command the library uses, so an agent's presentation is not a
    // second kind of presentation: same schema version, same default theme, same
    // front section and single empty slide — and the same refusal when a name or
    // a front-page line is too long for the one line it gets.
    const created = createDeck(
      {
        title: input.title,
        folderId: input.folderId ?? null,
        firstSlideHasTitle: input.firstSlideHasTitle,
        frontTitle: input.frontTitle,
        frontSubtitle: input.frontSubtitle,
        accentColor: input.accentColor,
        backgroundColor: input.backgroundColor,
        citationStyle,
      },
      structuralOptions(context),
    )
    if (!created.ok) {
      return agentErr(created.error.code, created.error.message, created.error.details)
    }
    const saved = await savePresentation(context, created.value)
    if (!saved.ok) return saved
    return agentOk(presentationView(saved.value))
  },
})

/* ------------------------------------------------------------------ *
 * set_presentation_title
 * ------------------------------------------------------------------ */

export const setPresentationTitleOperation = defineOperation({
  name: 'set_presentation_title',
  summary:
    'Endre navnet presentasjonen har i biblioteket. Dette er ikke forsidens overskrift – den settes med set_section på den første sliden.',
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    title: z.string().trim().min(1).max(200).describe('Det nye navnet.'),
  }),
  run(context, input): Promise<AgentResult<{ presentationId: string; title: string }>> {
    return mutatePresentation(context, input, (presentation) => {
      // Deliberately not the front page: the two started out the same when the deck
      // was created and are two decisions from then on, so renaming a deck in
      // the library must not silently rewrite the page an audience reads.
      const renamed = setPresentationTitle(presentation, input.title)
      if (!renamed.ok) return renamed
      return ok({
        presentation: renamed.value,
        value: { presentationId: presentation.id, title: renamed.value.title },
      })
    })
  },
})

/* ------------------------------------------------------------------ *
 * The pictures: the shared context, the plan, and the generated brief
 * ------------------------------------------------------------------ */

export const setImageContextOperation = defineOperation({
  name: 'set_image_context',
  summary:
    'Sett dekkets felles bildekontekst: det visuelle uttrykket alle bildene i presentasjonen skal dele. Den vises aldri for publikum. Slaids setter den inn én gang, under «FELLES BILDEKONTEKST» øverst i seriebriefen, som stilen hele serien deler – du skriver aldri briefen selv. Her er det i orden å si at noe gjelder alle bildene; det som ikke hører hjemme her, er hva ett enkelt bilde skal vise. ' +
    IMAGE_BRIEF_RULE,
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    context: z
      .string()
      .max(MAX_IMAGE_CONTEXT_CHARS)
      .nullable()
      .describe('Selve konteksten. `null` eller bare mellomrom fjerner den.'),
  }),
  run(context, input): Promise<AgentResult<PresentationView>> {
    return mutatePresentation(context, input, (presentation) => {
      const written = setImageContext(presentation, input.context)
      if (!written.ok) return written
      return ok({ presentation: written.value, value: presentationView(written.value) })
    })
  },
})

/** One planned picture as an agent reads it back: what it says, and what Slaids measured. */
export interface PlannedImageView {
  /**
   * Den faste id-en. Det er den en oppføring endres, regenereres og fjernes med;
   * den følger bildet når slides og soner flyttes.
   */
  imagePlanId: string
  /**
   * Hvor bildet står nå: `missing` venter på en fil, `placed` er på plass,
   * `replace` skal byttes ut, og `detached` har ingen bildesone på en slide.
   */
  status: PlannedImageStatus
  /**
   * 1‥N in deck order: the number the brief's section heading and the zone's
   * placeholder caption say. Den er til å lese, og endrer seg når slides flyttes.
   * `null` når bildet ikke har noen sone.
   */
  number: number | null
  slideId: string | null
  nodeId: string | null
  /** What the slide is called, so a reader can find the zone. */
  slideLabel: string | null
  /** Measured from the zone, never from the text. See `domain/imagePlan.ts`. */
  aspectRatio: string | null
  orientation: string | null
  series: string | null
  /** Bildet som vises i sonen nå. Det er denne `replaceAssetId` skal navngi. */
  assetId: string | null
  /** Bare med når bildet er oppgitt å være laget av en bildegenerator. */
  aiGenerated?: true
  /** Bare med for `detached`: bildesonen ligger i sandkassen og kan legges tilbake. */
  inSandbox?: boolean
  /**
   * The entry's own texts — **on a read, and not on the write that stored them.**
   *
   * Writing the plan is the one call that has just been *handed* these texts, so
   * echoing them adds a second copy of a long string and answers no question the
   * caller does not already have the answer to. Reading the plan back is
   * different — a later session repairing an entry has to see what it says — so
   * the read carries them.
   */
  subject?: string
  composition?: string
  requirements?: string
  avoid?: string
  /**
   * Hele bestillingen for akkurat dette bildet, når det ble bedt om med id:
   * felles bildekontekst, motivet og det målte formatet, uten de andre bildene.
   */
  prompt?: string
}

/**
 * The deck's pictures in full: the plan, the checks, and the brief itself.
 *
 * One view for both the reading operation and the writing one, so an agent that
 * has just written a plan sees exactly what it would have got by reading it
 * back — including the numbering, which is derived and therefore not something
 * the write could have reported from its own input.
 */
export interface ImageBriefView {
  presentationId: string
  revision: string
  /**
   * Whether the picture work is finished, and what happens next if it is not.
   *
   * First in the answer, and deliberately: this is the field that decides
   * whether the *task* is over, and it is read by an agent that has just
   * written a plan and is deciding what to say to the user. Everything below is
   * the plan itself; this is the sentence about the plan. See
   * `ImageWorkflowStatus` for the failure it exists to make impossible.
   */
  workflow: ImageWorkflowStatus
  /** The shared visual context, or `null` when the deck has none. */
  imageContext: string | null
  /** Hvor mange bilder planen har i alt, uansett hvor mange som er med i `images`. */
  imageCount: number
  images: PlannedImageView[]
  /**
   * What is wrong with the plan, in the deck's own terms.
   *
   * An empty list is the finishing line for the picture work — see
   * `IMAGE_PLAN_RULE`. Everything in it names a slide or a picture and says
   * what to change.
   */
  issues: ImagePlanIssue[]
  /**
   * **The deliverable.** The deck's whole picture order as one text, or `null`
   * when no picture is awaited. Den gjelder bare bildene som gjenstår.
   *
   * Always present rather than opt-in, because it is what the raster flow
   * produces: the agent finishes the deck, writes the plan, and hands this over
   * to the user as one copyable message. It used to be withheld — the flow it
   * was withheld from generated the pictures one at a time and had to keep the
   * whole set out of the conversation — and that flow is gone, because a host
   * client's image tool did not survive alternating between deck work and
   * picture calls. One brief, one conversation, N files.
   *
   * Composed from the plan and the zones every time it is asked for, so there
   * is no stored copy to go stale. It carries nothing of Slaids' own
   * bookkeeping — see `composeImageBrief` — and it is handed on **verbatim**: a
   * summary of it is a different order for the same pictures.
   */
  brief: string | null
  /**
   * Whether the user can hand the finished files back in one go, and how many
   * the deck is expecting.
   *
   * Opened by writing the plan — there is nothing for an agent to switch on —
   * and reported here so an agent can tell the user what will happen when they
   * open the deck: a numbered set of picture zones that takes the whole
   * delivery in one drop. See `domain/imageDeposit.ts`.
   */
  deposit: ImageDeposit | null
}

interface ImageBriefViewOptions {
  /** The entries' own texts. On the read, not on the write that stored them. */
  fields?: boolean
  /** Bare bildene som mangler eller skal byttes ut. */
  remainingOnly?: boolean
  /** Bare disse oppføringene, hver med sin egen bestilling i stedet for seriebriefen. */
  imagePlanIds?: readonly string[]
}

function imageBriefView(
  presentation: Presentation,
  options: ImageBriefViewOptions = {},
): ImageBriefView {
  const { fields, remainingOnly, imagePlanIds } = options
  const resolved = resolveImagePlan(presentation)
  const texts = ({ subject, composition, requirements, avoid }: PlannedImage) =>
    fields ? { subject, composition, requirements, avoid } : {}
  const aiGenerated = new Set(
    presentation.assets.filter((asset) => asset.aiGenerated).map((asset) => asset.id),
  )

  const attached = resolved
    .filter((image) => !remainingOnly || imageIsAwaited(image))
    .map(
      (image): PlannedImageView => ({
        imagePlanId: image.plan.id,
        status: image.status,
        number: image.number,
        slideId: image.slideId,
        nodeId: image.nodeId,
        slideLabel: image.slideLabel,
        aspectRatio: image.aspectRatio,
        orientation: image.orientation,
        series: image.plan.series ?? null,
        assetId: image.assetId,
        ...(image.assetId && aiGenerated.has(image.assetId) ? { aiGenerated: true as const } : {}),
        ...texts(image.plan),
        ...(imagePlanIds ? { prompt: composeImageGenerationPrompt(image, presentation.imageContext ?? '') } : {}),
      }),
    )
  const detached = (remainingOnly ? [] : detachedPlannedImages(presentation, resolved)).map(
    ({ plan, inSandbox }): PlannedImageView => ({
      imagePlanId: plan.id,
      status: 'detached',
      number: null,
      slideId: null,
      nodeId: null,
      slideLabel: null,
      aspectRatio: null,
      orientation: null,
      series: plan.series ?? null,
      assetId: null,
      inSandbox,
      ...texts(plan),
    }),
  )

  return {
    presentationId: presentation.id,
    revision: presentationRevision(presentation),
    workflow: composeImageWorkflowStatus(presentation),
    imageContext: presentation.imageContext ?? null,
    imageCount: presentation.imagePlan?.length ?? 0,
    images: [...attached, ...detached].filter(
      (image) => !imagePlanIds || imagePlanIds.includes(image.imagePlanId),
    ),
    issues: checkImagePlan(presentation),
    brief: imagePlanIds ? null : composeImageBrief(presentation),
    deposit: presentation.imageDeposit ? { ...presentation.imageDeposit } : null,
  }
}

/**
 * What an agent may write into one field of a plan entry.
 *
 * Whether a field is required is *derived* from `REQUIRED_PLANNED_IMAGE_FIELDS`
 * rather than decided here, and so is the word the description opens with. That
 * is the whole point: the same list is read by the domain command that writes a
 * plan and by the schema that stores one, so a field added to or removed from
 * it changes all three boundaries at once instead of two of them and a comment.
 *
 * The prose is this layer's, because it is written for an agent rather than for
 * a validator — but it is keyed by field in a `Record` over every field, so a
 * new field is a type error here until somebody describes it.
 */
const PLANNED_IMAGE_FIELD_PROSE: Record<PlannedImageField, string> = {
  subject:
    'Hva bildet viser, konkret og entydig. Det ene feltet som må skille dette bildet fra de andre.',
  composition:
    'Komposisjon og utsnitt: hvor motivet er, kameravinkel, helfigur eller nærbilde, nødvendig negativ plass. Uten den kan ikke motivet kontrolleres mot sonens format. Ikke oppgi format eller aspect ratio – Slaids måler det fra sonen.',
  requirements:
    'Faglige krav: det som må fremstilles korrekt for at bildet skal kunne brukes. Tom utelates fra briefen.',
  avoid:
    'Hva som ikke skal forekomme i akkurat dette bildet – aldri dekkets felles kontekst. Tom utelates fra briefen.',
}

/**
 * Et tekstfelt i en endring. Det er alltid valgfritt i kallet, siden en endring
 * bare nevner det som skal bli annerledes; beskrivelsen sier hva en ny oppføring
 * ikke kan mangle, og kommandoen avviser den som gjør det.
 */
function plannedImageField(name: PlannedImageField) {
  const required = REQUIRED_PLANNED_IMAGE_FIELDS.includes(name)
  const bounded = z.string().max(MAX_PLANNED_IMAGE_FIELD_CHARS)
  const field = required
    ? bounded.refine((value) => !plannedImageFieldIsBlank(value), { message: 'Feltet kan ikke være tomt' })
    : bounded
  return field
    .optional()
    .describe(`${required ? 'Påkrevd i en ny oppføring.' : 'Valgfri.'} ${PLANNED_IMAGE_FIELD_PROSE[name]}`)
}

const imagePlanIdSchema = z.string().min(1).describe('Id-en til en oppføring i bildeplanen, slik den står i `images`.')

export const planDeckImages = defineOperation({
  name: 'plan_deck_images',
  summary:
    'Opprett og endre oppføringer i bildeplanen: én oppføring per planlagt bilde. Send bare det som skal legges til eller endres. Oppføringer og felter kallet ikke nevner, blir stående, også når bildet er på plass – planen er arbeidsgrunnlaget for å fortsette senere og for å lage et bilde på nytt. ' +
    'Slaids gir hver oppføring en fast id, nummererer bildene i dekkets rekkefølge, måler aspect ratio fra hver sones faktiske geometri, setter plassholder-bildeteksten «Sett inn bilde N her» i hver ufylte bildesone, og setter sammen den ferdige seriebriefen for bildene som gjenstår. ' +
    'Med `replace: true` merkes et bilde som er på plass, for utskifting. Et kall uten `images` endrer ingenting i planen, men retter nummer og plassholdertekster etter at slides er flyttet. ' +
    'Svaret er `images` med det Slaids utledet, og `brief`: den ferdige teksten brukeren skal ha. Briefen er leveransen, og den gis videre ordrett. Dette kallet er et mellomsteg, aldri en ferdig leveranse: `workflow` sier hvor rasterflyten står, hva som skal gjøres nå, og om oppgaven kan avsluttes i det hele tatt. ' +
    IMAGE_PLAN_RULE,
  mutates: true,
  scopes: ['presentations:write'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    expectedRevision: expectedRevisionSchema,
    images: z
      .array(
        z.strictObject({
          imagePlanId: imagePlanIdSchema
            .optional()
            .describe(
              'Oppføringen som skal endres. Utelat den for en ny oppføring; gjelder en oppføring alt sonen, er det den som endres.',
            ),
          slideId: slideIdSchema.optional().describe('Sliden bildesonen står på. Påkrevd i en ny oppføring.'),
          nodeId: nodeIdSchema
            .optional()
            .describe(
              'Sonen bildet skal ligge i. Den må allerede være `image` eller `titled-image-card`. Sammen med imagePlanId knyttes oppføringen til denne sonen i stedet.',
            ),
          subject: plannedImageField('subject'),
          composition: plannedImageField('composition'),
          requirements: plannedImageField('requirements'),
          avoid: plannedImageField('avoid'),
          series: z
            .string()
            .trim()
            .max(MAX_IMAGE_SERIES_CHARS)
            .nullable()
            .optional()
            .describe(
              'Kort navn på serien bildet hører til. Bilder med samme navn er en serie som skal ha samme uttrykk. `null` tar bildet ut av serien.',
            ),
          replace: z
            .boolean()
            .optional()
            .describe(
              '`true` når bildet som er på plass, skal byttes ut. Det blir stående til et nytt settes inn. `false` angrer.',
            ),
        }),
      )
      .max(MAX_PLANNED_IMAGES)
      .default([])
      .describe('Oppføringene som skal legges til eller endres. Rekkefølgen betyr ingenting – nummereringen følger dekket.'),
    removeImagePlanIds: z
      .array(imagePlanIdSchema)
      .max(MAX_PLANNED_IMAGES)
      .default([])
      .describe('Oppføringer som skal ut av planen. Bildesonen og bildet i den røres ikke.'),
  }),
  run(context, input): Promise<AgentResult<ImageBriefView>> {
    return mutatePresentation(context, input, (presentation) => {
      const written = updateImagePlan(
        presentation,
        {
          changes: input.images.map(({ imagePlanId, ...change }) => ({ ...change, id: imagePlanId })),
          removeIds: input.removeImagePlanIds,
        },
        structuralOptions(context),
      )
      if (!written.ok) return written
      return ok({ presentation: written.value, value: imageBriefView(written.value) })
    })
  },
})

export const getImageBrief = defineOperation({
  name: 'get_image_brief',
  summary:
    'Les dekkets bildeplan slik den står nå, og hent den ferdige seriebriefen. `images` er planen strukturert, med fast id, status, sone, aspect ratio, serie, bildet som vises, og de fire tekstfeltene. `remainingOnly` gir bare bildene som mangler eller skal byttes ut. Med `imagePlanIds` får du bare de oppføringene, hver med `prompt`: hele bestillingen for det ene bildet, til å lage det på nytt. ' +
    '`brief` er bestillingen for alle bildene som gjenstår som én tekst: antallet, reglene om at hvert nummer er én separat bildefil, den felles bildekonteksten og én nummerert seksjon per bilde med aspect ratio og motiv. Den er leveransen til brukeren, og den gis videre ordrett – ikke oppsummert, ikke delt opp, ikke skrevet om. Svaret har også kontrollene mot sonene – en tom `issues`-liste betyr at bildeplanen er klar, ikke at oppgaven er ferdig; det svarer `workflow` på.',
  mutates: false,
  scopes: ['presentations:read'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    remainingOnly: z
      .boolean()
      .default(false)
      .describe('Bare bildene som mangler eller skal byttes ut. Resten av planen telles fortsatt i `workflow`.'),
    imagePlanIds: z
      .array(imagePlanIdSchema)
      .min(1)
      .max(MAX_PLANNED_IMAGES)
      .optional()
      .describe('Bare disse oppføringene, med en ferdig bestilling for hvert bilde i `prompt`.'),
  }),
  async run(context, input): Promise<AgentResult<ImageBriefView>> {
    const loaded = await loadPresentation(context, input.presentationId)
    if (!loaded.ok) return loaded
    const { remainingOnly, imagePlanIds } = input
    const known = new Set((loaded.value.imagePlan ?? []).map((entry) => entry.id))
    const unknown = (imagePlanIds ?? []).filter((id) => !known.has(id))
    if (unknown.length > 0) {
      return agentErr('INVALID_ARGUMENT', 'Bildeplanen har ingen oppføring med den id-en.', { imagePlanIds: unknown })
    }
    return ok(imageBriefView(loaded.value, { fields: true, remainingOnly, imagePlanIds }))
  },
})

/* ------------------------------------------------------------------ *
 * inspect_slide
 * ------------------------------------------------------------------ */

export interface SubfieldInspection {
  subfieldId: string
  verticalAlign: VerticalAlign
  /** The text, in the same block format `set_zone_text` accepts. */
  blocks: InspectedBlock[]
}

export interface ZoneInspection {
  nodeId: string
  kind: 'split' | 'leaf'
  /** The zone's rectangle in the logical 1600 × 900 design space. */
  rect: Rect
  /** Split only: how it divides, and into what. Ratios are whole, 1–10. */
  axis?: 'x' | 'y'
  weights?: number[]
  childNodeIds?: string[]
  /**
   * Id-en sonen har i `elements` på sliden (§ 24.2 B): innholdets id, som følger
   * innholdet når det flyttes, eller node-id-en til en delt sone. Mangler for
   * luft, tomme soner og grupper av bare det.
   */
  elementId?: string
  /**
   * Leaf only: the zone has no content object at all.
   *
   * Told apart from `contentKind: 'negative-space'` and `contentKind: 'note'`
   * deliberately. An empty zone is a hole waiting to be filled; negative space
   * is a decision that this part of the composition stays blank; a note is
   * editorial work parked in a zone that is expected to hold something else
   * later. All three draw nothing and none of them has a minimum size, but
   * they are three different states and only one of them is unfinished.
   */
  empty?: boolean
  contentKind?: ZoneContentKind
  /**
   * Leaf only: which content kinds this zone could actually be set to.
   *
   * The same rule the commands refuse by, asked of this zone's rectangle *and*
   * of what it holds today, so a caller can choose from this list instead of
   * trying kinds until one is accepted. Three things shape it: a very small
   * zone answers with the kinds that draw nothing — `negative-space` and
   * `note` — which is not a failure but the intended use of a small zone; a
   * zone that already holds something offers neither of those two, because
   * neither can take a payload with it and the content would have to be
   * cleared first (and by the same rule a zone holding a note with text in it
   * offers nothing but `note`); and the kind the zone already is is always on
   * the list, however small the zone, because that call is how a cramped
   * legacy zone gets repaired. `video` på lista settes med set_zone_video,
   * ikke med set_zone_card.
   */
  availableContentKinds?: ZoneContentKind[]
  /** Titled cards only: the card's own heading, and how it is aligned. */
  cardTitle?: TextSpan[]
  cardTitleAlign?: TextAlign
  /** Picture kinds only: the file, the crop and the caption over it. */
  image?: InspectedImage
  /** Bare videosoner: videoen, eller `null` når sonen venter på en video. */
  video?: InspectedVideo | null
  /**
   * Picture kinds only: whether the rectangle is big enough for each picture
   * kind, once its file arrives.
   *
   * `availableContentKinds` answers what this zone could be *converted* to,
   * which for a zone that is already a picture always includes the kind it is —
   * that is what keeps a cramped legacy zone repairable. This asks the other
   * question, the one a reservation exists for: is the rectangle actually big
   * enough for a picture at all? A later split or a changed ratio can shrink a
   * waiting picture zone below a picture's minimum, and nothing refuses,
   * because nothing is being written.
   *
   * A list rather than a yes or no, because the two picture kinds are not the
   * same reservation: a `titled-image-card` carries a header above the picture
   * and therefore needs a text zone's width and that header's height on top of
   * a picture's minimum. Empty means the zone has become too small for any
   * picture at all.
   */
  reservedImageKinds?: ZoneContentKind[]
  /**
   * How the text fields inside the content divide it, and in what proportions —
   * the card's own layout, one level below the `axis`/`weights` a split reports.
   * `adjust_subfields` takes exactly these two back.
   */
  subfieldAxis?: Axis
  subfieldWeights?: number[]
  /** The text fields inside the content, addressable in a later call. */
  subfields?: SubfieldInspection[]
  /** Kortets farge eller gradient; se `ContentInspection.color`. */
  color?: Fill | null
  /** Kortets egne effekter (§ 14.3); se `ContentInspection.surfaceEffects`. */
  surfaceEffects?: SurfaceEffectOverrides
  /** Files and references this zone shows. */
  assetIds?: string[]
  referenceIds?: string[]
  /** Whether what sits here fits, measured with the headless estimator. */
  fits?: boolean
  overflow?: number
}

/**
 * One slide, read in full.
 *
 * A union rather than one shape with optional halves, for the same reason
 * `Slide` is: a section has no zones and no root node, and a shape that offered
 * them as "sometimes absent" would invite a caller to ask a section for its
 * layout and get `undefined` instead of an answer.
 */
export type SlideInspection =
  | ContentSlideInspection
  | SectionSlideInspection
  | InteractiveSlideInspection
  | VideoSlideInspection

export interface ContentSlideInspection extends ContentSlideSummary, SlideKeyframesView {
  presentationId: string
  revision: string
  rootNodeId: string
  /** The title as spans, so a citation in it survives being read back. */
  titleSpans: TextSpan[]
  titleAlign?: TextAlign
  /**
   * Bare når temaets logo vil stå på tittelens rad (`slides.titleRow`): om den
   * gjør det på denne sliden, eller står i egen stripe fordi sliden ikke har
   * tittel eller tittelen er en kantforankret pille på logoens side.
   */
  logoSharesTitleRow?: boolean
  zones: ZoneInspection[]
}

export interface SectionSlideInspection extends SectionSlideSummary, SlideKeyframesView {
  presentationId: string
  revision: string
  /** Both lines as spans, for symmetry with a content slide's title. */
  titleSpans: TextSpan[]
  subtitleSpans: TextSpan[]
}

/**
 * An interactive slide, inspected.
 *
 * Nothing beyond the summary: there are no zones to report and no text to
 * read back, and the source stays out for the reason it stays out of the
 * listing. What an agent learns here is enough to rename the slide, replace
 * its file, move it, or leave it alone.
 */
export interface InteractiveSlideInspection extends InteractiveSlideSummary {
  presentationId: string
  revision: string
}

/**
 * En videoslide, inspisert. Som for en miniapp er det ingenting utover
 * oversikten: ingen soner, ingen tekst og ingen filer, bare videoen og
 * avspillingsvalgene.
 */
export interface VideoSlideInspection extends VideoSlideSummary {
  presentationId: string
  revision: string
}

/**
 * A zone's content, in the same agent-friendly vocabulary everywhere it is
 * read: on a slide, from `inspect_slide`, and parked in the sandbox, from
 * `list_sandbox_items`. One function, so the two can never drift into
 * describing the same `ZoneContent` two different ways.
 */
/**
 * A picture panel, as an agent reads it.
 *
 * The crop is two numbers between 0 and 1 rather than a description, because
 * that is exactly what `set_image_focus` takes back — an agent that has read a
 * zone can nudge the framing without a second lookup.
 */
export interface InspectedImage {
  assetId: string | null
  focus: { x: number; y: number }
  caption?: { position: CaptionPosition; color: Fill | null; spans: TextSpan[] }
}


export interface ContentInspection {
  contentKind: ZoneContentKind
  /** Titled cards only: the card's own heading, and how it is aligned. */
  cardTitle?: TextSpan[]
  cardTitleAlign?: TextAlign
  /** Picture kinds only: the file, the crop and the caption over it. */
  image?: InspectedImage
  /**
   * Bare videosoner: referansen og avspillingsvalgene, eller `null` når sonen
   * er en ufylt plass. En video har verken tekstfelt eller filer, så
   * `subfields` og `assetIds` er tomme for den.
   */
  video?: InspectedVideo | null
  /**
   * The subfield layout: which way the fields run and how they share the room.
   *
   * Reported even for a single field, because that is the layout a later
   * `adjust_subfields` is written against — an agent that has to guess whether
   * a card is stacked or side by side is an agent that flips it by accident.
   * Absent only when there is no body at all, which is a zone showing a file.
   */
  subfieldAxis?: Axis
  subfieldWeights?: number[]
  /** The text fields inside the content, addressable in a later call. */
  subfields: SubfieldInspection[]
  /**
   * Kortets farge – hex eller gradient – med samme navn og betydning som
   * `color` i set_zone_card: bakgrunnen til et kort uten tittel, tittelplaten
   * til et kort med tittel (også med bilde). `null` betyr at tittelplaten
   * følger inndelingens aksentfarge. Mangler for innhold uten slik farge.
   */
  color?: Fill | null
  /**
   * Kortets egne valg for gjennomsiktighet og bakgrunnsuskarphet (§ 14.3), per
   * flate og egenskap. En flate eller egenskap som mangler, følger temaets
   * `cardEffects` (get_presentation); hele feltet mangler når kortet ikke har
   * valgt noe selv. De samme navnene set_zone_card tar.
   */
  surfaceEffects?: SurfaceEffectOverrides
  /** Files and references this content shows. */
  assetIds: string[]
  referenceIds: string[]
}

/** Fargen set_zone_card tar som `color`, lest tilbake fra feltet den lagres i. */
function contentColor(content: ZoneContent): { color?: Fill | null } {
  switch (content.kind) {
    case 'untitled-card':
      return { color: content.backgroundColor }
    case 'titled-card':
    case 'titled-image-card':
      return { color: content.headerColor }
    default:
      return {}
  }
}

export function inspectContent(content: ZoneContent): ContentInspection {
  const body = bodyOf(content)
  const panel = imagePanelOf(content)
  return {
    contentKind: content.kind,
    ...(hasCardTitle(content)
      ? {
          cardTitle: docToTitleSpans(content.title),
          ...(docToTitleAlign(content.title) ? { cardTitleAlign: docToTitleAlign(content.title) } : {}),
        }
      : {}),
    ...(panel
      ? {
          image: {
            assetId: panel.assetId,
            focus: { ...panel.focus },
            ...(panel.caption
              ? {
                  caption: {
                    position: panel.caption.position,
                    color: panel.caption.color,
                    spans: docToTitleSpans(panel.caption.doc),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(content.kind === 'video'
      ? { video: content.video ? inspectVideo(content.video) : null }
      : {}),
    ...(body ? { subfieldAxis: body.axis, subfieldWeights: [...body.weights] } : {}),
    subfields:
      body?.subfields.map((field) => ({
        subfieldId: field.id,
        verticalAlign: field.verticalAlign ?? DEFAULT_VERTICAL_ALIGN,
        blocks: docToBlocks(field.doc),
      })) ?? [],
    ...contentColor(content),
    ...(hasSurfaces(content) && content.surfaceEffects ? { surfaceEffects: structuredClone(content.surfaceEffects) } : {}),
    assetIds: contentAssetIds(content),
    referenceIds: contentCitationIds(content),
  }
}

export const inspectSlide = defineOperation({
  name: 'inspect_slide',
  summary:
    'Strukturen i én slide: soner, sone-id-er, geometri, tekst og hva som ligger i dem – også kortenes farge eller gradient (`color`) og egne valg for bakgrunnseffekter – opasitet, uskarphet og lysstyrke (`surfaceEffects`), med de samme navnene set_zone_card tar. Det kortet ikke har valgt selv, følger temaets cardEffects fra get_presentation. For vanlige slides og inndelinger også nøkkelbildene (`keyframes`), som sier hvordan sliden ser ut på bestemte tidspunkter i presentasjonen, og `elements`, alt de kan styre.',
  mutates: false,
  scopes: ['presentations:read'],
  input: z.strictObject({
    presentationId: presentationIdSchema,
    slideId: slideIdSchema,
    keyframe: keyframeRefSchema
      .optional()
      .describe(
        'Valgfritt: id-en eller nummeret til et nøkkelbilde (1 er det første). Hvordan hvert element tegnes der, med alt over det regnet med, kommer med som keyframeState.',
      ),
  }),
  async run(context, input): Promise<AgentResult<SlideInspection>> {
    const loaded = await loadPresentation(context, input.presentationId)
    if (!loaded.ok) return loaded

    const presentation = loaded.value
    const index = presentation.slides.findIndex((slide) => slide.id === input.slideId)
    const slide = findSlide(presentation, input.slideId)
    if (!slide) {
      return agentErr('SLIDE_NOT_FOUND', 'Fant ikke sliden.', {
        presentationId: presentation.id,
        slideId: input.slideId,
      })
    }

    const at = input.keyframe === undefined ? ok(undefined) : keyframeIndex(slide, input.keyframe)
    if (!at.ok) return at
    const summary = summarizeSlide(presentation, slide, index)
    const revision = presentationRevision(presentation)
    if (slide.kind === 'section' && summary.kind === 'section') {
      return agentOk({
        ...summary,
        presentationId: presentation.id,
        revision,
        titleSpans: docToTitleSpans(slide.title),
        subtitleSpans: docToTitleSpans(slide.subtitle),
        ...slideKeyframesView(presentation, slide, at.value),
      })
    }
    if (summary.kind === 'interactive' || summary.kind === 'video') {
      return agentOk({ ...summary, presentationId: presentation.id, revision })
    }
    if (slide.kind !== 'content' || summary.kind !== 'content') {
      return agentErr('SLIDE_NOT_FOUND', 'Fant ikke sliden.', {
        presentationId: presentation.id,
        slideId: input.slideId,
      })
    }
    return agentOk({
      ...summary,
      presentationId: presentation.id,
      revision,
      rootNodeId: slide.root.id,
      titleSpans: docToTitleSpans(slide.title),
      ...(docToTitleAlign(slide.title) ? { titleAlign: docToTitleAlign(slide.title) } : {}),
      ...logoRowInspection(slide, presentation, context),
      zones: inspectZones(slide, presentation, context),
      ...slideKeyframesView(presentation, slide, at.value),
    })
  },
})

function logoRowInspection(
  slide: ContentSlide,
  presentation: Presentation,
  context: AgentContext,
): { logoSharesTitleRow?: boolean } {
  const options = { ...geometryForDeck(presentation), ...context.geometry }
  if (!options.logo?.titleRow) return {}
  return { logoSharesTitleRow: computeSlideGeometry(slide, options).titleRow !== null }
}

function inspectZones(
  slide: ContentSlide,
  presentation: Presentation,
  context: AgentContext,
): ZoneInspection[] {
  // The theme scales the gap and the title zone, so the rects reported are the
  // ones the fit guard measures against — not a second, unthemed geometry.
  const rects = computeSlideGeometry(slide, {
    ...geometryForDeck(presentation),
    ...context.geometry,
  }).rects
  const zones: ZoneInspection[] = []
  collectZones(slide.root, rects, fitContextFor(presentation), context, zones)
  const elements = new Set(slideElements(slide).map((element) => element.id))
  return zones.map((zone) => (elements.has(zone.nodeId) ? { ...zone, elementId: zone.nodeId } : zone))
}

function collectZones(
  node: LayoutNode,
  rects: Map<string, Rect>,
  fitContext: FitContext,
  context: AgentContext,
  out: ZoneInspection[],
): void {
  const rect = rects.get(node.id)
  if (!rect) return

  if (node.kind === 'split') {
    out.push({
      nodeId: node.id,
      kind: 'split',
      rect,
      axis: node.axis,
      weights: [...node.weights],
      childNodeIds: node.children.map((child) => child.id),
    })
    for (const child of node.children) collectZones(child, rects, fitContext, context, out)
    return
  }

  // The same rule the command refuses by and the editor's picker greys its
  // buttons by, asked of this zone's rectangle *and* of what it holds today —
  // so an agent reading a zone learns what it may ask for rather than
  // discovering it one rejection at a time. Asked with only the rectangle it
  // would advertise air for a zone full of text, and hide a cramped zone's own
  // kind, which the command deliberately still accepts.
  const tokens = themeMetrics(fitContext.theme)
  const kinds = availableContentKinds(rect, node.content, tokens)

  if (!node.content) {
    out.push({ nodeId: node.id, kind: 'leaf', rect, empty: true, availableContentKinds: kinds })
    return
  }

  const content = node.content
  const waitingPanel = imagePanelOf(content)
  // The same checker the commands run under, so "does it fit" has one answer.
  const fit = (context.fits ?? estimateFit)(content, rect, fitContext)
  out.push({
    nodeId: node.id,
    kind: 'leaf',
    rect,
    empty: false,
    availableContentKinds: kinds,
    ...(isKeyframeContent(content) ? { elementId: content.id } : {}),
    ...inspectContent(content),
    // See `ZoneInspection.reservedImageKinds`: only a zone that is waiting for a
    // file has a question to answer here, and each picture kind's own minimum
    // answers it.
    ...(waitingPanel && !waitingPanel.assetId
      ? {
          reservedImageKinds: IMAGE_CONTENT_KINDS.filter((kind) =>
            contentKindFitsRect(kind, rect, tokens),
          ),
        }
      : {}),
    fits: fit.fits,
    overflow: fit.overflow,
  })
}

export const deckOperations = [
  listPresentations,
  getPresentation,
  createPresentationOperation,
  setPresentationTitleOperation,
  setImageContextOperation,
  planDeckImages,
  getImageBrief,
  inspectSlide,
]
