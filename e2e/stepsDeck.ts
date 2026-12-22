/**
 * Testpresentasjonen for overganger og presentasjonstrinn
 * (`docs/PRESENTATION_STEPS_QA.md`).
 *
 * Bygget med appens egne domenefunksjoner, slik at dekket alltid følger
 * gjeldende skjema. Sidene har faste navn (`STEPS_DECK_PAGES`), og hvert
 * element et trinn kan peke på, har et fast navn i `StepsDeck.elements`, så
 * testene slipper å lete etter id-er.
 *
 * Overgangene og trinnene følger `IMPLEMENTATION_PLAN.md` § 24.1: et mål er
 * innholds-id-en til et element eller id-en til en delingsnode (gruppe).
 *
 * Overgangene i dekket:
 *
 *   presentasjonen      crossfade (standard 250 ms)
 *   «Overganger»        fade ut – fade inn for inndelingen (standard 400 ms)
 *     side 3            arver fade ut – fade inn fra inndelingen
 *     side 4            egen: crossfade 800 ms
 *     side 5            egen: ingen
 *   «Presentasjonstrinn» ingen egen → presentasjonens crossfade
 *     side 10 (video)   arver crossfade, men spilles momentant (video)
 */

import { readFileSync } from 'node:fs'
import { setSectionBackgroundColor } from '../src/domain/commands'
import { createTitledCard, createUntitledCard, createImage } from '../src/domain/content'
import { createLeaf, createSplit } from '../src/domain/layout'
import { animateMesh, startingMesh } from '../src/domain/meshEdit'
import {
  createInteractiveSlide,
  createPresentation,
  createSection,
  createSlide,
  createVideoSlide,
} from '../src/domain/presentation'
import { withSurfaceOverrides } from '../src/domain/surfaceEffect'
import type {
  AssetRef,
  ContentSlide,
  LeafNode,
  Presentation,
  PresentationSteps,
  RichDoc,
  Slide,
  SlideTransition,
  StepAction,
  TitledCardContent,
  UntitledCardContent,
} from '../src/domain/types'
import { videoMedia } from '../src/domain/video'
import { VIDEO_IDS } from './videoHost'

/** Sidene i rekkefølge, 1-basert som `data-page`. */
export const STEPS_DECK_PAGES = {
  cover: 1,
  transitionsSection: 2,
  inherits: 3,
  ownCrossfade: 4,
  instant: 5,
  stepsSection: 6,
  nested: 7,
  backdrop: 8,
  overrides: 9,
  video: 10,
  miniapp: 11,
  cited: 12,
  references: 13,
} as const

const REFERENCE_ID = 'ref-trinn'

const paragraphs = (...lines: string[]): RichDoc => ({
  type: 'doc',
  content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
})

const citing = (text: string): RichDoc => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [{ type: 'text', text }, { type: 'citation', attrs: { referenceIds: [REFERENCE_ID] } }],
    },
  ],
})

function withDoc<T extends UntitledCardContent | TitledCardContent>(card: T, doc: RichDoc): T {
  return { ...card, body: { ...card.body, subfields: [{ ...card.body.subfields[0], doc }] } }
}

function card(text: string, title?: string): LeafNode {
  const body = paragraphs(text)
  return createLeaf(title === undefined ? withDoc(createUntitledCard(), body) : withDoc(createTitledCard(title), body))
}

/** Innholds-id-en i en endesone: det et trinn peker på når målet er et element. */
function contentOf(leaf: LeafNode): string {
  if (!leaf.content) throw new Error('Forventet innhold i sonen')
  return leaf.content.id
}

/** En liten SVG som bildeelement: går gjennom importens vanlige dør. */
export const STEPS_IMAGE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">' +
  '<rect width="320" height="200" fill="#2f6fb0"/><circle cx="160" cy="100" r="60" fill="#f2c14e"/></svg>'

export const STEPS_IMAGE_ASSET: AssetRef = {
  id: 'asset-trinn-bilde',
  name: 'sirkel.svg',
  mimeType: 'image/svg+xml',
  byteSize: new TextEncoder().encode(STEPS_IMAGE_SVG).byteLength,
  width: 320,
  height: 200,
  isVector: true,
}

