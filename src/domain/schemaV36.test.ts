/**
 * Skjema v36: bildeplanen peker på innholdet i bildesonen og har faste id-er.
 */

import { describe, expect, it } from 'vitest'
import { createImage } from './content'
import { detachedPlannedImages, resolveImagePlan } from './imagePlan'
import { createLeaf, createSplit } from './layout'
import { migratePresentation } from './migrations'
import { createPresentation, createSlide } from './presentation'
import { presentationRevision } from './revision'
import { CURRENT_SCHEMA_VERSION } from './schema'
import type { ContentSlide, Presentation } from './types'

const TEXTS = { subject: 'Et motiv', composition: 'Midtstilt', requirements: '', avoid: '' }

/** Et v35-dokument med to bildesoner, en parkert og en oppføring uten sone. */
function v35() {
  const base = createPresentation({ title: 'v36' })
  const [left, right, parked] = [createLeaf(createImage()), createLeaf(createImage()), createLeaf(createImage())]
  const slide: ContentSlide = { ...createSlide(), root: createSplit('x', [1, 1], [left, right]) }
  const aside: ContentSlide = { ...createSlide(), root: parked }
  const old = {
    ...base,
    schemaVersion: 35,
    slides: [base.slides[0], slide],
    sandboxSlides: [aside],
    imagePlan: [
      { slideId: slide.id, nodeId: right.id, ...TEXTS, subject: 'Til høyre' },
      { slideId: aside.id, nodeId: parked.id, ...TEXTS, subject: 'Parkert' },
      { slideId: slide.id, nodeId: 'n_borte', ...TEXTS, subject: 'Uten sone' },
    ],
  }
  return { old: JSON.parse(JSON.stringify(old)) as unknown, slide, right }
}

function read(old: unknown): Presentation {
  const migrated = migratePresentation(old)
  if (!migrated.ok) throw new Error(migrated.error.message)
  return migrated.value
}

describe('skjema v36', () => {
  it('er gjeldende versjon', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(36)
  })

  it('knytter gamle oppføringer til innholdet, og beholder beskrivelsen når sonen er borte', () => {
    const { old, slide, right } = v35()
    const deck = read(old)
    expect(resolveImagePlan(deck).map(({ plan, slideId, nodeId }) => [plan.subject, slideId, nodeId])).toEqual([
      ['Til høyre', slide.id, right.id],
    ])
    expect(detachedPlannedImages(deck).map(({ plan, inSandbox }) => [plan.subject, inSandbox])).toEqual([
      ['Parkert', true],
      ['Uten sone', false],
    ])
    expect(deck.imagePlan?.some((entry) => 'slideId' in entry || 'nodeId' in entry)).toBe(false)
  })

  it('gir samme id-er og revisjon hver gang dokumentet leses', () => {
    const { old } = v35()
    expect(read(old).imagePlan).toEqual(read(old).imagePlan)
    expect(presentationRevision(read(old))).toBe(presentationRevision(read(old)))
  })
})
