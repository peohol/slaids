/**
 * Runtime schema for everything that is persisted or imported.
 *
 * Zod validates the *shape*; the layout tree's structural invariants
 * (`children.length === weights.length`, 2..10 children, ...) are validated by
 * `validateTree` so the two concerns stay separate and both stay readable.
 */

import { z } from 'zod'
import { FONT_SCALE_RANGE, SPACING_RANGE } from './metrics'
import {
  INTERACTIVE_STYLE_CONTRACTS,
  MAX_IMAGE_CONTEXT_CHARS,
  MAX_PLANNED_IMAGES,
  MAX_PLANNED_IMAGE_FIELD_CHARS,
  REQUIRED_PLANNED_IMAGE_FIELDS,
  plannedImageFieldIsBlank,
  MAX_SPLIT_CHILDREN,
  MAX_ZONE_RATIO,
  MIN_SPLIT_CHILDREN,
  MIN_ZONE_RATIO,
  TITLED_CARD_STYLES,
  SLIDE_TITLE_STYLES,
  LOGO_MIN_HEIGHT,
  LOGO_SECTION_PLACEMENTS,
  LOGO_SECTION_VISIBILITIES,
  LOGO_SLIDE_POSITIONS,
  SLIDE_HEIGHT,
  type PlannedImageField,
} from './constants'
import { validateTree } from './layout'
import { quantizeStoredRatios } from './ratios'
import { interactiveBudgetRefusal, storedInteractiveRefusal } from './interactive'
import { videoMediaRefusal } from './video'
import type { ImageDepositStatus } from './imageDeposit'
import { MAX_GRADIENT_STOPS, MIN_GRADIENT_STOPS, gradientRefusal } from './gradient'
import type { Fill } from './fill'
import { meshFillRefusal, type MeshFill } from './meshFill'
import {
  pickThemeSurfaceEffects,
  surfaceOverridesRefusal,
  themeSurfaceEffectsRefusal,
  type SurfaceEffectOverrides,
  type ThemeSurfaceEffects,
} from './surfaceEffect'
import { boxShadowOrDefault, boxShadowRefusal, type BoxShadow } from './boxShadow'
import { pickThemeFonts, themeFontsRefusal, type ThemeFonts } from './fonts'
import type { LayoutNode, Presentation, RichNode, ZoneContentKind } from './types'
import { CITATION_STYLES } from './citationStyle'
import { TRANSITION_KINDS, transitionRefusal } from './transitions'
import { presentationStepsRefusal, type StepsRefusal } from './stepIntegrity'
import { keyframesRefusal } from './keyframes/integrity'
import {
  ELEMENT_ALIGNMENTS,
  ELEMENT_CLASSES,
  HORIZONTAL_EDGES,
  KEYFRAME_EASINGS,
  VERTICAL_EDGES,
  presetsRefusal,
} from './keyframes/model'

export const CURRENT_SCHEMA_VERSION = 32

const hexColor = z.string().regex(/^#[0-9a-fA-F]{3,8}$/, 'Ugyldig fargeverdi')

const percent = z.number().finite().min(0).max(100)

/**
 * En gradient (§ 14.1). Formen står her; om verdiene henger sammen – rekkefølge,
 * én skrivemåte, ett midtpunkt per fargepar – spørres `gradientRefusal` om, den
 * samme regelen normaliseringen for mennesker og agenter følger.
 */
const gradientStopSchema = z.object({
  color: z.string(),
  start: percent,
  end: percent,
})
const gradientBaseShape = {
  stops: z.array(gradientStopSchema).min(MIN_GRADIENT_STOPS).max(MAX_GRADIENT_STOPS),
  midpoints: z.array(z.number().finite()).max(MAX_GRADIENT_STOPS - 1),
  aspectRatio: z.number().finite().nullable(),
}
export const gradientSchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('linear'), angle: z.number().finite(), ...gradientBaseShape }),
    z.object({ type: z.literal('radial'), center: z.object({ x: percent, y: percent }), ...gradientBaseShape }),
  ])
  .superRefine((gradient, context) => {
    const refusal = gradientRefusal(gradient)
    if (refusal) context.addIssue({ code: 'custom', message: refusal })
  })

