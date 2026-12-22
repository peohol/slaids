/**
 * Core domain model.
 *
 * Invariants enforced everywhere in the codebase:
 *  - a `split` node has children and never content
 *  - a `leaf` node may have content and never children
 *  - `children.length === weights.length`
 *  - a split has 2..10 children and all weights are finite and > 0
 */

import type { BoxShadow } from './boxShadow'
import type { Fill } from './fill'
import type { ThemeFonts } from './fonts'
import type { IdeaRow } from './ideas'
import type { ImageDeposit } from './imageDeposit'
import type { PlannedImage } from './imagePlan'
import type { KeyframePreset, WithKeyframes } from './keyframes/types'
import type { SurfaceEffectOverrides, ThemeSurfaceEffects } from './surfaceEffect'
import type {
  InteractiveStyleContract,
  LogoSectionPlacement,
  LogoSectionVisibility,
  LogoSlidePosition,
  SlideTitleStyle,
  TitledCardStyle,
} from './constants'

export type NodeId = string

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type Axis = 'x' | 'y'

/**
 * A width and a height with no position.
 *
 * Here rather than in `geometry.ts` because it is the answer two modules give:
 * the geometry engine reports how small a subtree can be, and `contentSize.ts`
 * reports how small a kind of content may be drawn. One shape, so the second
 * can be fed straight into the first.
 */
export interface Size {
  width: number
  height: number
}

/* ------------------------------------------------------------------ *
 * Rich text (ProseMirror / Tiptap JSON)
 * ------------------------------------------------------------------ */

export interface RichMark {
  type: string
  attrs?: Record<string, unknown>
}

export interface RichNode {
  type: string
  attrs?: Record<string, unknown>
  content?: RichNode[]
  marks?: RichMark[]
  text?: string
}

export interface RichDoc {
  type: 'doc'
  content?: RichNode[]
}

/**
 * Titles use the same storage format but a restricted schema: one paragraph,
 * plain text and citations only, never manual line breaks or formatting.
 */
export type TitleDoc = RichDoc

/**
 * Where a block sits across the width it was given.
 *
 * A property of the line rather than of the words in it, which is why it is
 * stored as `textAlign` on the block node — a paragraph, a heading, or a
 * picture standing in the flow between them.
 */
export type TextAlign = 'left' | 'center' | 'right'

/* ------------------------------------------------------------------ *
 * Zone content
 * ------------------------------------------------------------------ */

/** Where content sits when it does not fill the height it is given. */
export type VerticalAlign = 'top' | 'middle' | 'bottom'

export interface Subfield {
  id: string
  doc: RichDoc
  /**
   * Absent means `DEFAULT_VERTICAL_ALIGN` — a field nobody has aligned, whether
   * it was made yesterday or before the property existed. Storing the default
   * instead would freeze it into every document and make "no choice" and "chose
   * exactly this" the same field.
   */
  verticalAlign?: VerticalAlign
}

/** Body of a card. Subfields have their own internal layout semantics. */
export interface CardBody {
  axis: Axis
  weights: number[]
  subfields: Subfield[]
}

/**
 * A container divides into subfields exactly like a card body does — same type,
 * same commands, same dividers — because "a transparent card" is what a
 * container is. One subfield is the ordinary case.
 */
export interface ContainerContent {
  id: string
  kind: 'container'
  body: CardBody
}

/* ------------------------------------------------------------------ *
 * Pictures
 * ------------------------------------------------------------------ */

/** Where a caption hangs inside the picture it belongs to. */
export type CaptionPosition = 'top' | 'middle' | 'bottom'

/**
 * A caption over a picture.
 *
 * One line of text that wraps — the same restricted schema a title uses, so it
 * cannot grow lists, headings or line breaks it has no room for — in a tinted,
 * blurred box that hangs from the top edge, floats in the middle, or stands on
 * the floor of the picture.
 *
 * `color` is `null` by default and means "whatever this picture's own title
 * panel is painted with" for a `titled-image-card` — so recolouring that
 * panel's header repaints its caption too, the same inheritance a title
 * panel's header takes from its section — and the governing section's accent
 * colour directly for a plain `image`, which has no header to read. Either
 * way, a caption that was given a colour of its own keeps it regardless of
 * what the header or the section does later.
 */