/** Elementene og gruppene trinnene peker på, med faste navn (innholds-id eller delingsnodens id). */
export interface StepsDeckTargets {
  /** Side 7: venstre gruppe (delingsnode) med to kort. */
  leftGroup: string
  leftTop: string
  leftBottom: string
  /** Side 7: høyre gruppe (delingsnode) med bilde og kort. */
  rightGroup: string
  image: string
  rightCard: string
  /** Side 7: hele treet. */
  rootGroup: string
  /** Side 8: tre gjennomsiktige kort med uskarphet. */
  glassA: string
  glassB: string
  glassC: string
  /** Side 9: kort med eksplisitt utgangstilstand og et som avdekkes momentant. */
  forcedVisible: string
  instantCard: string
}

export interface StepsDeck {
  deck: Presentation
  /** Slide-id per side som har en skrevet slide. */
  slideIds: Record<Exclude<keyof typeof STEPS_DECK_PAGES, 'references'>, string>
  /** Node-id-en til endesonen per element, for å finne `.slide-zone[data-node-id]`. */
  zoneOf: Record<string, string>
  targets: StepsDeckTargets
}

/** Testpresentasjonen med overganger og trinn. */
export function buildStepsDeck(): StepsDeck {
  const base = createPresentation({ title: 'Overganger og trinn' })
  const cover = base.slides[0]
  const zoneOf: Record<string, string> = {}
  const element = (leaf: LeafNode) => {
    const id = contentOf(leaf)
    zoneOf[id] = leaf.id
    return id
  }

  // Side 7: et nøstet tre, 2 × (1 + 2): grupper, kort og et bilde.
  const leftTop = card('Første poeng: problemet.', 'Problem')
  const leftBottom = card('Andre poeng: hvorfor det betyr noe.', 'Betydning')
  const leftGroup = createSplit('y', [1, 1], [leftTop, leftBottom])
  const image = createLeaf(createImage(STEPS_IMAGE_ASSET.id))
  const rightCard = card('Løsningen, vist først når vi kommer dit.', 'Løsning')
  const rightGroup = createSplit('y', [3, 2], [image, rightCard])
  const rootGroup = createSplit('x', [1, 1], [leftGroup, rightGroup])

  // Side 8: gjennomsiktige kort med bakgrunnsuskarphet over animert mesh.
  const glass = (text: string) =>
    createLeaf(withSurfaceOverrides(withDoc(createUntitledCard(), paragraphs(text)), { card: { opacity: 0.35, blur: 16, brightness: 1.1 } }))
  const glassA = glass('Kort A med uskarphet')
  const glassB = glass('Kort B med uskarphet')
  const glassC = glass('Kort C med uskarphet')

  // Side 9: overstyrt utgangstilstand og momentan varighet.
  const forcedVisible = card('Synlig fra start (overstyrt), skjules og avdekkes igjen.', 'Overstyrt')
  const instantCard = card('Avdekkes momentant.', 'Momentant')

  const targets: StepsDeckTargets = {
    leftGroup: leftGroup.id,
    leftTop: element(leftTop),
    leftBottom: element(leftBottom),
    rightGroup: rightGroup.id,
    image: element(image),
    rightCard: element(rightCard),
    rootGroup: rootGroup.id,
    glassA: element(glassA),
    glassB: element(glassB),
    glassC: element(glassC),
    forcedVisible: element(forcedVisible),
    instantCard: element(instantCard),
  }
  const t = targets
  let stepNumber = 0
  const step = (...actions: StepAction[]) => ({ id: `st-test-${++stepNumber}`, actions })

  const withSteps = (slide: ContentSlide, presentationSteps: PresentationSteps): ContentSlide => ({ ...slide, presentationSteps })
  const withTransition = <S extends Slide>(slide: S, transition: SlideTransition): S => ({ ...slide, transition })

  const nested = withSteps(createSlide({ title: 'Nøstet sonetre', root: rootGroup }), {
    steps: [
      step({ kind: 'reveal', targets: [t.leftGroup] }),
      step({ kind: 'reveal', targets: [t.image, t.rightCard] }),
      step({ kind: 'highlight', targets: [t.leftTop] }),
      step({ kind: 'highlight', targets: [t.rightCard] }, { kind: 'hide', targets: [t.leftBottom] }),
      step({ kind: 'clear-highlight' }),
    ],
  })
  const backdrop = withSteps(createSlide({ title: 'Fremheving over mesh', root: createSplit('x', [1, 1, 1], [glassA, glassB, glassC]) }), {
    steps: [
      step({ kind: 'highlight', targets: [t.glassB] }),
      // Slutter med fremhevingen aktiv, så den nedtonede tilstanden står på
      // kopien av siden under overgangen videre.
      step({ kind: 'highlight', targets: [t.glassA, t.glassC], dimOpacity: 0.5 }),
    ],
  })
  const overrides = withSteps(createSlide({ title: 'Utgangstilstand og varighet', root: createSplit('x', [1, 1], [forcedVisible, instantCard]) }), {
    initialVisibility: { [t.forcedVisible]: 'visible' },
    steps: [
      // Første synlighetshandling for «Overstyrt» er en avdekking, så uten
      // overstyringen var den skjult fra start; med den er den synlig.
      step({ kind: 'reveal', targets: [t.instantCard, t.forcedVisible], durationMs: 0 }),
      step({ kind: 'hide', targets: [t.forcedVisible] }),
      step({ kind: 'reveal', targets: [t.forcedVisible], durationMs: 600 }),
    ],
  })

  const transitionsSection = {
    ...createSection({ title: 'Overganger', subtitle: 'Arv fra presentasjon, inndeling og slide' }),
    sectionTransition: { kind: 'fade-through' } satisfies SlideTransition,
  }
  const inherits = createSlide({ title: 'Arver fra inndelingen', root: card('Ingen egen overgang: fade ut – fade inn fra inndelingen.') })
  const ownCrossfade = withTransition(
    createSlide({ title: 'Egen overgang', root: card('Overstyrt på slidenivå: crossfade 800 ms.') }),
    { kind: 'crossfade', durationMs: 800 },
  )
  const instant = withTransition(
    createSlide({ title: 'Ingen overgang', root: card('Momentant skifte midt i en arvet inndeling.') }),
    { kind: 'none' },
  )
  const stepsSection = createSection({ title: 'Presentasjonstrinn', subtitle: 'Avdekk, skjul, fremhev' })

  const video = videoMedia({ provider: 'youtube', videoId: VIDEO_IDS.playable }, { muted: true, autoplay: true }, 'Testvideo')
  if (!video.ok) throw new Error('ugyldig video')
  const videoSlide = createVideoSlide(video.value)
  const miniapp = createInteractiveSlide({
    name: 'Testapp',
    fileName: 'starter.html',
    html: readFileSync(new URL('../examples/interactive-miniapps/starter.html', import.meta.url), 'utf8'),
  })
  const cited = createSlide({ title: 'Med referanse', root: createLeaf(withDoc(createUntitledCard(), citing('En påstand med kilde'))) })

  let deck: Presentation = {
    ...base,
    transition: { kind: 'crossfade' } satisfies SlideTransition,
    slides: [
      cover,
      transitionsSection,
      inherits,
      ownCrossfade,
      instant,
      stepsSection,
      nested,
      backdrop,
      overrides,
      videoSlide,
      miniapp,
      cited,
    ],
    assets: [STEPS_IMAGE_ASSET],
    references: [{ id: REFERENCE_ID, title: 'Om gradvis avdekking', authors: 'Nordmann, K.', url: 'https://example.org/trinn', year: '2024' }],
  }
  // Animert mesh på forsiden og bak trinnene.
  for (const [sectionId, color, seed] of [
    [cover.id, '#3355aa', 1],
    [stepsSection.id, '#aa5533', 2],
  ] as const) {
    const colored = setSectionBackgroundColor(deck, sectionId, animateMesh(startingMesh(color), seed).fill)
    if (!colored.ok) throw new Error(colored.error.message)
    deck = colored.value
  }

  return {
    deck,
    slideIds: {
      cover: cover.id,
      transitionsSection: transitionsSection.id,
      inherits: inherits.id,
      ownCrossfade: ownCrossfade.id,
      instant: instant.id,
      stepsSection: stepsSection.id,
      nested: nested.id,
      backdrop: backdrop.id,
      overrides: overrides.id,
      video: videoSlide.id,
      miniapp: miniapp.id,
      cited: cited.id,
    },
    zoneOf,
    targets,
  }
}

