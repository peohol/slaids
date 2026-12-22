/**
 * Prøvepresentasjonen: bygget med appens egne domenefunksjoner, så sliden er en
 * ekte Slaids-slide. Nøkkelbildene ligger ved siden av, aldri i dokumentet.
 */

import {
  createCaption,
  createCardBody,
  createImage,
  createImagePanel,
  createTitledCard,
  createTitledImageCard,
  createUntitledCard,
  withBody,
} from '../../../../src/domain/content'
import { setSectionBackgroundColor } from '../../../../src/domain/commands'
import { createLeaf, createSplit } from '../../../../src/domain/layout'
import { animateMesh, startingMesh } from '../../../../src/domain/meshEdit'
import { createPresentation, createSection, createSlide } from '../../../../src/domain/presentation'
import { paragraphDoc, titleDoc } from '../../../../src/domain/richdoc'
import { withSurfaceOverrides } from '../../../../src/domain/surfaceEffect'
import type { ContentSlide, LeafNode, Presentation, RichDoc, TextAlign, ZoneContent } from '../../../../src/domain/types'
import type { AssetUrlSource } from '../../../../src/state/assetSource'
import { bodyOf, panelOf, textOf, TITLE_ID } from './elements'
import { newKeyframe } from './keyframes'
import type { Keyframes } from './keyframes'
import type { ElementState, Keyframe } from './types'

const LANDSCAPE = 'bilde-landskap'