export interface ImageCaption {
  doc: TitleDoc
  position: CaptionPosition
  color: Fill | null
}

/**
 * A picture that fills the box it is given, edge to edge.
 *
 * It always covers: the box is the frame, and whatever of the picture does not
 * fit the frame's proportions is hidden rather than letterboxed. Nothing is
 * thrown away — `focus` says which part of the picture the frame is over, from
 * `0` (top/left edge) through `0.5` (centred) to `1` (bottom/right edge), so
 * the crop is a view onto the file and can be moved at any time.
 *
 * `assetId` is `null` for a picture panel that has been created but not filled
 * yet, exactly as an empty text field is a field with nothing in it.
 */
export interface ImagePanel {
  assetId: string | null
  focus: { x: number; y: number }
  caption: ImageCaption | null
  /**
   * Which number in the deck's image deposit this panel is waiting for.
   *
   * Internal metadata, never drawn and never published: it is how a file named
   * `3.png` finds the one zone that was ordered as picture 3, without that
   * mapping depending on where the zone sits today. The panel is the element,
   * so the number lives on the element rather than in a list beside it — a
   * zone that is deleted, emptied or turned into text takes its number with
   * it, which is exactly what makes a broken deposit detectable.
   *
   * Absent on every panel that is not part of an open deposit, and stripped
   * from all of them the moment the deposit is completed or abandoned. See
   * `domain/imageDeposit.ts`.
   */
  depositIndex?: number
}

/**
 * Deliberate air: a zone that is part of the composition and draws nothing.
 *
 * It carries no fields, no title, no file and no payload of any kind, and it
 * has no minimum size — there is nothing in it that a small rectangle could
 * hide, so it may be as small as the geometry allows.
 *
 * Not the same thing as a leaf with no content, and the difference is
 * intentional. `content: null` is a hole the author has not filled: the editor
 * offers the content picker in it, and an agent reads it as `empty: true`. This
 * is a decision the author made, and the only thing either of them can do with
 * it is change their mind. The two are told apart everywhere by exactly that —
 * whether there is a content object — and never by one layer guessing from
 * what a zone happens to draw.
 */
export interface NegativeSpaceContent {
  id: string
  kind: 'negative-space'
}

export interface UntitledCardContent {
  id: string
  kind: 'untitled-card'
  backgroundColor: Fill
  body: CardBody
  /**
   * Kortets egen gjennomsiktighet og uskarphet (§ 14.3), per egenskap.
   * Fraværende betyr temaets – se `domain/surfaceEffect.ts`.
   */
  surfaceEffects?: SurfaceEffectOverrides
}

export interface TitledCardContent {
  id: string
  kind: 'titled-card'
  /**
   * `null` means the panel carries no colour of its own and takes the governing
   * section's accent colour instead, the same way a heading with no stored
   * colour does. A card that *was* given a colour keeps it regardless of what
   * the section does later.
   */
  headerColor: Fill | null
  title: TitleDoc
  body: CardBody
  /** Innholdsflatens og tittelplatens egne effekter (§ 14.3). Fraværende arver temaet. */
  surfaceEffects?: SurfaceEffectOverrides
}

/** A picture filling a whole zone: a card whose entire face is the picture. */
export interface ImageContent {
  id: string
  kind: 'image'
  image: ImagePanel
}

/**
 * A titled card whose body is a picture instead of text.
 *
 * The header is a titled card's header, down to the colour inheritance; what
 * changes is what sits under it. The picture fills the body completely — no
 * padding, no letterboxing — so the card reads as a title panel over a
 * photograph. Its caption cannot hang from the top, because the header is
 * already there.
 */
export interface TitledImageCardContent {
  id: string
  kind: 'titled-image-card'
  headerColor: Fill | null
  title: TitleDoc
  image: ImagePanel
  /** Tittelplatens egne effekter (§ 14.3); bildet er alltid heldekkende. Fraværende arver temaet. */
  surfaceEffects?: SurfaceEffectOverrides
}