/** Filene dekket viser, til `openImportedDeck`. */
export const STEPS_DECK_FILES = { [STEPS_IMAGE_ASSET.id]: STEPS_IMAGE_SVG }

/** Det et element viser i et trinn (§ 24.1 C). */
export type ElementShown = 'visible' | 'hidden' | 'dimmed' | 'focused'

/** Trinnets tilstand slik sliden sier den som nøkkelbilde (`data-element-state`, § 24.2 N). */
export const DRAWN_STATE = { visible: 'visible', focused: 'visible', dimmed: 'partial', hidden: 'hidden' } as const satisfies Record<ElementShown, string>
export type DrawnState = (typeof DRAWN_STATE)[ElementShown]

/** Tilstanden hvert element skal tegnes med. */
export function drawnStates(shown: Readonly<Record<string, ElementShown>>): Record<string, DrawnState> {
  return Object.fromEntries(Object.entries(shown).map(([id, state]) => [id, DRAWN_STATE[state]]))
}

/** Én posisjon i presentasjonen: side (1-basert), trinn og hva hvert element viser. */
export interface StepsPosition {
  page: number
  step: number
  stepCount: number
  /** Innholds-id → tilstand. Tom på sider uten trinn (der finnes ikke attributtet). */
  shown: Record<string, ElementShown>
  /** Innholds-id → forventet effektiv opasitet fra trinnet. */
  opacity: Record<string, number>
}