/**
 * En mesh-gradient (§ 14.2). Hele kontrollen – formen, grensene, den ene
 * skrivemåten og geometrien – er `meshFillRefusal`, den samme som
 * normaliseringen for mennesker, biblioteket og agentene følger. Ukjente felt
 * slipper ikke gjennom: de er ikke en del av den lagrede formen.
 */
export const meshFillSchema = z
  .looseObject({ type: z.literal('mesh') })
  .superRefine((fill, context) => {
    const refusal = meshFillRefusal(fill)
    if (refusal) context.addIssue({ code: 'custom', message: refusal })
  }) as unknown as z.ZodType<MeshFill>

/** Et fyll: en hex-farge, en lineær eller radiær gradient eller en mesh-gradient. */
export const fillSchema: z.ZodType<Fill> = z.union([hexColor, gradientSchema, meshFillSchema])

const axisSchema = z.union([z.literal('x'), z.literal('y')])

const richMarkSchema = z.object({
  type: z.string(),
  attrs: z.record(z.string(), z.unknown()).optional(),
})

/**
 * Fargen en overskrift (en pille) har valgt: ingen, en farge eller en
 * gradient. Attributtene er ellers løse, så en gradient der må være gyldig.
 */
const headingColorSchema = z.union([z.null(), z.string(), gradientSchema, meshFillSchema])

export const richNodeSchema: z.ZodType<RichNode> = z.lazy(() =>
  z
    .object({
      type: z.string(),
      attrs: z.record(z.string(), z.unknown()).optional(),
      content: z.array(richNodeSchema).optional(),
      marks: z.array(richMarkSchema).optional(),
      text: z.string().optional(),
    })
    .superRefine((node, context) => {
      if (node.type !== 'heading' || node.attrs?.color === undefined) return
      if (!headingColorSchema.safeParse(node.attrs.color).success)
        context.addIssue({ code: 'custom', message: 'Overskriftsfargen må være en farge.', path: ['attrs', 'color'] })
    }),
)

export const richDocSchema = z.object({
  type: z.literal('doc'),
  content: z.array(richNodeSchema).optional(),
})

export const verticalAlignSchema = z.enum(['top', 'middle', 'bottom'])

export const subfieldSchema = z.object({
  id: z.string().min(1),
  doc: richDocSchema,
  verticalAlign: verticalAlignSchema.optional(),
})

export const cardBodySchema = z
  .object({
    axis: axisSchema,
    weights: z.array(z.number().finite().positive()).min(1),
    subfields: z.array(subfieldSchema).min(1),
  })
  .refine((body) => body.weights.length === body.subfields.length, {
    message: 'Antall vekter må matche antall subfelt',
  })

export const captionPositionSchema = z.enum(['top', 'middle', 'bottom'])

export const imageCaptionSchema = z.object({
  doc: richDocSchema,
  position: captionPositionSchema,
  color: fillSchema.nullable(),
})

/**
 * The crop is a *view* onto the file, so both coordinates are bounded: a focus
 * outside 0..1 would frame a part of the picture that does not exist.
 */
export const imagePanelSchema = z.object({
  assetId: z.string().min(1).nullable(),
  focus: z.object({
    x: z.number().finite().min(0).max(1),
    y: z.number().finite().min(0).max(1),
  }),
  caption: imageCaptionSchema.nullable(),
  /* Optional, and no schema version bump, for the reason `imageContext` is:
     a panel that is not part of an image deposit is exactly the panel every
     document written before deposits existed already has. Whether the numbers
     across the deck still spell out 1‥N is *not* asked here — that is a
     question about the slides as a whole, and `depositIsOpen` answers it, so a
     deck whose numbered zone was deleted stays openable and simply stops
     offering the deposit. See `domain/imageDeposit.ts`. */
  depositIndex: z.number().int().min(1).max(MAX_PLANNED_IMAGES).optional(),
})

/**
 * En video (§ 26.1). Formen står her; hva verdiene kan være – en gyldig id, hele
 * sekunder, slutt etter start, en etikett på én linje – spørres
 * `videoMediaRefusal` om, den samme regelen kommandoene og agenten bruker. Ukjente
 * felt (en innlimt lenke, HTML, et token) faller bort ved lesing og lagres aldri.
 */