/* ------------------------------------------------------------------ *
 * Video (IMPLEMENTATION_PLAN.md § 26.1, etappe 1A)
 * ------------------------------------------------------------------ */

/**
 * Hvilken video det gjelder, slik Slaids lagrer den: leverandøren og dens egen,
 * validerte id – aldri en lenke, en innebyggingsadresse eller HTML. Adresser
 * bygges fra dette på stedet (`domain/video.ts`), så det som lagres ikke kan
 * peke noe annet sted enn den ene videoen hos den ene leverandøren.
 *
 * En diskriminert union med ett medlem per leverandør, så en ny leverandør er et
 * nytt medlem og ikke et generelt URL-felt.
 */
export interface YouTubeVideoReference {
  provider: 'youtube'
  videoId: string
}

/**
 * En video hos Vimeo: den numeriske id-en, og for en unotert video også
 * delingsnøkkelen (Vimeos «h») som må følge med for at den skal kunne spilles
 * utenfor Vimeo. Nøkkelen er en del av den delbare lenken, ikke en hemmelighet
 * for innlogging; den gir ingen tilgang utover det lenken selv gir.
 */
export interface VimeoVideoReference {
  provider: 'vimeo'
  videoId: string
  /** Delingsnøkkelen til en unotert video. Fraværende for en offentlig video. */
  hash?: string
}

/**
 * En videofil i Google Drive (§ 26.1, etappe 3): filens id, og for en eldre
 * fil med Googles sikkerhetsoppdatering også delingsnøkkelen (`resourcekey`)
 * fra lenken. Som Vimeos nøkkel er den en del av den delbare lenken, ikke en
 * innloggingshemmelighet.
 */
export interface GoogleDriveVideoReference {
  provider: 'google-drive'
  fileId: string
  /** Drives `resourcekey`. Fraværende for filer som ikke trenger den. */
  resourceKey?: string
}

export type VideoReference = YouTubeVideoReference | VimeoVideoReference | GoogleDriveVideoReference

export type VideoProvider = VideoReference['provider']

/**
 * Leverandørene som spilles av i Slaids' isolerte avspillingsvert, der Slaids
 * styrer spilleren gjennom leverandørens API. Google Drive har ikke noe
 * spiller-API og vises i stedet som Drives egen spiller i en ramme
 * (`ui/video/DriveVideoFrame.tsx`).
 */
export type HostVideoProvider = Exclude<VideoProvider, 'google-drive'>
export type HostVideoReference = Extract<VideoReference, { provider: HostVideoProvider }>

/**
 * Hvordan videoen spilles av – forfatterens valg, aldri seerens tilstand.
 *
 * Tidene er hele sekunder. `endSeconds: null` betyr «til videoen er ferdig».
 * `autoplay` er et ønske om automatisk start når sliden vises; det er ikke
 * samtykke på publikums vegne, og spilleren starter uansett aldri før seeren
 * selv har valgt å laste den eksterne spilleren.
 */
export interface VideoPlayback {
  startSeconds: number
  endSeconds: number | null
  autoplay: boolean
  muted: boolean
}

/**
 * Én video slik en sone eller en videoslide bærer den. Ren JSON: ingen
 * varighet, spillerstatus, samtykke, filbytes eller asset-id.
 */
export interface VideoMedia {
  source: VideoReference
  playback: VideoPlayback
  /** Valgfri kort etikett i ren tekst. Fraværende betyr standardteksten. */
  label?: string
}

/**
 * En video i en vanlig sone.
 *
 * `video: null` er en ufylt videosone, som en bildesone uten fil: plassen er
 * reservert, men det er ingenting å spille av ennå.
 */
export interface VideoContent {
  id: string
  kind: 'video'
  video: VideoMedia | null
}

export type ZoneContent =
  | NegativeSpaceContent
  | ContainerContent
  | UntitledCardContent
  | TitledCardContent
  | ImageContent
  | TitledImageCardContent
  | VideoContent