/**
 * Alle posisjonene i testpresentasjonen, i fremoverrekkefølge, utledet for
 * hånd fra reglene i § 24.1 C (ikke fra domenefunksjonen, så testen prøver
 * den). Bakover er nøyaktig den omvendte rekkefølgen.
 */
export function expectedPositions(built: StepsDeck): StepsPosition[] {
  const t = built.targets
  const V = 'visible', H = 'hidden', D = 'dimmed', F = 'focused'
  const factor = (state: ElementShown, dim: number) => (state === H ? 0 : state === D ? dim : 1)
  const page = (number: number, steps: Record<string, ElementShown>[] = [], dims: number[] = []): StepsPosition[] =>
    steps.length === 0
      ? [{ page: number, step: 0, stepCount: 0, shown: {}, opacity: {} }]
      : steps.map((shown, step) => ({
          page: number,
          step,
          stepCount: steps.length - 1,
          shown,
          opacity: Object.fromEntries(Object.entries(shown).map(([id, state]) => [id, factor(state, dims[step] ?? 0.3)])),
        }))
  const n = (leftTop: ElementShown, leftBottom: ElementShown, image: ElementShown, rightCard: ElementShown) => ({
    [t.leftTop]: leftTop,
    [t.leftBottom]: leftBottom,
    [t.image]: image,
    [t.rightCard]: rightCard,
  })
  const g = (a: ElementShown, b: ElementShown, c: ElementShown) => ({ [t.glassA]: a, [t.glassB]: b, [t.glassC]: c })
  const o = (forced: ElementShown, instant: ElementShown) => ({ [t.forcedVisible]: forced, [t.instantCard]: instant })
  const P = STEPS_DECK_PAGES
  return [
    ...page(P.cover),
    ...page(P.transitionsSection),
    ...page(P.inherits),
    ...page(P.ownCrossfade),
    ...page(P.instant),
    ...page(P.stepsSection),
    ...page(P.nested, [
      n(H, H, H, H),
      n(V, V, H, H), // avdekk venstre gruppe
      n(V, V, V, V), // avdekk bilde og kort samtidig
      n(F, D, D, D), // fremhev «Problem»
      n(D, H, D, F), // fremhev «Løsning» (erstatter) og skjul «Betydning»
      n(V, H, V, V), // opphev fremhevingen
    ]),
    ...page(P.backdrop, [g(V, V, V), g(D, F, D), g(F, D, F)], [0.3, 0.3, 0.5]),
    ...page(P.overrides, [o(V, H), o(V, V), o(H, V), o(V, V)]),
    ...page(P.video),
    ...page(P.miniapp),
    ...page(P.cited),
    ...page(P.references),
  ]
}

/** Overgangen som skal spilles inn til en side forfra (§ 24.1 B), eller `null` for momentant. */
export const EXPECTED_TRANSITION_INTO: Record<number, 'crossfade' | 'fade-through' | null> = {
  2: 'fade-through', // inndelingen styrer seg selv
  3: 'fade-through', // arvet fra inndelingen
  4: 'crossfade', // egen, 800 ms
  5: null, // egen: ingen
  6: 'crossfade', // presentasjonen
  7: 'crossfade',
  8: 'crossfade',
  9: 'crossfade',
  10: null, // video: alltid momentant
  11: null, // fra en videoside: momentant
  12: 'crossfade',
  13: 'crossfade', // avledet referanseside arver
}