/** Et tegnet landskap, så prototypen ikke trenger bildefiler. */
const LANDSCAPE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 720" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27496d"/><stop offset=".55" stop-color="#e8a87c"/><stop offset="1" stop-color="#f6d6ad"/></linearGradient></defs>
<rect width="960" height="720" fill="url(#s)"/><circle cx="670" cy="330" r="62" fill="#fff1cf"/>
<path d="M0 470 170 290 300 410 430 250 640 470 760 370 960 500V720H0Z" fill="#54708c"/>
<path d="M0 560 220 420 420 560 610 450 960 610V720H0Z" fill="#2f4a5f"/>
<path d="M0 640Q240 570 480 630T960 620V720H0Z" fill="#1b2f3d"/></svg>`

const LANDSCAPE_URL = `data:image/svg+xml,${encodeURIComponent(LANDSCAPE_SVG)}`

export const prototypeAssets: AssetUrlSource = {
  id: 'prototype',
  resolve: (id) => Promise.resolve(id === LANDSCAPE ? { url: LANDSCAPE_URL } : null),
  resolveSync: (id) => (id === LANDSCAPE ? LANDSCAPE_URL : null),
}

function withTitle(slide: ContentSlide, title: string, align: TextAlign): ContentSlide {
  const doc = titleDoc(title)
  return { ...slide, title: { ...doc, content: doc.content?.map((node) => ({ ...node, attrs: { ...node.attrs, textAlign: align } })) } }
}

function bullets(intro: string, items: readonly string[]): RichDoc {
  const line = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  return {
    type: 'doc',
    content: [line(intro), { type: 'bulletList', content: items.map((text) => ({ type: 'listItem', content: [line(text)] })) }],
  }
}

function withDocs<T extends ZoneContent>(content: T, ...docs: RichDoc[]): T {
  const body = createCardBody(docs.length)
  return withBody(content, { ...body, subfields: body.subfields.map((field, index) => ({ ...field, doc: docs[index] })) })
}

const titled = (title: string, ...docs: RichDoc[]) => withDocs(createTitledCard(title), ...docs)
const GLASS = { card: { opacity: 0.4, blur: 14, brightness: 1 } }

/** Et nøkkelbilde med tilstander skrevet som «element: egenskaper». */
function frame(states: Record<string, ElementState>, transition: Partial<Omit<Keyframe, 'id' | 'states'>> = {}): Keyframe {
  return { ...newKeyframe(), ...transition, states }
}

function referenceContent(): { slide: ContentSlide; image: ZoneContent; card: ZoneContent } {
  const image = createImage(LANDSCAPE)
  const card = withSurfaceOverrides(
    titled('Hvorfor nå?', bullets('Tre ting har endret seg:', ['Flere bruker dalen hele året', 'Stiene tåler mindre enn før', 'Vi vet mer om hva som virker'])),
    GLASS,
  )
  const root = createSplit('x', [1, 1], [createLeaf(image), createLeaf(card)])
  return { slide: withTitle(createSlide({ root }), 'Fjellet i endring', 'left'), image, card }
}

/** Referansesekvensen fra bestillingen, § 20: sju nøkkelbilder. */
function referenceKeyframes(image: ZoneContent, card: ZoneContent): Keyframes {
  const title = textOf(TITLE_ID)
  const panel = panelOf(card.id)
  const field = 'body' in card ? card.body.subfields[0].id : bodyOf(card.id)
  const waitingCard: Record<string, ElementState> = {
    [panel]: { panel: 'down' },
    [textOf(panel)]: { opacity: 0 },
    [field]: { opacity: 0 },
  }
  const above: ElementState = { opacity: 0, y: -30 }
  const unwritten: ElementState = { text: 'unwritten' }
  return [
    frame({ [TITLE_ID]: { opacity: 0, edge: 'left' }, [title]: unwritten, [image.id]: above, [card.id]: above, ...waitingCard }),
    frame({ [title]: unwritten, [image.id]: above, [card.id]: above, ...waitingCard }, { duration: 700, easing: 'ease-out' }),
    frame({ [image.id]: above, [card.id]: above, ...waitingCard }, { start: 'auto', duration: 2000, easing: 'ease-out' }),
    frame({ [card.id]: above, ...waitingCard }, { duration: 600 }),
    frame(waitingCard, { duration: 600 }),
    frame({ [textOf(panel)]: { opacity: 0 }, [field]: { opacity: 0 } }, { duration: 600, easing: 'spring' }),
    frame({}, { duration: 500 }),
  ]
}

function mixedSlide(): { slide: ContentSlide; keyframes: Keyframes } {
  const glass = (title: string, text: string) => withSurfaceOverrides(titled(title, paragraphDoc(text)), GLASS)
  const problem = glass('Problemet', 'Kortene er gjennomsiktige. Bakgrunnen beveger seg bak dem hele tiden.')
  const meaning = glass('Betydningen', 'Kortene til venstre er en gruppe. Hele gruppen kan flyttes eller tones samlet.')
  const picture = { ...createTitledImageCard(LANDSCAPE, 'Dalen'), image: { ...createImagePanel(LANDSCAPE), caption: createCaption('bottom', paragraphDoc('Utsikt mot vest, en kveld i august')) } }
  const long = withDocs(
    createUntitledCard(),
    paragraphDoc(
      'En lengre tekst, så det er lett å se hvordan skriveeffekten følger linjene. Teksten står på plass hele tiden, og bokstavene kommer fram én etter én uten at noe flytter på seg.',
    ),
    paragraphDoc('Et eget delfelt under skillelinjen, som kan styres for seg.'),
  )
  const left = createSplit('y', [1, 1], [createLeaf(problem), createLeaf(meaning)])
  const right = createSplit('y', [3, 2], [createLeaf(picture), createLeaf(long)])
  const slide = withTitle(createSlide({ root: createSplit('x', [1, 1], [left, right]) }), 'Grupper, glass og lang tekst', 'left')
  const field = long.body.subfields[0].id
  const start = frame({ [left.id]: { opacity: 0, edge: 'left' }, [picture.id]: { opacity: 0 }, [field]: { text: 'unwritten' } })
  return {
    slide,
    keyframes: [
      start,
      frame({ [picture.id]: { opacity: 0 }, [field]: { text: 'unwritten' }, [TITLE_ID]: { align: 'center' } }, { duration: 700, easing: 'ease-out' }),
      frame({ [TITLE_ID]: { align: 'right' } }, { duration: 1800, easing: 'linear' }),
    ],
  }
}

export interface Demo {
  deck: Presentation
  keyframes: Record<string, Keyframes>
  /** Slidene veiledningen peker på. */
  places: { reveal: string; reference: string; build: string; mixed: string }
}

export function createDemo(): Demo {
  const base = createPresentation({ title: 'Prøv nøkkelbilder' })
  const cover = { ...createSection({ title: 'Fjellet i endring', subtitle: 'En prøvepresentasjon' }), id: base.slides[0].id }
  const one = (title: string, text: string): LeafNode => createLeaf(titled(title, paragraphDoc(text)))
  const reveal = createSlide({
    title: 'Ett kort om gangen',
    root: createSplit('x', [1, 1, 1], [
      one('Først', 'Vi begynner med det publikum allerede kjenner til.'),
      one('Så', 'Deretter kommer det nye, ett poeng om gangen.'),
      one('Til slutt', 'Og så det vi vil at de skal ta med seg hjem.'),
    ]),
  })
  const reference = referenceContent()
  const build = referenceContent()
  const mixed = mixedSlide()
  let deck: Presentation = {
    ...base,
    theme: { ...base.theme, slideTitleStyle: 'edge-pill' },
    slides: [cover, reveal, reference.slide, build.slide, mixed.slide],
  }
  const mesh = animateMesh(startingMesh('#3E6B7B'), 7)
  const coloured = setSectionBackgroundColor(deck, cover.id, mesh.fill)
  if (coloured.ok) deck = coloured.value
  return {
    deck,
    keyframes: { [reference.slide.id]: referenceKeyframes(reference.image, reference.card), [mixed.slide.id]: mixed.keyframes },
    places: { reveal: reveal.id, reference: reference.slide.id, build: build.slide.id, mixed: mixed.slide.id },
  }
}