export type ZoneContentKind = ZoneContent['kind']

/** The content kinds whose face is a picture rather than text. */
export type ImageZoneContent = ImageContent | TitledImageCardContent

/* ------------------------------------------------------------------ *
 * Layout tree
 * ------------------------------------------------------------------ */

export interface SplitNode {
  id: NodeId
  kind: 'split'
  axis: Axis
  weights: number[]
  children: LayoutNode[]
}

export interface LeafNode {
  id: NodeId
  kind: 'leaf'
  content: ZoneContent | null
}

export type LayoutNode = SplitNode | LeafNode

/* ------------------------------------------------------------------ *
 * Slides and presentations
 * ------------------------------------------------------------------ */

/**
 * Overgangstypene mellom slides (§ 24.1 A): momentant, krysstoning og toning ut
 * og inn via presentasjonsflatens nøytrale bakgrunn.
 */
export type SlideTransitionKind = 'none' | 'crossfade' | 'fade-through'

/**
 * Én lagret overgangsinnstilling. `durationMs` lagres bare når den avviker fra
 * typens standard (`TRANSITION_DEFAULT_MS`), og aldri på `none`. Standarder,
 * grenser og arv står i `domain/transitions.ts`.
 */
export interface SlideTransition {
  kind: SlideTransitionKind
  durationMs?: number
}

/**
 * Overgangen *inn* til en forfattet slide ved fremovernavigasjon, når sliden
 * overstyrer det den ellers arver. Fraværende betyr arv: inndelingens, ellers
 * presentasjonens, ellers ingen overgang.
 */
export interface WithSlideTransition {
  transition?: SlideTransition
}

/**
 * Et mål for et presentasjonstrinn (§ 24.1): id-en til et element – innholdet
 * i en endesone, aldri endesonens node-id – eller id-en til en delingsnode,
 * som da står for elementene under den.
 */
export type StepTargetId = string

export type StepActionKind = 'reveal' | 'hide' | 'highlight' | 'clear-highlight'

/**
 * Én handling i et trinn. `durationMs` og `dimOpacity` lagres bare når de
 * avviker fra standard (`STEP_DEFAULT_MS`, `DEFAULT_DIM_OPACITY` i
 * `domain/presentationSteps.ts`); 0 ms er momentant.
 */
export type StepAction =
  | { kind: 'reveal'; targets: StepTargetId[]; durationMs?: number }
  | { kind: 'hide'; targets: StepTargetId[]; durationMs?: number }
  | { kind: 'highlight'; targets: StepTargetId[]; durationMs?: number; dimOpacity?: number }
  | { kind: 'clear-highlight'; durationMs?: number }

/** Ett trykk på «neste» innenfor sliden: én eller flere samtidige handlinger. */
export interface PresentationStep {
  /** Stabil, `newStepId()`. */
  id: string
  actions: StepAction[]
}

export type StepInitialVisibility = 'hidden' | 'visible'

/**
 * En innholdsslides presentasjonstrinn. Lagres bare med minst ett trinn.
 * Trinnene påvirker aldri geometri, fit eller formatering – bare hva publikum
 * ser under presentasjon. Se `domain/presentationSteps.ts` og
 * `domain/stepIntegrity.ts`.
 */
export interface PresentationSteps {
  steps: PresentationStep[]
  /** Eksplisitt utgangstilstand per mål. Fraværende mål får den avledede. */
  initialVisibility?: Record<StepTargetId, StepInitialVisibility>
}

/**
 * An ordinary slide: a title zone that may be absent, and a tree of zones.
 *
 * `kind` is stored rather than inferred from which fields are present, so the
 * two slide kinds are told apart the same way everywhere — the schema, the
 * renderer, the commands — instead of each one guessing from a field.
 */
export interface ContentSlide extends WithSlideTransition, WithKeyframes {
  id: string
  kind: 'content'
  /** `null` means the slide has no title zone. */
  title: TitleDoc | null
  root: LayoutNode
  /**
   * Presentasjonstrinnene (§ 24.1). Fraværende betyr ingen trinn. Aldri sammen
   * med `keyframes`: en slide har enten trinn eller nøkkelbilder (§ 24.2 A).
   */
  presentationSteps?: PresentationSteps
}