export const videoMediaSchema = z
  .object({
    source: z.discriminatedUnion('provider', [
      z.object({ provider: z.literal('youtube'), videoId: z.string() }),
      // Delingsnøkkelen til en unotert Vimeo-video (§ 26.1, 1B). Et nytt
      // medlem i unionen trenger ingen migrering: ingen eksisterende video
      // endrer form.
      z.object({ provider: z.literal('vimeo'), videoId: z.string(), hash: z.string().optional() }),
      // En fil i Google Drive, med Drives delingsnøkkel for eldre filer (§ 26.1, etappe 3).
      z.object({ provider: z.literal('google-drive'), fileId: z.string(), resourceKey: z.string().optional() }),
    ]),
    playback: z.object({
      startSeconds: z.number(),
      endSeconds: z.number().nullable(),
      autoplay: z.boolean(),
      muted: z.boolean(),
    }),
    label: z.string().optional(),
  })
  .superRefine((media, context) => {
    const refusal = videoMediaRefusal(media)
    if (refusal) context.addIssue({ code: 'custom', message: refusal.error.message })
  })

/**
 * Bakgrunnseffektene (§ 14.3). Formen og grensene er
 * `domain/surfaceEffect.ts` sine, den samme regelen kommandoene, editoren og
 * agentene følger. Ukjente felt slipper ikke gjennom.
 */
export const cardEffectsSchema = z
  .looseObject({})
  .superRefine((value, context) => {
    const refusal = themeSurfaceEffectsRefusal(value)
    if (refusal) context.addIssue({ code: 'custom', message: refusal })
  })
  .transform((value) => pickThemeSurfaceEffects(value as unknown as ThemeSurfaceEffects)) as unknown as z.ZodType<ThemeSurfaceEffects>

/** Temaets skrifter (§ 15.6 B). Formen og reglene er `domain/fonts.ts` sine. */
export const themeFontsSchema = z
  .looseObject({})
  .superRefine((value, context) => {
    const refusal = themeFontsRefusal(value)
    if (refusal) context.addIssue({ code: 'custom', message: refusal })
  })
  .transform((value) => pickThemeFonts(value as unknown as ThemeFonts)) as unknown as z.ZodType<ThemeFonts>

/** Temaets skygge (§ 15.6 C). Formen og grensene er `domain/boxShadow.ts` sine. */
export const boxShadowSchema = z
  .looseObject({})
  .superRefine((value, context) => {
    const refusal = boxShadowRefusal(value)
    if (refusal) context.addIssue({ code: 'custom', message: refusal })
  })
  .transform((value) => boxShadowOrDefault(value)) as unknown as z.ZodType<BoxShadow>

/**
 * Et innholds egne effekter, i kanonisk form for innholdstypen: bare flatene
 * den har, ingen tomme objekter (`surfaceOverridesRefusal`).
 */
function surfaceOverridesSchema(kind: ZoneContentKind) {
  return z
    .looseObject({})
    .superRefine((value, context) => {
      const refusal = surfaceOverridesRefusal(kind, value)
      if (refusal) context.addIssue({ code: 'custom', message: refusal })
    })
    .optional() as unknown as z.ZodOptional<z.ZodType<SurfaceEffectOverrides>>
}

export const zoneContentSchema = z.discriminatedUnion('kind', [
  /* Deliberate air. An id and a kind and nothing else — «no payload» is what
     this content *is*, so the shape says so rather than leaving room for one.
     Adding a member to this union needs no migration: no document that exists
     changes shape, and a stored empty leaf is still `content: null`, which is
     the other, older thing and stays it. */
  z.object({
    id: z.string().min(1),
    kind: z.literal('negative-space'),
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('container'),
    body: cardBodySchema,
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('untitled-card'),
    backgroundColor: fillSchema,
    body: cardBodySchema,
    surfaceEffects: surfaceOverridesSchema('untitled-card'),
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('titled-card'),
    headerColor: fillSchema.nullable(),
    title: richDocSchema,
    body: cardBodySchema,
    surfaceEffects: surfaceOverridesSchema('titled-card'),
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('image'),
    image: imagePanelSchema,
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('titled-image-card'),
    headerColor: fillSchema.nullable(),
    title: richDocSchema,
    image: imagePanelSchema,
    surfaceEffects: surfaceOverridesSchema('titled-image-card'),
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal('video'),
    video: videoMediaSchema.nullable(),
  }),
])

