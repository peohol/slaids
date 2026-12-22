/**
 * Testpresentasjonen for nøkkelbilder (`docs/KEYFRAMES_QA.md`, «Testdekket»).
 *
 * Bygget med appens egne domenefunksjoner, så den følger gjeldende skjema.
 * Sidene har faste navn (`KEYFRAMES_DECK_PAGES`), og hvert element på en side
 * har et fast navn i `KeyframesDeck.elements`.
 *
 * `EXPECTED_KEYFRAMES` er fasiten: det publikum ser av hvert element i hvert
 * nøkkelbilde, regnet for hånd fra reglene i `IMPLEMENTATION_PLAN.md` § 24.2.
 * Den hentes aldri fra `slidePoseAt`, `resolvePose` eller `motionPlan`.
 */

import { createImage, createTitledCard, createUntitledCard, createVideo } from '../src/domain/content'
import type { TitledCardStyle } from '../src/domain/constants'
import { SECTION_SUBTITLE_NODE_ID, SECTION_TITLE_NODE_ID, TITLE_NODE_ID } from '../src/domain/geometry'
import type { Fill } from '../src/domain/fill'
import {
  cardBodyElementId,
  cardTitleElementId,
  cardTitleTextElementId,
  fieldElementId,
  titleTextElementId,
} from '../src/domain/keyframes/elementIds'
import type { ElementId, ElementState, Keyframe, KeyframeEntry } from '../src/domain/keyframes/types'
import { createLeaf, createSplit } from '../src/domain/layout'
import { animateMesh, startingMesh } from '../src/domain/meshEdit'
import { createPresentation, createSection, createSlide } from '../src/domain/presentation'
import { imageNode, titleDoc } from '../src/domain/richdoc'
import { withSurfaceOverrides } from '../src/domain/surfaceEffect'
import type {
  ContentSlide,
  LayoutNode,
  Presentation,
  RichDoc,
  TextAlign,
  TitleDoc,
  TitledCardContent,
  UntitledCardContent,
} from '../src/domain/types'
import { videoMedia } from '../src/domain/video'
import { IMAGE_ASSET, paragraphs, withDocs } from './deckParts'
import { VIDEO_IDS } from './videoHost'

/** Sidene i rekkefølge, 1-basert som `data-page`. */
export const KEYFRAMES_DECK_PAGES = {
  cover: 1,
  reference: 2,
  opacity: 3,
  surfaces: 4,
  titlePill: 5,
  writing: 6,
  edges: 7,
  automatic: 8,
  video: 9,
  section: 10,
  plain: 11,
  /** Avledet av henvisningen på skrivesiden. */
  references: 12,
} as const

/** Sidene som har en skrevet slide. */
export type AuthoredPage = Exclude<keyof typeof KEYFRAMES_DECK_PAGES, 'references'>

const REFERENCE_ID = 'ref-nokkelbilder'

/* ------------------------------------------------------------------ *
 * Byggeklosser
 * ------------------------------------------------------------------ */

const alignedTitle = (text: string, textAlign: TextAlign): TitleDoc => {
  const doc = titleDoc(text)
  return { ...doc, content: doc.content!.map((node) => ({ ...node, attrs: { ...node.attrs, textAlign } })) }
}

const untitled = (text: string): UntitledCardContent => withDocs(createUntitledCard(), paragraphs(text))
const titled = (title: string, ...texts: string[]): TitledCardContent =>
  withDocs(createTitledCard(title, null, texts.length), ...texts.map((text) => paragraphs(text)))

/** Id-en til delfeltet på plass `index`. */
const fieldOf = (card: UntitledCardContent | TitledCardContent, index = 0): ElementId =>
  fieldElementId(card.id, card.body.subfields[index].id)

/** Slidens nøkkelbilder, med faste id-er. Rekkefølgen i `states` er rekkefølgen på sliden. */
function sequence(page: AuthoredPage, states: [KeyframeEntry | null, Record<ElementId, ElementState>][]): Keyframe[] {
  return states.map(([entry, elements], index) => ({
    id: `kf-${page}-${index + 1}`,
    ...(entry ? { entry } : {}),
    ...(Object.keys(elements).length > 0 ? { elements } : {}),
  }))
}