/**
 * A section: the page that opens a part of the deck, and the page every deck
 * opens with.
 *
 * It is a slide, but not one with zones. Two lines of heading type in pills,
 * centred as one block — the heading is what a section is *for*, and the
 * subheading is optional, so a section with only a heading centres that one
 * line and a section with both centres the pair. Both lines are centred by
 * construction, which is why neither carries an alignment, and neither may
 * cite: a citation gets its number from first occurrence among the slides, and
 * a section is where the reader has not met the content yet.
 *
 * The two colours are the reason a section is more than a divider. They are
 * the deck's defaults *from here on*: every page from this section up to the
 * next one is drawn on `backgroundColor`, and every heading pill, card header
 * and caption that never had a colour picked for it is painted
 * `accentColor`. So an author restyles a whole part of a deck by recolouring
 * its section, without a single stored document changing.
 */
export interface SectionSlide extends WithSlideTransition, WithKeyframes {
  id: string
  kind: 'section'
  title: TitleDoc
  subtitle: TitleDoc
  /** Pills, card headers and headings that carry no colour of their own. */
  accentColor: Fill
  /** The page colour for this section and every slide that follows it. */
  backgroundColor: Fill
  /**
   * Overgangen for inndelingen og alle slides fram til neste inndeling, der de
   * ikke har sin egen (§ 24.1). Fraværende betyr presentasjonens. `transition`
   * er inndelingssidens egen overstyring, som for alle andre slides.
   */
  sectionTransition?: SlideTransition
}

/**
 * An interactive slide: one self-contained miniapp, delivered as a single
 * `.html` file with everything it needs — markup, styles and scripts —
 * embedded in it.
 *
 * It is a slide of its own kind rather than a content slide with a special
 * zone, because nothing about it is a zone: there is no layout tree to split,
 * no text to fit and no title zone. What the deck stores is the file's source
 * as ordinary data, and *only* as data. Slaids never parses `html` into its own
 * document, never evaluates it, and never serves it from its own origin — a
 * miniapp runs only inside a sandboxed frame that the audience has expressly
 * activated, and only on a surface built for that (see
 * `src/ui/interactive/`). Everywhere else — thumbnails, the editor's stage
 * before activation, the rendered preview, an export — the slide is a static
 * cover: its name, a badge saying what it is, and the button that would start
 * it.
 *
 * `html` is a bounded field: `MAX_INTERACTIVE_HTML_BYTES` of UTF-8 per slide,
 * and `MAX_INTERACTIVE_HTML_TOTAL_BYTES` across the deck, measured as bytes and
 * never as string length. `name` is what the cover shows and `fileName` is
 * what was uploaded; both are plain text and are drawn as text.
 */
export interface InteractiveSlide extends WithSlideTransition {
  id: string
  kind: 'interactive'
  name: string
  fileName: string
  /** The complete file, decoded as UTF-8. Data, never markup Slaids renders. */
  html: string
  /**
   * The design contract the file was written against.
   *
   * Stored rather than assumed, so Slaids can change what an unstyled miniapp
   * looks like without changing how one that already exists looks. See
   * `INTERACTIVE_STYLE_CONTRACTS`.
   */
  styleContract: InteractiveStyleContract
}

/**
 * En videoslide: én video over hele presentasjonsflaten.
 *
 * Som en miniapp er den en egen slidetype og ikke en innholdsslide med en
 * spesiell sone – den har verken sonetre, tittel, marger eller logo. Den
 * opprettes først når det finnes en gyldig videoreferanse, så `video` er
 * aldri `null` her.
 */
export interface VideoSlide extends WithSlideTransition {
  id: string
  kind: 'video'
  video: VideoMedia
}

export type Slide = ContentSlide | SectionSlide | InteractiveSlide | VideoSlide

export type SlideKind = Slide['kind']

