/**
 * Dekket ytelsen måles på (`docs/KEYFRAMES_QA.md`, «Ytelse»): 60 sider, og på
 * den ene i midten 30 tilstander – utgangstilstanden og 29 trinn. Trinnene
 * gjøres om til like mange nøkkelbilder av migreringen, så samme dekk brukes
 * før og etter.
 */

import { createCaption, createImage, createTitledCard, createUntitledCard, withImagePanel } from '../../src/domain/content'
import { collectLeaves, createLeaf, createSplit } from '../../src/domain/layout'
import { createPresentation, createSection, createSlide } from '../../src/domain/presentation'
import type { AssetRef, ContentSlide, LeafNode, Presentation, RichDoc } from '../../src/domain/types'
import { STEPS_IMAGE_ASSET, STEPS_IMAGE_SVG } from '../stepsDeck'

export const PERF_PAGES = 60
/** Tilstandene på den ene sliden: utgangstilstanden og trinnene. */
export const PERF_STATES = 30
/** Siden med tilstandene, 1-basert. */
export const PERF_STATES_PAGE = 30

const IMAGE: AssetRef = STEPS_IMAGE_ASSET
export const PERF_FILES = { [IMAGE.id]: STEPS_IMAGE_SVG }

const doc = (...lines: string[]): RichDoc => ({
  type: 'doc',
  content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
})

function card(text: string, title?: string): LeafNode {
  const content = title === undefined ? createUntitledCard() : createTitledCard(title)
  return createLeaf({ ...content, body: { ...content.body, subfields: [{ ...content.body.subfields[0], doc: doc(text, 'Og en linje til.') }] } })
}

function contentSlide(number: number): ContentSlide {
  const picture = createImage(IMAGE.id)
  const image = createLeaf(withImagePanel(picture, { ...picture.image, caption: createCaption('bottom', doc('Figuren')) }))
  const root = createSplit('x', [1, 1], [
    createSplit('y', [1, 1], [card(`Første poeng på side ${number}.`, 'Problem'), card('Hvorfor det betyr noe.')]),
    createSplit('y', [3, 2], [image, card('Det vi kom frem til.', 'Løsning')]),
  ])
  return createSlide({ title: `Side ${number}`, root })
}

/** Trinn som bytter hvilket kort som er fremhevet, så hvert trinn endrer alle elementene. */
function withStates(slide: ContentSlide): ContentSlide {
  const targets = collectLeaves(slide.root).flatMap((leaf) => (leaf.content ? [leaf.content.id] : []))
  return {
    ...slide,
    presentationSteps: {
      steps: Array.from({ length: PERF_STATES - 1 }, (_, index) => ({
        id: `st-ytelse-${index + 1}`,
        actions: [{ kind: 'highlight' as const, targets: [targets[index % targets.length]], durationMs: 300 }],
      })),
    },
  }
}

export function buildPerfDeck(): Presentation {
  const base = createPresentation({ title: 'Ytelse' })
  const rest = Array.from({ length: PERF_PAGES - 1 }, (_, index) => {
    const number = index + 2
    if (number % 20 === 0) return createSection({ title: `Del ${number / 20}` })
    return number === PERF_STATES_PAGE ? withStates(contentSlide(number)) : contentSlide(number)
  })
  return { ...base, slides: [base.slides[0], ...rest], assets: [IMAGE] }
}