export const layoutNodeSchema: z.ZodType<LayoutNode> = z.lazy(() =>
  z.union([
    z.object({
      id: z.string().min(1),
      kind: z.literal('leaf'),
      content: zoneContentSchema.nullable(),
    }),
    z.object({
      id: z.string().min(1),
      kind: z.literal('split'),
      axis: axisSchema,
      /* Whole ratios, not any positive number: what a finished layout is
         stored with is the ladder an author can read back and type in again.
         Decimals from before the rule are quantised by the migration chain, so
         nothing that was readable becomes unopenable — see `migrate11to12`. */
      weights: z
        .array(z.number().int().min(MIN_ZONE_RATIO).max(MAX_ZONE_RATIO))
        .min(MIN_SPLIT_CHILDREN)
        .max(MAX_SPLIT_CHILDREN),
      children: z.array(layoutNodeSchema).min(MIN_SPLIT_CHILDREN).max(MAX_SPLIT_CHILDREN),
    }),
  ]),
)

/**
 * En overgangsinnstilling (§ 24.1). Formen står her; om varigheten er lovlig,
 * spørres `transitionRefusal` om, den samme regelen kommandoene følger.
 */
export const slideTransitionSchema = z
  .object({
    kind: z.enum(TRANSITION_KINDS),
    durationMs: z.number().optional(),
  })
  .superRefine((transition, context) => {
    const refusal = transitionRefusal(transition)
    if (refusal) context.addIssue({ code: 'custom', message: refusal, path: ['durationMs'] })
  })

/**
 * Presentasjonstrinnene på en innholdsslide (§ 24.1 A). Formen står her;
 * reglene som avhenger av sliden – målene finnes, én handling av hver type,
 * lovlige varigheter – er `presentationStepsRefusal`, som
 * `validatePresentation` spør sammen med treets invarianter.
 */
const stepTargetsSchema = z.array(z.string().min(1))
const stepDurationSchema = z.number().optional()
export const stepActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('reveal'), targets: stepTargetsSchema, durationMs: stepDurationSchema }),
  z.object({ kind: z.literal('hide'), targets: stepTargetsSchema, durationMs: stepDurationSchema }),
  z.object({
    kind: z.literal('highlight'),
    targets: stepTargetsSchema,
    durationMs: stepDurationSchema,
    dimOpacity: z.number().optional(),
  }),
  z.object({ kind: z.literal('clear-highlight'), durationMs: stepDurationSchema }),
])
export const presentationStepSchema = z.object({
  id: z.string().min(1),
  actions: z.array(stepActionSchema),
})
export const presentationStepsSchema = z.object({
  steps: z.array(presentationStepSchema),
  initialVisibility: z.record(z.string(), z.enum(['hidden', 'visible'])).optional(),
})

/**
 * Formen på nøkkelbilder og hurtiginnstillinger (§ 24.2 A og K). Reglene – at
 * elementene finnes og har egenskapene, og grensene for verdiene – er
 * `keyframesRefusal` og `presetsRefusal`, som `validatePresentation` spør med
 * hele sliden for hånden.
 */
const elementValuesShape = {
  opacity: z.number().optional(),
  x: z.union([z.number(), z.enum(HORIZONTAL_EDGES)]).optional(),
  y: z.union([z.number(), z.enum(VERTICAL_EDGES)]).optional(),
  align: z.enum(ELEMENT_ALIGNMENTS).optional(),
}

const elementStateSchema = z.object({
  ...elementValuesShape,
  panel: z.literal('down').optional(),
  written: z.literal(false).optional(),
  motion: z
    .object({
      durationMs: z.number().optional(),
      easing: z.enum(KEYFRAME_EASINGS).optional(),
      delayMs: z.number().optional(),
    })
    .optional(),
})