/**
 * The slides of a deck: at least one, and the first is always a section.
 *
 * "Every presentation opens with a front page" is a property of this type
 * rather than a rule each command has to remember, exactly as it was when the
 * cover was a field of its own: nothing can construct a deck whose first page
 * is not a section, because there is no value of this type that is not one.
 * What changed is that the front page is now an ordinary section slide — the
 * first of however many the deck has — so it is addressed, coloured and
 * measured by the same code as the rest.
 */
export type DeckSlides = readonly [SectionSlide, ...Slide[]]

/**
 * What is set once for the whole deck.
 *
 * The page colour is deliberately not here: it is a section's, so a deck can
 * change ground colour partway through. What is left is genuinely global —
 * the typefaces, the two scales that move every distance and every type size
 * together, and how surfaces, titles, shadows and the progress bar look.
 */
export interface PresentationTheme {
  /**
   * Skriftene: én felles familie og eventuelt en egen for titler, korttitler
   * og brødtekst (§ 15.6 B). Les dem alltid med `themeFont` i
   * `domain/fonts.ts`, aldri feltene direkte.
   */
  fonts: ThemeFonts
  /** Luft: one multiplier on every distance. See `domain/metrics.ts`. */
  spacing: number
  /** Skriftstørrelse: one multiplier on every type size. */
  fontScale: number
  /**
   * Om kort, bilder, inndelingspiller og miniapp-rammer kaster skygge. Av
   * beholder `boxShadow`, så skyggen kommer tilbake som den var. Bare maling:
   * flytter ingenting og skjuler ingenting.
   */
  boxShadows: boolean
  /**
   * Skyggen som kastes når `boxShadows` er på (§ 15.6 C), i logiske slide-px.
   * Tegnes bare via `cardShadow` i `domain/metrics.ts`. Se `domain/boxShadow.ts`.
   */
  boxShadow: BoxShadow
  /** Hvordan et kort med tittel tegner tittelen. Se `TITLED_CARD_STYLES`. */
  titledCardStyle: TitledCardStyle
  /**
   * Hvordan slidetittelen på vanlige slides tegnes: som ren tekst eller i en
   * tittelpille i inndelingens aksentfarge. Se `SLIDE_TITLE_STYLES`.
   */
  slideTitleStyle: SlideTitleStyle
  /**
   * Bakgrunnseffektene – dekkevne, uskarphet og lysstyrke – på kortene,
   * korttitlene, tittelpillene og aksentformateringen (§ 14.3, § 14.4,
   * § 15.6 D): én fellesverdi per egenskap, og per gruppe det som er
   * frikoblet fra den. Kort og korttitler som ikke har valgt noe selv, følger
   * temaet. Heldekkende, skarpt og uendret lysstyrke er standard.
   */
  cardEffects: ThemeSurfaceEffects
  /**
   * Om vanlige slides viser fremdriftsindikatoren (§ 15.6 F). På som standard,
   * også for dekk fra før valget fantes. Avledede slides viser den aldri.
   */
  progressIndicator: boolean
  /**
   * Presentasjonens logo, eller fraværende når den ikke har noen (§ 15.2).
   *
   * Valgfri, så et dekk uten logo er det samme dokumentet som et dekk fra før
   * feltet fantes.
   */
  logo?: ThemeLogo
}

/**
 * Presentasjonens ene logo og hvor den står.
 *
 * Filen er en vanlig fil i `Presentation.assets`. `aspect` er filens egen
 * bredde delt på høyden, avledet av den lagrede filen når logoen settes – som
 * `aspect` på et bilde i teksten – så geometrien kan regnes ut av temaet alene,
 * også i et delt snapshot og i en temamal. Bare høyden lagres; bredden følger.
 *
 * `height` er ønsket høyde i logiske enheter. Det som tegnes er aldri mer enn
 * plassen tillater på hver slide i gruppen (`domain/logo.ts`), så en senere
 * endring i innholdet gjør logoen mindre i stedet for å legge den over noe.
 */