const slideWith = (title: TitleDoc, root: LayoutNode, keyframes: Keyframe[]): ContentSlide => ({ ...createSlide({ root }), title, keyframes })

/** Teksten og delene på skrivesiden (`docs/KEYFRAMES_QA.md`, «Skriving»). */
const LONG_TEXT: RichDoc = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Fra påstand til funn' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Vi begynte med ett spørsmål, og svaret så lenge ut til å være enkelt.' },
        { type: 'hardBreak' },
        { type: 'text', text: 'Så kom ', marks: [{ type: 'bold' }] },
        { type: 'text', text: 'målingene, og bildet ble et annet: Det som så ut som støy, gjentok seg hver høst.' },
      ],
    },
    { type: 'paragraph', content: [{ type: 'text', text: 'Derfor målte vi på nytt, med færre antakelser og flere steder, til mønsteret sto der av seg selv.' }] },
  ],
}

/** `é` er skrevet som e og løs aksent; emojiene er satt sammen av flere tegn. */
const SPECIAL_TEXT = paragraphs('Blåbær', 'e\u0301', '👩‍👩‍👧', '🇳🇴', '👍🏽')

const listItem = (text: string) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const MIXED_TEXT: RichDoc = {
  type: 'doc',
  content: [
    { type: 'bulletList', content: [listItem('Én'), listItem('To')] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Se' }, { type: 'citation', attrs: { referenceIds: [REFERENCE_ID] } }] },
    imageNode(IMAGE_ASSET.id, { alt: 'Gul sirkel', widthPercent: 30, aspect: 1.6 }),
  ],
}

const GRADIENT: Fill = {
  type: 'linear',
  angle: 135,
  stops: [
    { color: '#1f6f8b', start: 0, end: 0 },
    { color: '#f2c14e', start: 100, end: 100 },
  ],
  midpoints: [50],
  aspectRatio: null,
}

function testVideo(title: string, autoplay: boolean) {
  const media = videoMedia({ provider: 'youtube', videoId: VIDEO_IDS.playable }, { muted: true, autoplay }, title)
  if (!media.ok) throw new Error('ugyldig video')
  return createVideo(media.value)
}

/* ------------------------------------------------------------------ *
 * Presentasjonen
 * ------------------------------------------------------------------ */

/** Testpresentasjonen, med kort med tittel i utformingen `cardStyle`. */
export function buildKeyframesDeck(cardStyle: TitledCardStyle = 'joined') {
  const base = createPresentation({ title: 'Nøkkelbilder' })
  const TITLE_TEXT = titleTextElementId(TITLE_NODE_ID)
  const lines = {
    title: SECTION_TITLE_NODE_ID,
    titleText: titleTextElementId(SECTION_TITLE_NODE_ID),
    subtitle: SECTION_SUBTITLE_NODE_ID,
    subtitleText: titleTextElementId(SECTION_SUBTITLE_NODE_ID),
  }

  const cover = {
    ...base.slides[0],
    subtitle: titleDoc('Forside med to linjer'),
    backgroundColor: animateMesh(startingMesh('#3355aa'), 1).fill,
    keyframes: sequence('cover', [
      [null, { [lines.title]: { x: 'left' }, [lines.subtitle]: { opacity: 0, y: 40 } }],
      [null, { [lines.subtitle]: { opacity: 0, y: 40 } }],
      [{ durationMs: 600 }, {}],
    ]),
  }

  // Referansesekvensen (§ 24.2 O), slik den lagres.
  const image = createImage(IMAGE_ASSET.id)
  const card = withSurfaceOverrides(titled('Konklusjon', 'Sammenhengen holdt i alle målingene.'), {
    card: { opacity: 0.4, blur: 12, brightness: 1.1 },
  })
  const away = { opacity: 0, y: -30 }
  const unwritten = { [TITLE_TEXT]: { written: false as const } }
  const closed = {
    [cardTitleElementId(card.id)]: { panel: 'down' as const },
    [cardTitleTextElementId(card.id)]: { opacity: 0 },
    [fieldOf(card)]: { opacity: 0 },
  }
  const open = { [cardTitleTextElementId(card.id)]: { opacity: 0 }, [fieldOf(card)]: { opacity: 0 } }
  const reference = slideWith(
    alignedTitle('Det vi fant', 'left'),
    createSplit('x', [1, 1], [createLeaf(image), createLeaf(card)]),
    sequence('reference', [
      [null, { [TITLE_NODE_ID]: { opacity: 0, x: 'left' }, ...unwritten, [image.id]: away, [card.id]: away, ...closed }],
      [null, { ...unwritten, [image.id]: away, [card.id]: away, ...closed }],
      [{ start: 'auto', durationMs: 2000, easing: 'ease-out' }, { [image.id]: away, [card.id]: away, ...closed }],
      [null, { [card.id]: away, ...closed }],
      [null, closed],
      [{ easing: 'spring' }, open],
      [null, {}],
    ]),
  )

  // Gruppen har to elementer, så den er et eget nivå (`sameAs` er ikke satt).
  const layered = titled('To delfelt', 'Første delfelt', 'Andre delfelt')
  const sibling = untitled('Søsken i samme gruppe')
  const beside = untitled('Utenfor gruppen')
  const group = createSplit('y', [1, 1], [createLeaf(layered), createLeaf(sibling)])
  const opacity = slideWith(
    titleDoc('Samlet opasitet'),
    createSplit('x', [1, 1], [group, createLeaf(beside)]),
    sequence('opacity', [
      [null, {}],
      [
        { easing: 'linear' },
        {
          [group.id]: { opacity: 0.5, motion: { durationMs: 400 } },
          [layered.id]: { opacity: 0.5, motion: { durationMs: 800 } },
          [cardBodyElementId(layered.id)]: { opacity: 0.8 },
          [fieldOf(layered)]: { opacity: 0.5 },
        },
      ],
      [null, { [group.id]: { opacity: 0.5 }, [layered.id]: { opacity: 0.35 } }],
      [null, { [group.id]: { x: 40 }, [layered.id]: { x: 10 } }],
      [null, { [group.id]: { x: 40 }, [layered.id]: { x: 'left' } }],
    ]),
  )

  // Gjennomsiktige kort med uskarphet over animert mesh, med temaets skygge.
  const glass = (text: string, fill?: Fill) =>
    withSurfaceOverrides({ ...untitled(text), ...(fill ? { backgroundColor: fill } : {}) }, { card: { opacity: 0.35, blur: 16, brightness: 1.1 } })
  const plainGlass = glass('Ensfarget')
  const gradientGlass = glass('Gradient', GRADIENT)
  const meshGlass = glass('Mesh', startingMesh('#8b2f6b'))
  const glassGroup = createSplit('x', [1, 1, 1], [createLeaf(plainGlass), createLeaf(gradientGlass), createLeaf(meshGlass)])
  const surfaces = slideWith(
    titleDoc('Gjennomsiktige kort'),
    glassGroup,
    sequence('surfaces', [
      [null, { [glassGroup.id]: { opacity: 0.5 }, [plainGlass.id]: { opacity: 0 } }],
      [null, { [glassGroup.id]: { opacity: 0.5 } }],
      [null, {}],
      [{ durationMs: 600 }, { [gradientGlass.id]: { opacity: 0.4, y: 60 } }],
    ]),
  )

  const pillCard = titled('Panelet', 'Tittelpillen flyttes mellom kantene og midten.')
  const titlePill = slideWith(
    alignedTitle('En tittel som flytter seg', 'left'),
    createLeaf(pillCard),
    sequence('titlePill', [
      [null, {}],
      [null, { [TITLE_NODE_ID]: { align: 'center' } }],
      // Panelet er nede, og bare det skjuler teksten i det.
      [null, { [TITLE_NODE_ID]: { align: 'right' }, [cardTitleElementId(pillCard.id)]: { panel: 'down' } }],
      [null, {}],
      [null, { [TITLE_NODE_ID]: { align: 'right' } }],
      [null, { [TITLE_NODE_ID]: { align: 'center' } }],
      [null, {}],
    ]),
  )

  const longText = withDocs(createUntitledCard(), LONG_TEXT)
  const specialText = withDocs(createUntitledCard(), SPECIAL_TEXT)
  const mixedText = withDocs(createUntitledCard(), MIXED_TEXT)
  const hiddenText = { written: false as const }
  const writing = slideWith(
    titleDoc('Skriving'),
    createSplit('x', [2, 1, 1], [createLeaf(longText), createLeaf(specialText), createLeaf(mixedText)]),
    sequence('writing', [
      [null, { [fieldOf(longText)]: hiddenText, [fieldOf(specialText)]: hiddenText, [fieldOf(mixedText)]: hiddenText }],
      [{ durationMs: 2000, easing: 'ease-out' }, { [fieldOf(specialText)]: hiddenText, [fieldOf(mixedText)]: hiddenText }],
      [{ durationMs: 1000 }, { [fieldOf(mixedText)]: hiddenText }],
      [{ durationMs: 1000 }, {}],
      [{ durationMs: 600 }, { [fieldOf(longText)]: hiddenText }],
    ]),
  )

  const leftCard = untitled('Til venstre')
  const topCard = untitled('Opp')
  const rightCard = untitled('Til høyre')
  const bottomCard = untitled('Ned')
  const leftColumn = createSplit('y', [1, 1], [createLeaf(leftCard), createLeaf(topCard)])
  const rightColumn = createSplit('y', [1, 1], [createLeaf(rightCard), createLeaf(bottomCard)])
  const edges = slideWith(
    titleDoc('Til kantene'),
    createSplit('x', [1, 1], [leftColumn, rightColumn]),
    sequence('edges', [
      // Forankret til hver sin kant.
      [null, { [leftCard.id]: { x: 'left' }, [topCard.id]: { y: 'top' }, [rightCard.id]: { x: 'right' }, [bottomCard.id]: { y: 'bottom' } }],
      // De samme plassene som tall, og så én px innenfor.
      [null, { [leftCard.id]: { x: -792 }, [topCard.id]: { y: -863 }, [rightCard.id]: { x: 792 }, [bottomCard.id]: { y: 375 } }],
      [null, { [leftCard.id]: { x: -791 }, [topCard.id]: { y: -862 }, [rightCard.id]: { x: 791 }, [bottomCard.id]: { y: 374 } }],
      // Forankret inni en gruppe som selv er flyttet, og hele gruppen forankret.
      [null, { [leftColumn.id]: { x: 200, y: -50 }, [leftCard.id]: { x: 'left' }, [topCard.id]: { y: 'top' } }],
      [null, { [leftColumn.id]: { x: 'left' } }],
      [null, {}],
    ]),
  )

  const first = untitled('Kommer med en gang')
  const second = untitled('Kommer etter et halvt sekund')
  const third = untitled('Kommer etter ett sekund')
  const off = { opacity: 0 }
  const automatic = slideWith(
    titleDoc('Automatisk serie'),
    createSplit('x', [1, 1, 1], [createLeaf(first), createLeaf(second), createLeaf(third)]),
    sequence('automatic', [
      [null, { [first.id]: off, [second.id]: off, [third.id]: off }],
      [{ start: 'auto' }, { [second.id]: off, [third.id]: off }],
      [{ start: 'auto', waitMs: 500 }, { [third.id]: off }],
      // Et ordinært element med egen timing: tilstanden har bare `motion`.
      [{ start: 'auto', waitMs: 1000 }, { [third.id]: { motion: { durationMs: 400, delayMs: 200 } } }],
      [null, { [first.id]: { opacity: 0.3 }, [second.id]: { opacity: 0.3 } }],
    ]),
  )

  const lateVideo = testVideo('Kommer senere', true)
  const earlyVideo = testVideo('Skjules underveis', false)
  const video = slideWith(
    titleDoc('Video'),
    createSplit('x', [1, 1], [createLeaf(lateVideo), createLeaf(earlyVideo)]),
    sequence('video', [
      [null, { [lateVideo.id]: { opacity: 0 } }],
      [null, { [earlyVideo.id]: { opacity: 0 } }],
      [null, { [lateVideo.id]: { x: 'left' } }],
    ]),
  )

  const section = {
    ...createSection({ title: 'Inndeling', subtitle: 'Også den har nøkkelbilder' }),
    backgroundColor: GRADIENT,
    keyframes: sequence('section', [
      [null, { [lines.title]: { opacity: 0 }, [lines.titleText]: { written: false }, [lines.subtitle]: { x: 'right' } }],
      [null, { [lines.titleText]: { written: false }, [lines.subtitle]: { opacity: 0.5 }, [lines.subtitleText]: { opacity: 0.5 } }],
      [{ start: 'auto', durationMs: 1000 }, {}],
    ]),
  }
  const plain = createSlide({ title: 'Uten nøkkelbilder', root: createLeaf(titled('Som før', 'Denne sliden har ingen nøkkelbilder.')) })

  const authored = { cover, reference, opacity, surfaces, titlePill, writing, edges, automatic, video, section, plain }
  const { cover: firstSlide, ...rest } = authored
  const deck: Presentation = {
    ...base,
    theme: { ...base.theme, titledCardStyle: cardStyle, slideTitleStyle: 'edge-pill' },
    slides: [firstSlide, ...Object.values(rest)],
    assets: [IMAGE_ASSET],
    references: [{ id: REFERENCE_ID, title: 'Om nøkkelbilder', authors: 'Nordmann, K.', url: 'https://example.org/nokkelbilder', year: '2026' }],
  }

  const title = { title: TITLE_NODE_ID, titleText: TITLE_TEXT }
  return {
    deck,
    slideIds: Object.fromEntries(Object.entries(authored).map(([page, slide]) => [page, slide.id])) as Record<AuthoredPage, string>,
    /** Navnet på hvert element på siden → id-en. Alle elementene er med. */
    elements: {
      cover: lines,
      reference: {
        ...title,
        both: reference.root.id,
        image: image.id,
        card: card.id,
        panel: cardTitleElementId(card.id),
        panelText: cardTitleTextElementId(card.id),
        body: cardBodyElementId(card.id),
        text: fieldOf(card),
      },
      opacity: {
        ...title,
        both: opacity.root.id,
        group: group.id,
        card: layered.id,
        panel: cardTitleElementId(layered.id),
        panelText: cardTitleTextElementId(layered.id),
        body: cardBodyElementId(layered.id),
        field1: fieldOf(layered, 0),
        field2: fieldOf(layered, 1),
        sibling: sibling.id,
        siblingText: fieldOf(sibling),
        beside: beside.id,
        besideText: fieldOf(beside),
      },
      surfaces: {
        ...title,
        group: glassGroup.id,
        plain: plainGlass.id,
        plainText: fieldOf(plainGlass),
        gradient: gradientGlass.id,
        gradientText: fieldOf(gradientGlass),
        mesh: meshGlass.id,
        meshText: fieldOf(meshGlass),
      },
      titlePill: {
        ...title,
        card: pillCard.id,
        panel: cardTitleElementId(pillCard.id),
        panelText: cardTitleTextElementId(pillCard.id),
        body: cardBodyElementId(pillCard.id),
        text: fieldOf(pillCard),
      },
      writing: {
        ...title,
        all: writing.root.id,
        long: longText.id,
        longText: fieldOf(longText),
        special: specialText.id,
        specialText: fieldOf(specialText),
        mixed: mixedText.id,
        mixedText: fieldOf(mixedText),
      },
      edges: {
        ...title,
        all: edges.root.id,
        leftColumn: leftColumn.id,
        left: leftCard.id,
        leftText: fieldOf(leftCard),
        top: topCard.id,
        topText: fieldOf(topCard),
        rightColumn: rightColumn.id,
        right: rightCard.id,
        rightText: fieldOf(rightCard),
        bottom: bottomCard.id,
        bottomText: fieldOf(bottomCard),
      },
      automatic: {
        ...title,
        all: automatic.root.id,
        first: first.id,
        firstText: fieldOf(first),
        second: second.id,
        secondText: fieldOf(second),
        third: third.id,
        thirdText: fieldOf(third),
      },
      video: { ...title, both: video.root.id, late: lateVideo.id, early: earlyVideo.id },
      section: lines,
    } satisfies Partial<Record<AuthoredPage, Record<string, ElementId>>>,
  }
}

export type KeyframesDeck = ReturnType<typeof buildKeyframesDeck>
/** Sidene som har nøkkelbilder. */
export type KeyframedPage = keyof KeyframesDeck['elements']

/* ------------------------------------------------------------------ *
 * Fasiten
 * ------------------------------------------------------------------ */

/**
 * Det publikum ser av ett element. Et fraværende felt er det ordinære:
 * opasitet 1, ingen forskyvning, synlig, og tittelen, panelet og teksten som i
 * redigeringen.
 */
export interface ExpectedElement {
  /** Samlet opasitet, med alt over elementet regnet med. */
  opacity?: number
  /** Samlet forskyvning i px, med alt over elementet regnet med. */
  x?: number
  y?: number
  hidden?: true
  align?: TextAlign
  panel?: 'down'
  written?: false
}

type ExpectedPages = {
  [P in KeyframedPage]: readonly Partial<Record<keyof KeyframesDeck['elements'][P], ExpectedElement>>[]
}

const GONE = { opacity: 0, hidden: true } as const
const GONE_UP = { ...GONE, y: -30 } as const

/*
 * Plassene på en slide med tittelpille: sonene er 48–776 og 824–1552 vannrett
 * og 182–842 loddrett, og delt i to 182–488 og 536–842. Skyggen går 16 px ut på
 * sidene, 11 opp og 21 ned. En rute er altså borte til venstre ved
 * −(776 + 16), til høyre ved 1600 − (824 − 16), opp ved −(842 + 21) for den
 * nederste, og ned ved 900 − (536 − 11).
 *
 * En venstrejustert tittelpille går til slidekanten, og sonen dens til 1552;
 * linjene på en inndeling står i 48–1552. Begge er borte til venstre ved
 * −(1552 + 16), og linjene til høyre ved 1600 − (48 − 16). Det er den største
 * boksen de kan ha; med målt bredde er avstanden kortere.
 */
const CARD_LEFT = -792
const CARD_TOP = -863
const CARD_RIGHT = 792
const CARD_BOTTOM = 375
const LINE_LEFT = -1568
const LINE_RIGHT = 1568

/** Ett objekt per nøkkelbilde. Et element som ikke nevnes, er helt ordinært. */
export const EXPECTED_KEYFRAMES: ExpectedPages = {
  cover: [
    {
      title: { x: LINE_LEFT, hidden: true },
      titleText: { x: LINE_LEFT, hidden: true },
      subtitle: { ...GONE, y: 40 },
      subtitleText: { ...GONE, y: 40 },
    },
    { subtitle: { ...GONE, y: 40 }, subtitleText: { ...GONE, y: 40 } },
    {},
  ],
  reference: [
    {
      title: { ...GONE, x: LINE_LEFT },
      titleText: { ...GONE, x: LINE_LEFT, written: false },
      image: GONE_UP,
      card: GONE_UP,
      panel: { ...GONE_UP, panel: 'down' },
      panelText: GONE_UP,
      body: GONE_UP,
      text: GONE_UP,
    },
    // En uskrevet tekst er der for skjermlesere, og er ikke skjult.
    {
      titleText: { written: false },
      image: GONE_UP,
      card: GONE_UP,
      panel: { ...GONE_UP, panel: 'down' },
      panelText: GONE_UP,
      body: GONE_UP,
      text: GONE_UP,
    },
    { image: GONE_UP, card: GONE_UP, panel: { ...GONE_UP, panel: 'down' }, panelText: GONE_UP, body: GONE_UP, text: GONE_UP },
    { card: GONE_UP, panel: { ...GONE_UP, panel: 'down' }, panelText: GONE_UP, body: GONE_UP, text: GONE_UP },
    // Panelet er nede og derfor skjult, men beholder sin egen opasitet.
    { panel: { hidden: true, panel: 'down' }, panelText: GONE, text: GONE },
    { panelText: GONE, text: GONE },
    {},
  ],
  opacity: [
    {},
    {
      group: { opacity: 0.5 },
      card: { opacity: 0.25 },
      panel: { opacity: 0.25 },
      panelText: { opacity: 0.25 },
      body: { opacity: 0.2 },
      field1: { opacity: 0.1 },
      field2: { opacity: 0.2 },
      sibling: { opacity: 0.5 },
      siblingText: { opacity: 0.5 },
    },
    {
      group: { opacity: 0.5 },
      card: { opacity: 0.175 },
      panel: { opacity: 0.175 },
      panelText: { opacity: 0.175 },
      body: { opacity: 0.175 },
      field1: { opacity: 0.175 },
      field2: { opacity: 0.175 },
      sibling: { opacity: 0.5 },
      siblingText: { opacity: 0.5 },
    },
    {
      group: { x: 40 },
      card: { x: 50 },
      panel: { x: 50 },
      panelText: { x: 50 },
      body: { x: 50 },
      field1: { x: 50 },
      field2: { x: 50 },
      sibling: { x: 40 },
      siblingText: { x: 40 },
    },
    // Forankret til kanten er kortet akkurat utenfor, også inni en flyttet gruppe.
    {
      group: { x: 40 },
      card: { x: CARD_LEFT, hidden: true },
      panel: { x: CARD_LEFT, hidden: true },
      panelText: { x: CARD_LEFT, hidden: true },
      body: { x: CARD_LEFT, hidden: true },
      field1: { x: CARD_LEFT, hidden: true },
      field2: { x: CARD_LEFT, hidden: true },
      sibling: { x: 40 },
      siblingText: { x: 40 },
    },
  ],
  surfaces: [
    {
      group: { opacity: 0.5 },
      plain: GONE,
      plainText: GONE,
      gradient: { opacity: 0.5 },
      gradientText: { opacity: 0.5 },
      mesh: { opacity: 0.5 },
      meshText: { opacity: 0.5 },
    },
    {
      group: { opacity: 0.5 },
      plain: { opacity: 0.5 },
      plainText: { opacity: 0.5 },
      gradient: { opacity: 0.5 },
      gradientText: { opacity: 0.5 },
      mesh: { opacity: 0.5 },
      meshText: { opacity: 0.5 },
    },
    {},
    { gradient: { opacity: 0.4, y: 60 }, gradientText: { opacity: 0.4, y: 60 } },
  ],
  titlePill: [
    {},
    { title: { align: 'center' } },
    { title: { align: 'right' }, panel: { hidden: true, panel: 'down' }, panelText: { hidden: true } },
    {},
    { title: { align: 'right' } },
    { title: { align: 'center' } },
    {},
  ],
  writing: [
    { longText: { written: false }, specialText: { written: false }, mixedText: { written: false } },
    { specialText: { written: false }, mixedText: { written: false } },
    { mixedText: { written: false } },
    {},
    { longText: { written: false } },
  ],
  edges: [
    {
      left: { x: CARD_LEFT, hidden: true },
      leftText: { x: CARD_LEFT, hidden: true },
      top: { y: CARD_TOP, hidden: true },
      topText: { y: CARD_TOP, hidden: true },
      right: { x: CARD_RIGHT, hidden: true },
      rightText: { x: CARD_RIGHT, hidden: true },
      bottom: { y: CARD_BOTTOM, hidden: true },
      bottomText: { y: CARD_BOTTOM, hidden: true },
    },
    {
      left: { x: -792, hidden: true },
      leftText: { x: -792, hidden: true },
      top: { y: -863, hidden: true },
      topText: { y: -863, hidden: true },
      right: { x: 792, hidden: true },
      rightText: { x: 792, hidden: true },
      bottom: { y: 375, hidden: true },
      bottomText: { y: 375, hidden: true },
    },
    // Den siste pikselen av skyggen er på sliden, så kortet er ikke skjult. Teksten inni er utenfor.
    {
      left: { x: -791 },
      leftText: { x: -791, hidden: true },
      top: { y: -862 },
      topText: { y: -862, hidden: true },
      right: { x: 791 },
      rightText: { x: 791, hidden: true },
      bottom: { y: 374 },
      bottomText: { y: 374, hidden: true },
    },
    {
      leftColumn: { x: 200, y: -50 },
      left: { x: CARD_LEFT, y: -50, hidden: true },
      leftText: { x: CARD_LEFT, y: -50, hidden: true },
      top: { x: 200, y: CARD_TOP, hidden: true },
      topText: { x: 200, y: CARD_TOP, hidden: true },
    },
    {
      leftColumn: { x: CARD_LEFT, hidden: true },
      left: { x: CARD_LEFT, hidden: true },
      leftText: { x: CARD_LEFT, hidden: true },
      top: { x: CARD_LEFT, hidden: true },
      topText: { x: CARD_LEFT, hidden: true },
    },
    {},
  ],
  automatic: [
    { first: GONE, firstText: GONE, second: GONE, secondText: GONE, third: GONE, thirdText: GONE },
    { second: GONE, secondText: GONE, third: GONE, thirdText: GONE },
    { third: GONE, thirdText: GONE },
    {},
    { first: { opacity: 0.3 }, firstText: { opacity: 0.3 }, second: { opacity: 0.3 }, secondText: { opacity: 0.3 } },
  ],
  video: [
    { late: GONE },
    { early: GONE },
    // En video kaster skygge som et kort, og er borte på samme sted.
    { late: { x: CARD_LEFT, hidden: true } },
  ],
  section: [
    {
      title: GONE,
      titleText: { ...GONE, written: false },
      subtitle: { x: LINE_RIGHT, hidden: true },
      subtitleText: { x: LINE_RIGHT, hidden: true },
    },
    { titleText: { written: false }, subtitle: { opacity: 0.5 }, subtitleText: { opacity: 0.25 } },
    {},
  ],
}

/** Overgangen inn til et nøkkelbilde: hva som starter den, og hvor lenge den varer. */
export interface ExpectedEntry {
  /** Ventetiden når den kommer av seg selv, ellers `null` for et trykk. */
  waitMs: number | null
  /** Til den siste bevegelsen i den er ferdig, med forsinkelse og egne varigheter. */
  totalMs: number
}

const click = (totalMs = 300): ExpectedEntry => ({ waitMs: null, totalMs })
const auto = (waitMs: number, totalMs = 300): ExpectedEntry => ({ waitMs, totalMs })

/** Overgangene på hver side, fra den inn til nøkkelbilde 2. */
export const EXPECTED_ENTRIES: Record<KeyframedPage, readonly ExpectedEntry[]> = {
  cover: [click(), click(600)],
  reference: [click(), auto(0, 2000), click(), click(), click(), click()],
  // Kortet bruker 800 ms inn til nøkkelbilde 2, og er det som varer lengst.
  opacity: [click(800), click(), click(), click()],
  surfaces: [click(), click(), click(600)],
  titlePill: [click(), click(), click(), click(), click(), click()],
  writing: [click(2000), click(1000), click(1000), click(600)],
  edges: [click(), click(), click(), click(), click()],
  // Det tredje kortet venter 200 ms og bruker så 400.
  automatic: [auto(0), auto(500), auto(1000, 600), click()],
  video: [click(), click()],
  section: [click(), auto(0, 1000)],
}