export const keyframeSchema = z.object({
  id: z.string().min(1),
  entry: z
    .object({
      start: z.literal('auto').optional(),
      waitMs: z.number().optional(),
      durationMs: z.number().optional(),
      easing: z.enum(KEYFRAME_EASINGS).optional(),
    })
    .optional(),
  elements: z.record(z.string().min(1), elementStateSchema).optional(),
})

export const keyframePresetSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  elementClass: z.enum(ELEMENT_CLASSES),
  values: z.object({
    ...elementValuesShape,
    panel: z.enum(['up', 'down']).optional(),
    written: z.boolean().optional(),
  }),
})

export const contentSlideSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('content'),
  title: richDocSchema.nullable(),
  root: layoutNodeSchema,
  transition: slideTransitionSchema.optional(),
  presentationSteps: presentationStepsSchema.optional(),
  keyframes: z.array(keyframeSchema).optional(),
})

/**
 * A section slide.
 *
 * Two documents and two colours — no layout and no alignment: a section is
 * always centred, and the colours are the defaults it hands to every page from
 * itself up to the next section.
 */
export const sectionSlideSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('section'),
  title: richDocSchema,
  subtitle: richDocSchema,
  accentColor: fillSchema,
  backgroundColor: fillSchema,
  transition: slideTransitionSchema.optional(),
  sectionTransition: slideTransitionSchema.optional(),
  keyframes: z.array(keyframeSchema).optional(),
})

/**
 * An interactive slide.
 *
 * Strings and nothing else: no layout tree, no title zone, no colours of its
 * own — it is drawn in the governing section's. `html` is a bounded field for
 * exactly this kind, never an extension of the rich-text model.
 *
 * The shape is here; what the strings may *contain* is
 * `storedInteractiveRefusal` in `domain/interactive.ts`, asked by
 * `validatePresentation` below in the same breath as the layout-tree
 * invariants. Both halves are checked on every load, and neither is restated:
 * a stored slide meets exactly what a command demands because it is asked the
 * command's own question.
 */
export const interactiveSlideSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('interactive'),
  name: z.string(),
  fileName: z.string(),
  html: z.string(),
  /* Read from the list rather than written out, so adding a version is one
     edit in `constants.ts` and not two that can disagree. */
  styleContract: z.literal([...INTERACTIVE_STYLE_CONTRACTS]),
  transition: slideTransitionSchema.optional(),
})

/** En videoslide: bare videoen, ingen sonetre, tittel eller farger. */
export const videoSlideSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('video'),
  video: videoMediaSchema,
  transition: slideTransitionSchema.optional(),
})

export const slideSchema = z.discriminatedUnion('kind', [
  contentSlideSchema,
  sectionSlideSchema,
  interactiveSlideSchema,
  videoSlideSchema,
])

export const themeLogoSchema = z.object({
  assetId: z.string().min(1),
  aspect: z.number().finite().positive(),
  sections: z.object({
    visibility: z.enum(LOGO_SECTION_VISIBILITIES),
    placement: z.enum(LOGO_SECTION_PLACEMENTS),
    height: z.number().finite().min(LOGO_MIN_HEIGHT).max(SLIDE_HEIGHT),
  }),
  slides: z.object({
    visible: z.boolean(),
    position: z.enum(LOGO_SLIDE_POSITIONS),
    height: z.number().finite().min(LOGO_MIN_HEIGHT).max(SLIDE_HEIGHT),
    titleRow: z.boolean(),
  }),
})

export const themeSchema = z.object({
  fonts: themeFontsSchema,
  spacing: z.number().finite().min(SPACING_RANGE.min).max(SPACING_RANGE.max),
  fontScale: z.number().finite().min(FONT_SCALE_RANGE.min).max(FONT_SCALE_RANGE.max),
  boxShadows: z.boolean(),
  boxShadow: boxShadowSchema,
  titledCardStyle: z.enum(TITLED_CARD_STYLES),
  slideTitleStyle: z.enum(SLIDE_TITLE_STYLES),
  cardEffects: cardEffectsSchema,
  progressIndicator: z.boolean(),
  logo: themeLogoSchema.optional(),
})

