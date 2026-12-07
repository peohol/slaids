/**
 * Testpresentasjonen for overganger og presentasjonstrinn
 * (`docs/PRESENTATION_STEPS_QA.md`).
 *
 * Bygget med appens egne domenefunksjoner, slik at dekket alltid følger
 * gjeldende skjema. Sidene har faste navn (`STEPS_DECK_PAGES`), og hvert
 * element et trinn kan peke på, har et fast navn i `StepsDeck.elements`, så
 * testene slipper å lete etter id-er.
 *
 * Denne filen bygger bare innholdet. Overganger og trinn legges på i
 * `withTransitionsAndSteps` når datamodellen fra arbeidstråd A er flettet.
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
import { titleDoc } from '../src/domain/richdoc'
import { NEUTRAL_THEME_SURFACE_EFFECTS, withSurfaceOverrides } from '../src/domain/surfaceEffect'
import type {
  AssetRef,
  ContentSlide,
  LeafNode,
  LayoutNode,
  Presentation,
  RichDoc,
  Slide,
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
  fadeThrough: 4,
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

function contentSlide(title: string, root: LayoutNode): ContentSlide {
  return createSlide({ title, root })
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

/** Elementene trinnene peker på, med faste navn. Verdien er sonens node-id. */
export interface StepsDeckElements {
  /** Side 7: venstre gruppe (split) med to kort. */
  leftGroup: string
  leftTop: string
  leftBottom: string
  /** Side 7: høyre gruppe (split) med bilde og kort. */
  rightGroup: string
  image: string
  rightCard: string
  /** Side 8: tre gjennomsiktige kort med uskarphet. */
  glassA: string
  glassB: string
  glassC: string
  /** Side 9: kort med eksplisitt utgangstilstand og et med momentan varighet. */
  forcedVisible: string
  instantCard: string
}

export interface StepsDeck {
  deck: Presentation
  /** Slide-id per side som har en skrevet slide. */
  slideIds: Record<Exclude<keyof typeof STEPS_DECK_PAGES, 'references'>, string>
  elements: StepsDeckElements
}

/** Innholdet i testpresentasjonen, uten overganger og trinn. */
export function buildStepsDeckContent(): StepsDeck {
  const base = createPresentation({ title: 'Overganger og trinn' })
  const cover = base.slides[0]

  // Side 7: et nøstet tre, 2 × (1 + 2): grupper, kort og et bilde.
  const leftTop = card('Første poeng: problemet.', 'Problem')
  const leftBottom = card('Andre poeng: hvorfor det betyr noe.', 'Betydning')
  const leftGroup = createSplit('y', [1, 1], [leftTop, leftBottom])
  const image = createLeaf(createImage(STEPS_IMAGE_ASSET.id))
  const rightCard = card('Løsningen, vist først når vi kommer dit.', 'Løsning')
  const rightGroup = createSplit('y', [3, 2], [image, rightCard])
  const nested = contentSlide('Nøstet sonetre', createSplit('x', [1, 1], [leftGroup, rightGroup]))

  // Side 8: gjennomsiktige kort med bakgrunnsuskarphet over animert mesh.
  const glass = (text: string) =>
    createLeaf(withSurfaceOverrides(withDoc(createUntitledCard(), paragraphs(text)), { card: { opacity: 0.35, blur: 16, brightness: 1.1 } }))
  const glassA = glass('Kort A med uskarphet')
  const glassB = glass('Kort B med uskarphet')
  const glassC = glass('Kort C med uskarphet')
  const backdrop = contentSlide('Fremheving over mesh', createSplit('x', [1, 1, 1], [glassA, glassB, glassC]))

  // Side 9: overstyrt utgangstilstand og momentan varighet.
  const forcedVisible = card('Synlig fra start, selv om første handling er avdekking.', 'Overstyrt')
  const instantCard = card('Avdekkes momentant.', 'Momentant')
  const overrides = contentSlide('Utgangstilstand og varighet', createSplit('x', [1, 1], [forcedVisible, instantCard]))

  const transitionsSection = createSection({ title: 'Overganger', subtitle: 'Arv fra inndelingen' })
  const inherits = contentSlide('Arver fra inndelingen', card('Denne sliden har ingen egen overgang.'))
  const fadeThrough = contentSlide('Fade ut – fade inn', card('Overstyrt på slidenivå, 400 ms.'))
  const instant = contentSlide('Ingen overgang', card('Momentant skifte midt i en arvet inndeling.'))
  const stepsSection = createSection({ title: 'Presentasjonstrinn', subtitle: 'Avdekk, skjul, fremhev' })

  const video = videoMedia({ provider: 'youtube', videoId: VIDEO_IDS.playable }, { muted: true, autoplay: true }, 'Testvideo')
  if (!video.ok) throw new Error('ugyldig video')
  const videoSlide = createVideoSlide(video.value)
  const miniapp = createInteractiveSlide({
    name: 'Testapp',
    fileName: 'starter.html',
    html: readFileSync(new URL('../examples/interactive-miniapps/starter.html', import.meta.url), 'utf8'),
  })
  const cited = contentSlide('Med referanse', createLeaf(withDoc(createUntitledCard(), citing('En påstand med kilde'))))

  const slides: Slide[] = [
    cover,
    transitionsSection,
    inherits,
    fadeThrough,
    instant,
    stepsSection,
    nested,
    backdrop,
    overrides,
    videoSlide,
    miniapp,
    cited,
  ]
  let deck: Presentation = {
    ...base,
    theme: {
      ...base.theme,
      cardEffects: { ...NEUTRAL_THEME_SURFACE_EFFECTS },
    },
    slides: [cover, ...slides.slice(1)],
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
      fadeThrough: fadeThrough.id,
      instant: instant.id,
      stepsSection: stepsSection.id,
      nested: nested.id,
      backdrop: backdrop.id,
      overrides: overrides.id,
      video: videoSlide.id,
      miniapp: miniapp.id,
      cited: cited.id,
    },
    elements: {
      leftGroup: leftGroup.id,
      leftTop: leftTop.id,
      leftBottom: leftBottom.id,
      rightGroup: rightGroup.id,
      image: image.id,
      rightCard: rightCard.id,
      glassA: glassA.id,
      glassB: glassB.id,
      glassC: glassC.id,
      forcedVisible: forcedVisible.id,
      instantCard: instantCard.id,
    },
  }
}