export interface ThemeLogo {
  assetId: string
  aspect: number
  sections: {
    visibility: LogoSectionVisibility
    placement: LogoSectionPlacement
    height: number
  }
  slides: {
    visible: boolean
    position: LogoSlidePosition
    height: number
    /**
     * Logoen i et øvre hjørne står på samme rad som slidetittelen i stedet
     * for i en egen stripe over den (§ 15.6 E). Et ønske for hele dekket:
     * slides uten tittel, og slides der en kantforankret tittelpille står på
     * logoens side, får den egne stripen likevel (`logo.ts`). Betyr ingenting
     * for de andre plassene.
     */
    titleRow: boolean
  }
}

export interface Reference {
  id: string
  title: string
  authors: string
  url: string
  year: string
}

export interface SandboxItem {
  id: string
  content: ZoneContent
  createdAt: string
  note: string
}

/**
 * The ideas list is one ordered tree, one level deep: see `src/domain/ideas.ts`.
 * A category is a row in the same list as the loose ideas, so an idea that
 * belongs to nothing can sit between two categories.
 */
export type { Idea, IdeaCategory, IdeaRow } from './ideas'

/**
 * One planned picture: see `domain/imagePlan.ts`, which owns the rules about
 * what the entries mean and how they become a brief.
 */
export type { PlannedImage } from './imagePlan'

/**
 * The state of the deck's image deposit: see `domain/imageDeposit.ts`, which
 * owns the rules about when it may be opened, broken and closed.
 */
export type { ImageDeposit } from './imageDeposit'

/** Nøkkelbildene på en slide: se `domain/keyframes/types.ts`. */
export type { Keyframe, KeyframePreset } from './keyframes/types'

/** Asset metadata. Binary data lives in the asset store, never in the JSON. */
export interface AssetRef {
  id: string
  name: string
  mimeType: string
  byteSize: number
  width: number
  height: number
  isVector: boolean
  /**
   * SHA-256 of the stored bytes, as hex, once somebody has computed it — see
   * `domain/assetHash.ts`. Absent on a file nobody has hashed yet, and never
   * proof of anything on its own: a reader that has to know whether two files
   * are the same reads the stored bytes, and uses this only to skip a candidate
   * it rules out. So a document from before the field existed is exactly as
   * good as one written today, and a stale value is harmless.
   */
  contentHash?: string
}

/**
 * Everything it takes to draw a deck: the authored slides — sections and
 * content alike, the first of them always a section — the theme they are drawn
 * in, and the references their citations point at.
 *
 * Reference numbering and the derived reference slides are computed from
 * exactly these, and nothing else — which is what lets the private
 * `Presentation` and the sanitised `SharedPresentationSnapshot` go through the
 * same renderer without a branch anywhere in it.
 */
export interface DeckSource {
  theme: PresentationTheme
  slides: DeckSlides
  references: Reference[]
  includeReferencesInProgress?: boolean
  /**
   * Om en delt presentasjon slutter med QR-kodesiden.
   *
   * Bare `false` lagres: fraværende betyr «vis den», slik det alltid har vært,
   * så feltet skrev ingenting inn i et eneste eksisterende dokument. Valget
   * hører til presentasjonen og ikke til delingsraden, fordi det er et valg om
   * hva publikum ser – det publiseres med øyeblikksbildet og kan angres som
   * enhver annen endring. Se `setShareQrPage`.
   */
  shareQrPage?: boolean
  /**
   * Hvordan henvisningene i teksten vises: nummerert eller med forfatter og år.
   *
   * Valget hører til presentasjonen, slik at den ser lik ut for alle som åpner
   * den. Brukerinnstillingen «Referanser» bestemmer bare hva en ny presentasjon
   * starter med. En lagret presentasjon har alltid feltet (fra schemaVersion
   * 30): dokumenter fra før fikk det skrevet inn ved overgangen, med stilen de
   * viste da, så et senere skifte av standardvalget endrer ingen av dem (se
   * `src/domain/citationStyle.ts`). Her er det valgfritt bare fordi tegningen
   * også tar imot deler av et dekk; fraværende leses som nummerert. Les det med
   * `deckCitationStyle`, endre det med `setCitationStyle`.
   */
  citationStyle?: CitationStyle
  /**
   * Presentasjonens standardovergang mellom slides (§ 24.1). Fraværende betyr
   * ingen overgang, slik alle presentasjoner skiftet side før valget fantes.
   * Publiseres med øyeblikksbildet, som resten av det publikum ser.
   */
  transition?: SlideTransition
}