export const referenceSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  authors: z.string(),
  url: z.string(),
  year: z.string(),
})

export const sandboxItemSchema = z.object({
  id: z.string().min(1),
  content: zoneContentSchema,
  createdAt: z.string(),
  note: z.string(),
})

/**
 * One ordered list, one level deep: a category is a row beside the loose ideas
 * and holds ideas only. The nesting rule is in the shape rather than in a
 * separate check, so a category holding a category cannot validate.
 */
export const ideaSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('idea'),
  text: z.string(),
})

export const ideaCategorySchema = z.object({
  id: z.string().min(1),
  kind: z.literal('category'),
  text: z.string(),
  color: hexColor,
  ideas: z.array(ideaSchema),
})

export const ideaRowSchema = z.union([ideaSchema, ideaCategorySchema])

export const assetRefSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  mimeType: z.string(),
  byteSize: z.number().int().nonnegative(),
  width: z.number().finite().nonnegative(),
  height: z.number().finite().nonnegative(),
  isVector: z.boolean(),
  /* Optional, and no schema version bump: a reference without it is a file
     nobody has hashed yet, not an older kind of document. See `assetHash.ts`. */
  contentHash: z.string().regex(/^[0-9a-f]{64}$/).optional(),
})

/**
 * One planned picture: the zone it is for, and the four things the brief says
 * about it. See `domain/imagePlan.ts`.
 *
 * The motif and the composition are required *here* as well as on the command
 * that writes them, and that is not defensive duplication between internal
 * layers: this is the other system boundary. A `.slaids` archive is a file a
 * person can edit, so without it a document could arrive carrying a plan the
 * normal write path would have refused — and generate a brief with a picture
 * that shows nothing. Which fields those are is `REQUIRED_PLANNED_IMAGE_FIELDS`,
 * asked rather than restated, so the two cannot come to disagree.
 */
const requiredPlanField = z
  .string()
  .max(MAX_PLANNED_IMAGE_FIELD_CHARS)
  .refine((value) => !plannedImageFieldIsBlank(value), { message: 'Feltet kan ikke være tomt' })

const optionalPlanField = z.string().max(MAX_PLANNED_IMAGE_FIELD_CHARS)

function planField(name: PlannedImageField) {
  return REQUIRED_PLANNED_IMAGE_FIELDS.includes(name) ? requiredPlanField : optionalPlanField
}

export const plannedImageSchema = z.object({
  slideId: z.string().min(1),
  nodeId: z.string().min(1),
  subject: planField('subject'),
  composition: planField('composition'),
  requirements: planField('requirements'),
  avoid: planField('avoid'),
})

/**
 * Where the deck is in handing its pictures over. See `domain/imageDeposit.ts`.
 *
 * The status list is read off the type rather than written out again, so a
 * state added to the union is a type error here until it is stored.
 */
export const imageDepositSchema = z.object({
  status: z.enum(['pending', 'completed', 'abandoned'] satisfies ImageDepositStatus[]),
  expectedCount: z.number().int().min(0).max(MAX_PLANNED_IMAGES),
})

