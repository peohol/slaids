/**
 * Skjema v37: arbeidsinstruksen «Sett inn bilde N her» er borte fra bildesonene.
 */

import { describe, expect, it } from 'vitest'
import { createImage, createTitledImageCard, imagePanelOf, withImagePanel } from './content'
import { collectContent, createLeaf, createSplit } from './layout'
import { migratePresentation } from './migrations'
import { createPresentation, createSlide } from './presentation'
import { docToPlainText, titleDoc } from './richdoc'
import { CURRENT_SCHEMA_VERSION } from './schema'
import type { ContentSlide, ZoneContent } from './types'

function captioned(content: ZoneContent, text: string): ZoneContent {
  const panel = imagePanelOf(content)
  if (!panel) throw new Error('Ikke et bilde')
  return withImagePanel(content, { ...panel, caption: { doc: titleDoc(text), position: 'bottom', color: null } })
}

const slideWith = (...contents: ZoneContent[]): ContentSlide => ({
  ...createSlide(),
  root: createSplit('x', contents.map(() => 1), contents.map((content) => createLeaf(content))),
})

const captionsOf = (slide: ContentSlide) =>
  collectContent(slide.root).map((content) => {
    const caption = imagePanelOf(content)?.caption
    return caption ? docToPlainText(caption.doc) : null
  })

describe('skjema v37', () => {
  it('er gjeldende versjon', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(37)
  })

  it('fjerner bare bildetekster som er instruksen og ingenting mer, også i sandkassen', () => {
    const base = createPresentation({ title: 'v37' })
    const old = {
      ...base,
      schemaVersion: 36,
      slides: [
        base.slides[0],
        slideWith(
          captioned(createImage(), 'Sett inn bilde 1 her'),
          captioned(createTitledImageCard(), 'Sett inn bilde 12 her'),
          captioned(createImage(), '  sett inn BILDE 2 her '),
          captioned(createImage(), 'Sett inn bilde 1 her, gjerne i farger'),
          captioned(createImage(), 'Lucy, 3,2 millioner år'),
        ),
      ],
      sandboxSlides: [slideWith(captioned(createImage(), 'Sett inn bilde 3 her'), createImage())],
    }
    const read = migratePresentation(JSON.parse(JSON.stringify(old)))
    if (!read.ok) throw new Error(read.error.message)
    expect(captionsOf(read.value.slides[1] as ContentSlide)).toEqual([
      null,
      null,
      null,
      'Sett inn bilde 1 her, gjerne i farger',
      'Lucy, 3,2 millioner år',
    ])
    expect(read.value.sandboxSlides?.map(captionsOf)).toEqual([[null, null]])
  })
})