/** Hvordan henvisninger vises. Se `DeckSource.citationStyle`. */
export type CitationStyle = 'numbered' | 'author-year'

export interface Presentation extends DeckSource {
  schemaVersion: number
  /** Alltid lagret. Se `DeckSource.citationStyle`. */
  citationStyle: CitationStyle
  id: string
  title: string
  folderId: string | null
  /**
   * The visual premise every picture in this deck shares.
   *
   * One piece of editorial text for the whole presentation — how the pictures
   * should look, not what they should show — which becomes the «FELLES
   * BILDEKONTEKST» section of the deck's one generated image brief. It is
   * never drawn on a slide and never published: like the sandbox and the ideas
   * list, it is the working copy's, not the audience's.
   *
   * Absent means the deck has none. Stored as "missing" rather than as an empty
   * string so that adding the field wrote nothing into a single existing
   * document — the same reason `AssetRef.contentHash` is optional.
   */
  imageContext?: string
  /**
   * What each planned picture in this deck is supposed to show.
   *
   * The structured half of the image workflow: `imageContext` is the one shared
   * context, this is one entry per reserved picture zone, and the copy-paste
   * brief the author hands an image generator is composed from the two plus
   * the zones' own geometry — see `domain/imagePlan.ts`. Nothing here is drawn
   * and nothing here is published.
   *
   * Absent means nothing has been planned, for the same reason `imageContext` is
   * optional: adding the field wrote nothing into a document that exists.
   */
  imagePlan?: PlannedImage[]
  /**
   * Where the deck is in handing its planned pictures over to a person.
   *
   * The plan says what the pictures are; this says whether Slaids is still
   * expecting the files. `pending` is a deck whose picture zones carry deposit
   * numbers and can be filled in one go from a folder of `1.png`, `2.jpg`, …;
   * `completed` and `abandoned` are both final, and neither can become
   * `pending` again — see `domain/imageDeposit.ts`.
   *
   * Absent means the deck never had one, which is not the same as `abandoned`:
   * a deck that never planned pictures has nothing to abandon.
   */
  imageDeposit?: ImageDeposit
  /**
   * Presentasjonens egne hurtiginnstillinger for nøkkelbilder (§ 24.2 K).
   * Redigeringshjelp for forfatteren, så de publiseres aldri. De innebygde
   * står i koden. Fraværende: ingen egne.
   */
  keyframePresets?: KeyframePreset[]
  sandbox: SandboxItem[]
  /** Innholdsslider parkert utenfor den aktive presentasjonen. */
  sandboxSlides?: ContentSlide[]
  ideas: IdeaRow[]
  assets: AssetRef[]
  createdAt: string
  updatedAt: string
}

export interface PresentationSummary {
  id: string
  title: string
  folderId: string | null
  slideCount: number
  /**
   * How much room the presentation takes in the store: the document itself and
   * every file it lists. See `presentationByteSize`.
   */
  byteSize: number
  createdAt: string
  updatedAt: string
  /**
   * When it was moved to the trash, or `null` while it is in the library.
   *
   * Storage metadata rather than a field of the document, deliberately: the
   * editor saves the document it holds, and a trashed deck that is still open
   * in another tab must not come back out of the trash because that tab
   * autosaved. So the stores keep it beside the document, and a save never
   * writes it.
   */
  deletedAt: string | null
}

export interface Folder {
  id: string
  name: string
  createdAt: string
}

/** Layout-only template. Templates never contain slide content. */
export interface LayoutTemplate {
  id: string
  name: string
  hasTitle: boolean
  root: LayoutNode
  createdAt: string
}