export const presentationSchema = z.object({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  id: z.string().min(1),
  title: z.string(),
  folderId: z.string().nullable(),
  /* Optional: a document without it is a deck nobody has written a shared
     image context for, not an older kind of document — the same reason
     `AssetRef.contentHash` is optional. See `Presentation.imageContext`. */
  imageContext: z.string().max(MAX_IMAGE_CONTEXT_CHARS).optional(),
  /* Optional for the same reason, and bounded for the reason every editorial
     field on the document is: it rides inside the presentation on every save.
     Whether an entry still points at a picture zone is *not* asked here —
     that is a question about the slides, and `checkImagePlan` answers it, so a
     deck whose tree was re-split stays openable and reports the mismatch
     instead of failing validation. */
  imagePlan: z.array(plannedImageSchema).max(MAX_PLANNED_IMAGES).optional(),
  /* Optional for the same reason again: absent is a deck that never planned an
     image deposit, which is not the same as one that gave up on it. */
  imageDeposit: imageDepositSchema.optional(),
  /* Valgfritt: fraværende er en presentasjon uten egne hurtiginnstillinger. */
  keyframePresets: z.array(keyframePresetSchema).optional(),
  /* Valgfritt av samme grunn: fraværende er en presentasjon som viser
     QR-kodesiden når den deles. Se `DeckSource.shareQrPage`. */
  shareQrPage: z.boolean().optional(),
  /* Påkrevd fra v30: hver presentasjon har sin egen henvisningsstil, så et
     senere skifte av brukerens standardvalg aldri endrer den. Et dokument fra
     før får stilen det viste skrevet inn (`src/domain/citationStyle.ts`). */
  citationStyle: z.enum(CITATION_STYLES),
  /* Valgfritt: fraværende er ingen overgang, slik alle dekk fra før v31
     skiftet side. Se `DeckSource.transition`. */
  transition: slideTransitionSchema.optional(),
  theme: themeSchema,
  /* At least one slide, and the first one is a section. The refinement is the
     runtime half of `DeckSlides`: it is the only place a stored document is
     asked the question, and everything downstream is typed as though it can
     only have been answered yes. */
  slides: z
    .array(slideSchema)
    .min(1)
    .refine((slides) => slides[0]?.kind === 'section', {
      message: 'Første slide må være en inndeling',
    }),
  references: z.array(referenceSchema),
  sandbox: z.array(sandboxItemSchema),
  sandboxSlides: z.array(contentSlideSchema).optional(),
  ideas: z.array(ideaRowSchema),
  assets: z.array(assetRefSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const folderSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  createdAt: z.string(),
})

export const layoutTemplateSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  hasTitle: z.boolean(),
  root: layoutNodeSchema,
  createdAt: z.string(),
})

/**
 * Innholdet i en temamal (§ 15.4): temaet uten logo, forsidens to farger og
 * logoen – filens beskrivelse og innstillingene, aldri filen selv og aldri en
 * fil-id, som alltid er presentasjonens egen. Typene står i
 * `domain/themeTemplate.ts`.
 */
export const themeTemplateContentSchema = z.object({
  theme: themeSchema.omit({ logo: true }),
  front: z.object({ backgroundColor: fillSchema, accentColor: fillSchema }),
  logo: z
    .object({
      file: assetRefSchema.omit({ id: true }),
      settings: themeLogoSchema.omit({ assetId: true }),
    })
    .nullable(),
})

export const clipboardPayloadSchema = z.object({
  format: z.literal('application/x-slaids-content'),
  version: z.literal(1),
  content: zoneContentSchema,
  assets: z.array(assetRefSchema),
})

export const slaidsFileManifestSchema = z.object({
  format: z.literal('slaids-backup'),
  version: z.literal(1),
  exportedAt: z.string(),
  presentationCount: z.number().int().nonnegative(),
})

export type ValidationIssue = { path: string; message: string }

export interface SchemaResult<T> {
  ok: boolean
  value?: T
  issues: ValidationIssue[]
}

function toIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }))
}

/** Hvor i en sekvens en avvisning står, som sti etter `presentationSteps`. */
function stepsIssuePath(refusal: StepsRefusal): string {
  if (refusal.stepIndex === undefined) return refusal.targetId ? `.initialVisibility.${refusal.targetId}` : ''
  const action = refusal.actionIndex === undefined ? '' : `.actions.${refusal.actionIndex}`
  return `.steps.${refusal.stepIndex}${action}`
}

