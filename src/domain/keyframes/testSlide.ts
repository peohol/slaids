/**
 * Den ene sliden testene for nøkkelbilder deler: en tittel, et kort til venstre
 * og en gruppe med to kort til høyre, i standardtemaet.
 *
 * Kortene er 728 px brede på hver side av en luft på 48, i en sone fra 163 til
 * 842. Skyggen går 16 px ut på sidene, 11 opp og 21 ned.
 */

import { createTitledCard } from '../content'
import { createLeaf, createSplit } from '../layout'
import { createPresentation, createSlide } from '../presentation'
import { titleDoc } from '../richdoc'
import type { ContentSlide, Presentation, SplitNode } from '../types'
import type { LegacySteps } from './legacySteps'
import type { Keyframe } from './types'

export function keyframeTestDeck(keyframes?: Keyframe[]) {
  const a = createTitledCard('A')
  const b = createTitledCard('B')
  const c = createTitledCard('C')
  const leafA = createLeaf(a)
  const leafB = createLeaf(b)
  const leafC = createLeaf(c)
  const group: SplitNode = createSplit('y', [1, 1], [leafB, leafC])
  const root = createSplit('x', [1, 1], [leafA, group])
  const slide: ContentSlide = {
    ...createSlide({ hasTitle: true, root }),
    title: titleDoc('Overskrift'),
    ...(keyframes ? { keyframes } : {}),
  }
  const base = createPresentation({ title: 'Nøkkelbilder' })
  const deck: Presentation = { ...base, slides: [base.slides[0], slide] }
  return { deck, slide, a, b, c, leafA, leafB, leafC, group, root }
}

/** Den andre sliden i `deck`, som er den testene endrer. */
export function testSlideOf(deck: Presentation | null): ContentSlide {
  return deck!.slides[1] as ContentSlide
}

/** Sliden slik den lå lagret før v33, med ett presentasjonstrinn som avdekker elementet. */
export function withLegacySteps(slide: ContentSlide, elementId: string) {
  const presentationSteps: LegacySteps = { steps: [{ id: 's1', actions: [{ kind: 'reveal', targets: [elementId] }] }] }
  return { ...slide, presentationSteps }
}