/** Validate a presentation, including layout-tree invariants. */
export function validatePresentation(input: unknown): SchemaResult<Presentation> {
  const parsed = presentationSchema.safeParse(input)
  if (!parsed.success) return { ok: false, issues: toIssues(parsed.error) }

  const issues: ValidationIssue[] = []
  const validateKeyframes = (
    slide: z.infer<typeof contentSlideSchema> | z.infer<typeof sectionSlideSchema>,
    path: string,
  ): void => {
    if (!slide.keyframes) return
    if (slide.kind === 'content' && slide.presentationSteps) {
      issues.push({ path: `${path}.keyframes`, message: 'En slide kan ikke ha både presentasjonstrinn og nøkkelbilder.' })
    }
    const refusal = keyframesRefusal(slide, slide.keyframes)
    if (!refusal) return
    const at = refusal.keyframeIndex === undefined ? '' : `.${refusal.keyframeIndex}`
    const element = refusal.elementId === undefined ? '' : `.elements.${refusal.elementId}`
    issues.push({ path: `${path}.keyframes${at}${element}`, message: refusal.message })
  }
  const validateContentTree = (slide: z.infer<typeof contentSlideSchema>, path: string): void => {
    for (const violation of validateTree(slide.root)) {
      issues.push({ path: `${path}.root.${violation.nodeId}`, message: violation.message })
    }
    if (slide.presentationSteps) {
      const refusal = presentationStepsRefusal(slide, slide.presentationSteps)
      if (refusal) issues.push({ path: `${path}.presentationSteps${stepsIssuePath(refusal)}`, message: refusal.message })
    }
    validateKeyframes(slide, path)
  }
  parsed.data.slides.forEach((slide, index) => {
    if (slide.kind === 'interactive') {
      const refusal = storedInteractiveRefusal(slide)
      if (refusal) issues.push({ path: `slides.${index}`, message: refusal.error.message })
      return
    }
    if (slide.kind === 'content') validateContentTree(slide, `slides.${index}`)
    if (slide.kind === 'section') validateKeyframes(slide, `slides.${index}`)
  })
  const presets = parsed.data.keyframePresets && presetsRefusal(parsed.data.keyframePresets)
  if (presets) {
    issues.push({ path: `keyframePresets${presets.index === undefined ? '' : `.${presets.index}`}`, message: presets.message })
  }
  const slideIds = new Set(parsed.data.slides.map((slide) => slide.id))
  parsed.data.sandboxSlides?.forEach((slide, index) => {
    if (slideIds.has(slide.id)) {
      issues.push({ path: `sandboxSlides.${index}.id`, message: 'Den samme sliden finnes flere ganger.' })
    }
    slideIds.add(slide.id)
    validateContentTree(slide, `sandboxSlides.${index}`)
  })
  /*
   * The deck-wide budget, which no single slide can be measured against: every
   * miniapp can be inside the per-file limit while the document as a whole is
   * larger than the transports that have to carry it. A `.slaids` archive is
   * the door this closes — it is written by hand as easily as by Slaids, and it
   * reaches the repository without passing a command.
   */
  const overBudget = interactiveBudgetRefusal({ slides: parsed.data.slides }, 0)
  if (overBudget) issues.push({ path: 'slides', message: overBudget.error.message })
  if (issues.length > 0) return { ok: false, issues }
  // The refinement above is what makes this cast a statement of fact rather
  // than a hope: a `slides` array that reached here opens with a section.
  return { ok: true, value: parsed.data as unknown as Presentation, issues: [] }
}

/**
 * Validate a stored template, repairing the one thing about it that changed.
 *
 * A template is layout and nothing else, and it carries no `schemaVersion` to
 * migrate on — so this, the single gate every reader and writer of a template
 * passes through, is where a template saved before whole ratios were the rule
 * gets rewritten in them. Callers must therefore keep `value`, not the object
 * they passed in: dropping a template from the list because its ratios were
 * written the old way would delete work over a number nobody typed.
 */
export function validateLayoutTemplate(input: unknown): SchemaResult<z.infer<typeof layoutTemplateSchema>> {
  const parsed = layoutTemplateSchema.safeParse(quantizeStoredRatios(input))
  if (!parsed.success) return { ok: false, issues: toIssues(parsed.error) }
  const issues = validateTree(parsed.data.root).map((violation) => ({
    path: violation.nodeId,
    message: violation.message,
  }))
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: parsed.data, issues: [] }
}

export function validateClipboardPayload(
  input: unknown,
): SchemaResult<z.infer<typeof clipboardPayloadSchema>> {
  const parsed = clipboardPayloadSchema.safeParse(input)
  if (!parsed.success) return { ok: false, issues: toIssues(parsed.error) }
  return { ok: true, value: parsed.data, issues: [] }
}
