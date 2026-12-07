import { describe, expect, it } from 'vitest'
import { containerWithDoc, createImage, createTitledCard, createVideo } from './content'
import { createLeaf, createSplit } from './layout'
import { createPresentation, createSlide } from './presentation'
import { paragraphDoc } from './richdoc'
import { contentAt } from './testDecks'
import { validatePresentation } from './schema'
import {
  presentationStepsRefusal,
  reconcilePresentationSteps,
  reconcileSlideSteps,
  remapPresentationSteps,
  storedPresentationSteps,
} from './stepIntegrity'
import { MAX_PRESENTATION_STEPS, eligibleElements, resolveStepTarget, stepStateAt, stepTargetKind } from './presentationSteps'
import {
  clearLayoutNode,
  deleteLayoutNode,
  duplicateSlide,
  moveSlideToSandbox,
  moveZoneContent,
  moveZoneContentToSandbox,
  restoreSandboxSlide,
  setContentKind,
} from './commands'
import type { ContentSlide, LayoutNode, Presentation, PresentationSteps, Slide, StepAction, StepInitialVisibility } from './types'

function unwrap<T>(result: { ok: boolean; value?: T; error?: unknown }): T {
  if (!result.ok || result.value === undefined) throw new Error(`Forventet ok, fikk ${JSON.stringify(result.error)}`)
  return result.value
}

/**
 * En slide med en gruppe (to kort over hverandre), et bilde, en video og en
 * tom sone ved siden av hverandre – alle måltypene og alle som ikke er mål.
 */
function fixture(steps?: (ids: Ids) => PresentationSteps) {
  const cardA = createTitledCard('Mål')
  const cardB = containerWithDoc(paragraphDoc('Metode'))
  const image = createImage()
  const video = createVideo()
  const group = createSplit('y', [1, 1], [createLeaf(cardA), createLeaf(cardB)])
  const empty = createLeaf()
  const root: LayoutNode = createSplit('x', [1, 1, 1, 1], [group, createLeaf(image), createLeaf(video), empty])
  const ids = { a: cardA.id, b: cardB.id, image: image.id, video: video.id, group: group.id, root: root.id, empty: empty.id }
  const base = createPresentation({ title: 'Trinn' })
  const slide: ContentSlide = { ...createSlide({ hasTitle: true, root }), ...(steps ? { presentationSteps: steps(ids) } : {}) }
  const other = createSlide({ hasTitle: true })
  const deck: Presentation = { ...base, slides: [base.slides[0], slide, other] }
  return { deck, ids, slideId: slide.id, otherId: other.id }
}
type Ids = ReturnType<typeof fixture>['ids']

/**
 * Grupper i grupper: outer(inner(A, B), C) ved siden av et bilde. Når C
 * slettes, kollapser outer og inner står igjen.
 */
function nestedFixture(steps?: (ids: NestedIds) => PresentationSteps) {
  const cardA = createTitledCard('A')
  const cardB = containerWithDoc(paragraphDoc('B'))
  const cardC = containerWithDoc(paragraphDoc('C'))
  const image = createImage()
  const inner = createSplit('x', [1, 1], [createLeaf(cardA), createLeaf(cardB)])
  const leafC = createLeaf(cardC)
  const outer = createSplit('y', [1, 1], [inner, leafC])
  const root: LayoutNode = createSplit('x', [1, 1], [outer, createLeaf(image)])
  const ids = { a: cardA.id, b: cardB.id, c: cardC.id, image: image.id, inner: inner.id, outer: outer.id, leafC: leafC.id }
  const base = createPresentation({ title: 'Trinn' })
  const slide: ContentSlide = { ...createSlide({ hasTitle: true, root }), ...(steps ? { presentationSteps: steps(ids) } : {}) }
  const deck: Presentation = { ...base, slides: [base.slides[0], slide] }
  return { deck, ids, slideId: slide.id }
}
type NestedIds = ReturnType<typeof nestedFixture>['ids']

/** Treet uten outer, inner og C: A, B og bildet side om side. */
function flattenedRoot(slide: ContentSlide, ids: NestedIds): LayoutNode {
  const leaves: LayoutNode[] = []
  const visit = (node: LayoutNode): void => {
    if (node.kind === 'leaf') {
      if (node.content && node.content.id !== ids.c) leaves.push(node)
    } else node.children.forEach(visit)
  }
  visit(slide.root)
  return createSplit('x', leaves.map(() => 1), leaves)
}

const reveal = (...targets: string[]): StepAction => ({ kind: 'reveal', targets })
const hide = (...targets: string[]): StepAction => ({ kind: 'hide', targets })
const highlight = (...targets: string[]): StepAction => ({ kind: 'highlight', targets })

function stepsOn(deck: Presentation, slideId: string): PresentationSteps | undefined {
  const slide = [...deck.slides, ...(deck.sandboxSlides ?? [])].find((each) => each.id === slideId) as ContentSlide
  return slide.presentationSteps
}

/** Det en commit-vei gjør: kommandoen, så én avstemming mot dokumentet før. */
function committed(before: Presentation, after: Presentation): Presentation {
  return reconcilePresentationSteps(before, after)
}

describe('mål for presentasjonstrinn', () => {
  it('er kort, tekst og bilder i lesefølge – aldri video, tom sone eller en endesones node-id', () => {
    const { deck, ids } = fixture()
    const slide = contentAt(deck, 1)
    expect(eligibleElements(slide)).toEqual([ids.a, ids.b, ids.image])
    expect(stepTargetKind(slide, ids.group)).toBe('group')
    expect(stepTargetKind(slide, ids.a)).toBe('element')
    expect(stepTargetKind(slide, ids.video)).toBeNull()
    expect(stepTargetKind(slide, ids.empty)).toBeNull()
  })

  it('løser en gruppe til elementene under den nå, uten video og tomme soner', () => {
    const { deck, ids } = fixture()
    const slide = contentAt(deck, 1)
    expect(resolveStepTarget(slide, ids.root)).toEqual([ids.a, ids.b, ids.image])
    expect(resolveStepTarget(slide, ids.group)).toEqual([ids.a, ids.b])
    expect(resolveStepTarget(slide, 'finnes-ikke')).toEqual([])
  })
})

describe('presentationStepsRefusal', () => {
  const { deck, ids } = fixture()
  const slide = contentAt(deck, 1)
  const check = (steps: PresentationSteps) => presentationStepsRefusal(slide, steps)?.message ?? null

  it('godtar en gyldig sekvens med samtidige handlinger og overlapp gjennom grupper', () => {
    expect(
      check({
        steps: [
          { id: 's1', actions: [reveal(ids.group, ids.image)] },
          { id: 's2', actions: [hide(ids.group), reveal(ids.a), highlight(ids.image)] },
          { id: 's3', actions: [{ kind: 'clear-highlight', durationMs: 0 }] },
        ],
        initialVisibility: { [ids.image]: 'visible' },
      }),
    ).toBeNull()
  })

  it.each([
    ['ingen trinn', { steps: [] }],
    ['et trinn uten handlinger', { steps: [{ id: 's', actions: [] }] }],
    ['to handlinger av samme type', { steps: [{ id: 's', actions: [reveal('A'), reveal('B')] }] }],
    ['fremhev og opphev i samme trinn', { steps: [{ id: 's', actions: [highlight('A'), { kind: 'clear-highlight' }] }] }],
    ['en handling uten mål', { steps: [{ id: 's', actions: [reveal()] }] }],
    ['samme mål to ganger', { steps: [{ id: 's', actions: [reveal('A', 'A')] }] }],
    ['samme mål-id både avdekket og skjult', { steps: [{ id: 's', actions: [reveal('A'), hide('A')] }] }],
    ['et mål som ikke finnes', { steps: [{ id: 's', actions: [reveal('ukjent')] }] }],
    ['en video som mål', { steps: [{ id: 's', actions: [reveal('VIDEO')] }] }],
    ['for lang varighet', { steps: [{ id: 's', actions: [{ ...reveal('A'), durationMs: 2001 }] }] }],
    ['brøkdels millisekunder', { steps: [{ id: 's', actions: [{ ...reveal('A'), durationMs: 10.5 }] }] }],
    ['nedtoning utenfor stigen', { steps: [{ id: 's', actions: [{ ...highlight('A'), dimOpacity: 0.33 }] }] }],
    ['nedtoning under grensen', { steps: [{ id: 's', actions: [{ ...highlight('A'), dimOpacity: 0.05 }] }] }],
    ['to trinn med samme id', { steps: [{ id: 's', actions: [reveal('A')] }, { id: 's', actions: [hide('A')] }] }],
    ['utgangstilstand for et ukjent mål', { steps: [{ id: 's', actions: [reveal('A')] }], initialVisibility: { ukjent: 'hidden' as const } }],
  ])('avviser %s', (_name, steps) => {
    const named = JSON.parse(JSON.stringify(steps).replaceAll('"A"', `"${ids.a}"`).replaceAll('"B"', `"${ids.b}"`).replaceAll('"VIDEO"', `"${ids.video}"`))
    expect(check(named as PresentationSteps)).not.toBeNull()
  })

  it(`avviser mer enn ${MAX_PRESENTATION_STEPS} trinn`, () => {
    const many = Array.from({ length: MAX_PRESENTATION_STEPS + 1 }, (_, index) => ({ id: `s${index}`, actions: [reveal(ids.a)] }))
    expect(check({ steps: many })).toMatch(/høyst/)
    expect(check({ steps: many.slice(0, MAX_PRESENTATION_STEPS) })).toBeNull()
  })

  it('peker på trinnet og handlingen som er feil', () => {
    const refusal = presentationStepsRefusal(slide, {
      steps: [
        { id: 's1', actions: [reveal(ids.a)] },
        { id: 's2', actions: [reveal(ids.b), hide('ukjent')] },
      ],
    })
    expect(refusal).toMatchObject({ stepIndex: 1, actionIndex: 1, targetId: 'ukjent' })
  })

  it('er den samme regelen valideringen ved innlasting bruker', () => {
    const { deck: bad } = fixture(() => ({ steps: [{ id: 's', actions: [reveal('ukjent')] }] }))
    const result = validatePresentation(bad)
    expect(result.ok).toBe(false)
    expect(result.issues[0].path).toBe('slides.1.presentationSteps.steps.0.actions.0')
  })
})

describe('storedPresentationSteps', () => {
  it('fjerner standardverdier og en tom sekvens', () => {
    expect(storedPresentationSteps({ steps: [] })).toBeUndefined()
    expect(
      storedPresentationSteps({
        steps: [
          {
            id: 's',
            actions: [
              { kind: 'reveal', targets: ['a'], durationMs: 150 },
              { kind: 'highlight', targets: ['b'], durationMs: 200, dimOpacity: 0.3 },
              { kind: 'hide', targets: ['c'], durationMs: 0 },
            ],
          },
        ],
        initialVisibility: {},
      }),
    ).toEqual({
      steps: [
        {
          id: 's',
          actions: [
            { kind: 'reveal', targets: ['a'] },
            { kind: 'highlight', targets: ['b'] },
            { kind: 'hide', targets: ['c'], durationMs: 0 },
          ],
        },
      ],
    })
  })
})

describe('reconcileSlideSteps', () => {
  it('lar en slide uten endring være det samme objektet, og er idempotent', () => {
    const { deck, ids } = fixture((ids) => ({ steps: [{ id: 's', actions: [reveal(ids.a)] }] }))
    const slide = contentAt(deck, 1)
    expect(reconcileSlideSteps(slide, slide)).toBe(slide)
    expect(reconcileSlideSteps(null, slide)).toBe(slide)
    const broken: ContentSlide = { ...slide, presentationSteps: { steps: [{ id: 's', actions: [reveal(ids.a, 'borte')] }] } }
    const once = reconcileSlideSteps(null, broken)
    expect(once.presentationSteps?.steps[0].actions).toEqual([reveal(ids.a)])
    expect(reconcileSlideSteps(null, once)).toBe(once)
  })

  it('fjerner mål, så handlinger, trinn og hele sekvensen når de blir tomme – men beholder «opphev fremheving»', () => {
    const { deck } = fixture((ids) => ({
      steps: [
        { id: 's1', actions: [reveal(ids.a), hide(ids.b)] },
        { id: 's2', actions: [highlight(ids.a)] },
        { id: 's3', actions: [{ kind: 'clear-highlight' }] },
      ],
      initialVisibility: { [ids.a]: 'visible', [ids.b]: 'hidden' },
    }))
    const slide = contentAt(deck, 1)
    const withoutA: ContentSlide = { ...slide, root: createSplit('x', [1, 1], [createLeaf(), (slide.root as { children: LayoutNode[] }).children[1]]) }
    const result = reconcileSlideSteps(slide, withoutA).presentationSteps
    expect(result).toEqual({ steps: [{ id: 's3', actions: [{ kind: 'clear-highlight' }] }] })

    const nothing: ContentSlide = { ...slide, presentationSteps: { steps: [{ id: 's', actions: [reveal('borte')] }], initialVisibility: { borte: 'hidden' } } }
    expect('presentationSteps' in reconcileSlideSteps(null, nothing)).toBe(false)
  })
})

describe('strukturendringer gjennom en commit-vei (§ 24.1 D)', () => {
  it('sletting av et element fjerner det fra trinnene', () => {
    const { deck, ids, slideId } = fixture((ids) => ({ steps: [{ id: 's', actions: [reveal(ids.image, ids.a)] }] }))
    const imageLeaf = (contentAt(deck, 1).root as { children: LayoutNode[] }).children[1]
    const after = committed(deck, unwrap(deleteLayoutNode(deck, { slideId, nodeId: imageLeaf.id, contentDisposition: 'delete' })).presentation)
    expect(stepsOn(after, slideId)?.steps[0].actions).toEqual([reveal(ids.a)])
  })

  it('tømming som parkerer innholdet i sandkassen, fjerner det fra trinnene', () => {
    const { deck, ids, slideId } = fixture((ids) => ({ steps: [{ id: 's', actions: [reveal(ids.image)] }, { id: 't', actions: [reveal(ids.a)] }] }))
    const imageLeaf = (contentAt(deck, 1).root as { children: LayoutNode[] }).children[1]
    const parked = committed(deck, unwrap(moveZoneContentToSandbox(deck, { slideId, nodeId: imageLeaf.id })).presentation)
    expect(stepsOn(parked, slideId)?.steps).toEqual([{ id: 't', actions: [reveal(ids.a)] }])
    const cleared = committed(deck, unwrap(clearLayoutNode(deck, { slideId, nodeId: imageLeaf.id })).presentation)
    expect(stepsOn(cleared, slideId)?.steps).toEqual([{ id: 't', actions: [reveal(ids.a)] }])
  })

  it('flytting innenfor sliden beholder målet, flytting til en annen slide fjerner det', () => {
    const { deck, ids, slideId, otherId } = fixture((ids) => ({ steps: [{ id: 's', actions: [reveal(ids.image)] }] }))
    const root = contentAt(deck, 1).root as { children: LayoutNode[] }
    const within = committed(deck, unwrap(moveZoneContent(deck, { slideId, fromNodeId: root.children[1].id, toNodeId: ids.empty })).presentation)
    expect(stepsOn(within, slideId)?.steps[0].actions).toEqual([reveal(ids.image)])

    const otherRoot = contentAt(deck, 2).root.id
    const away = committed(
      deck,
      unwrap(moveZoneContent(deck, { slideId, fromNodeId: root.children[1].id, toNodeId: otherRoot, toSlideId: otherId })).presentation,
    )
    expect(stepsOn(away, slideId)).toBeUndefined()
    expect(stepsOn(away, otherId)).toBeUndefined()
  })

  it('konvertering mellom elementtyper beholder målet, til video fjerner det', () => {
    const { deck, ids, slideId } = fixture((ids) => ({ steps: [{ id: 's', actions: [reveal(ids.b)] }] }))
    const leafB = ((contentAt(deck, 1).root as { children: LayoutNode[] }).children[0] as { children: LayoutNode[] }).children[1]
    const card = committed(deck, unwrap(setContentKind(deck, { slideId, nodeId: leafB.id, kind: 'untitled-card' })))
    expect(stepsOn(card, slideId)?.steps[0].actions).toEqual([reveal(ids.b)])
  })

  it('en gruppe som kollapser, erstattes av elementene den hadde, i lesefølge', () => {
    const { deck, ids, slideId } = fixture((ids) => ({
      steps: [{ id: 's', actions: [reveal(ids.group)] }],
      initialVisibility: { [ids.group]: 'visible' },
    }))
    // Det ene barnet i gruppen slettes: delingsnoden forsvinner, kortet A står igjen.
    const leafB = ((contentAt(deck, 1).root as { children: LayoutNode[] }).children[0] as { children: LayoutNode[] }).children[1]
    const after = committed(deck, unwrap(deleteLayoutNode(deck, { slideId, nodeId: leafB.id })).presentation)
    expect(stepTargetKind(contentAt(after, 1), ids.group)).toBeNull()
    expect(stepsOn(after, slideId)).toEqual({
      steps: [{ id: 's', actions: [reveal(ids.a)] }],
      initialVisibility: { [ids.a]: 'visible' },
    })
  })

  it('en forsvunnet gruppes overstyring overkjører aldri et elements egen', () => {
    const { deck, ids } = fixture((ids) => ({
      steps: [{ id: 's', actions: [reveal(ids.group)] }],
      initialVisibility: { [ids.group]: 'visible', [ids.a]: 'hidden' },
    }))
    const before = contentAt(deck, 1)
    const group = (before.root as { children: LayoutNode[] }).children[0] as { children: LayoutNode[] }
    const flattened: ContentSlide = { ...before, root: createSplit('x', [1, 1], [group.children[0], group.children[1]]) }
    expect(reconcileSlideSteps(before, flattened).presentationSteps?.initialVisibility).toEqual({ [ids.a]: 'hidden', [ids.b]: 'visible' })
  })

  it('uten «før» (innlasting) fjernes en forsvunnet gruppe i stedet', () => {
    const { deck, ids } = fixture((ids) => ({ steps: [{ id: 's', actions: [reveal(ids.group), hide(ids.image)] }] }))
    const slide = contentAt(deck, 1)
    const flattened: ContentSlide = { ...slide, root: createSplit('x', [1, 1], [createLeaf(createTitledCard('X')), (slide.root as { children: LayoutNode[] }).children[1]]) }
    expect(reconcileSlideSteps(null, flattened).presentationSteps?.steps[0].actions).toEqual([hide(ids.image)])
  })

  it('samme id i både avdekk og skjul etter erstatning havner der målet var nærmest', () => {
    // Avdekk gruppen, skjul kortet A direkte: lovlig (ulike mål). Gruppen
    // forsvinner og erstattes av A og B; A står nærmest i «skjul».
    const { deck, ids } = fixture((ids) => ({ steps: [{ id: 's', actions: [reveal(ids.group), hide(ids.a)] }] }))
    const before = contentAt(deck, 1)
    const group = (before.root as { children: LayoutNode[] }).children[0] as { children: LayoutNode[] }
    const regrouped: ContentSlide = {
      ...before,
      root: createSplit('x', [1, 1, 1], [group.children[0], group.children[1], (before.root as { children: LayoutNode[] }).children[1]]),
    }
    expect(reconcileSlideSteps(before, regrouped).presentationSteps?.steps[0].actions).toEqual([reveal(ids.b), hide(ids.a)])
  })

  it('en gruppe som forsvinner, erstattes av en undergruppe som står igjen – ikke av elementene', () => {
    // outer(inner(A, B), C) med utgangstilstand {outer: skjult, inner: synlig}:
    // A og B er synlige. Slettes C, forsvinner outer; inner står igjen og har
    // sin egen overstyring, så A og B forblir synlige.
    const { deck, ids, slideId } = nestedFixture((ids) => ({
      steps: [{ id: 's', actions: [{ kind: 'clear-highlight' }] }],
      initialVisibility: { [ids.outer]: 'hidden', [ids.inner]: 'visible' },
    }))
    const after = committed(deck, unwrap(deleteLayoutNode(deck, { slideId, nodeId: ids.leafC })).presentation)
    expect(stepsOn(after, slideId)?.initialVisibility).toEqual({ [ids.inner]: 'visible' })
    const state = stepStateAt(contentAt(after, 1), 0)
    expect([state.get(ids.a)?.visible, state.get(ids.b)?.visible]).toEqual([true, true])
  })

  it('samtidige «skjul» på en forsvunnet gruppe og «avdekk» på undergruppen: nærmeste vinner fortsatt', () => {
    const { deck, ids, slideId } = nestedFixture((ids) => ({
      steps: [{ id: 's', actions: [reveal(ids.inner), hide(ids.outer)] }],
    }))
    const after = committed(deck, unwrap(deleteLayoutNode(deck, { slideId, nodeId: ids.leafC })).presentation)
    expect(stepsOn(after, slideId)?.steps[0].actions).toEqual([reveal(ids.inner)])
  })

  it('flere forsvunne grupper over hverandre: den nærmeste overstyringen gjelder', () => {
    const { deck, ids } = nestedFixture((ids) => ({
      steps: [{ id: 's', actions: [hide(ids.outer), reveal(ids.inner)] }],
      initialVisibility: { [ids.outer]: 'hidden', [ids.inner]: 'visible' },
    }))
    const before = contentAt(deck, 1)
    const after: ContentSlide = { ...before, root: flattenedRoot(before, ids) }
    expect(reconcileSlideSteps(before, after).presentationSteps).toEqual({
      steps: [{ id: 's', actions: [reveal(ids.a, ids.b)] }],
      initialVisibility: { [ids.a]: 'visible', [ids.b]: 'visible' },
    })
  })

  it('elementene som står igjen, har samme synlighet i hvert trinn når grupper forsvinner (alle kombinasjoner)', () => {
    const choices = [undefined, 'hidden', 'visible'] as const
    const steps = (ids: NestedIds): StepAction[][] => [
      [reveal(ids.outer)],
      [hide(ids.outer)],
      [reveal(ids.inner)],
      [hide(ids.inner)],
      [reveal(ids.inner), hide(ids.outer)],
      [reveal(ids.outer), hide(ids.inner)],
      [reveal(ids.outer), hide(ids.a)],
      [hide(ids.outer), reveal(ids.a)],
      [highlight(ids.outer)],
      [{ kind: 'clear-highlight' }],
    ]
    const changes: Array<(deck: Presentation, slideId: string, ids: NestedIds) => Presentation> = [
      // Kommandoen: C slettes, outer kollapser, inner står igjen.
      (deck, slideId, ids) => unwrap(deleteLayoutNode(deck, { slideId, nodeId: ids.leafC })).presentation,
      // Både outer og inner forsvinner; A og B står igjen.
      (deck, _slideId, ids) => {
        const before = contentAt(deck, 1)
        const flattened: ContentSlide = { ...before, root: flattenedRoot(before, ids) }
        return { ...deck, slides: [deck.slides[0], flattened] }
      },
    ]
    let cases = 0
    for (const change of changes) {
      for (const outer of choices) for (const inner of choices) for (const a of choices) {
        const count = steps(nestedFixture().ids).length
        for (let first = 0; first < count; first += 1) for (let second = 0; second < count; second += 1) {
          const { deck, ids, slideId } = nestedFixture((ids) => {
            const initialVisibility: Record<string, StepInitialVisibility> = {}
            for (const [target, value] of [[ids.outer, outer], [ids.inner, inner], [ids.a, a]] as const) {
              if (value) initialVisibility[target] = value
            }
            const list = steps(ids)
            return {
              steps: [{ id: 's1', actions: list[first] }, { id: 's2', actions: list[second] }],
              ...(Object.keys(initialVisibility).length > 0 ? { initialVisibility } : {}),
            }
          })
          const after = committed(deck, change(deck, slideId, ids))
          for (const step of [0, 1, 2]) {
            const was = stepStateAt(contentAt(deck, 1), step)
            const is = stepStateAt(contentAt(after, 1), step)
            for (const element of [ids.a, ids.b, ids.image]) {
              expect(is.get(element)?.visible, `${outer}/${inner}/${a}, trinn ${first}+${second}, i trinn ${step}`).toBe(
                was.get(element)?.visible,
              )
            }
          }
          cases += 1
        }
      }
    }
    expect(cases).toBe(2 * 27 * 100)
  })

  it('en hel slide i sandkassen beholder trinnene og får dem tilbake', () => {
    const { deck, ids, slideId } = fixture((ids) => ({ steps: [{ id: 's', actions: [reveal(ids.a)] }] }))
    const parked = committed(deck, unwrap(moveSlideToSandbox(deck, slideId)))
    expect(stepsOn(parked, slideId)).toEqual({ steps: [{ id: 's', actions: [reveal(ids.a)] }] })
    const back = committed(parked, unwrap(restoreSandboxSlide(parked, { slideId, index: 1 })))
    expect(stepsOn(back, slideId)).toEqual({ steps: [{ id: 's', actions: [reveal(ids.a)] }] })
  })

  it('duplisering av en hel slide gir trinn som peker på kopiens elementer, med nye trinn-id-er', () => {
    const { deck, ids, slideId } = fixture((ids) => ({
      steps: [{ id: 's', actions: [reveal(ids.group), highlight(ids.image)] }],
      initialVisibility: { [ids.image]: 'visible' },
    }))
    const doubled = committed(deck, unwrap(duplicateSlide(deck, slideId)))
    const copy = doubled.slides[2] as ContentSlide
    const original = contentAt(doubled, 1)
    expect(original.presentationSteps).toEqual(contentAt(deck, 1).presentationSteps)
    const copyIds = eligibleElements(copy)
    const copyGroup = (copy.root as { children: LayoutNode[] }).children[0].id
    expect(copy.presentationSteps?.steps[0].id).not.toBe('s')
    expect(copy.presentationSteps?.steps[0].actions).toEqual([reveal(copyGroup), highlight(copyIds[2])])
    expect(copy.presentationSteps?.initialVisibility).toEqual({ [copyIds[2]]: 'visible' })
    for (const id of [...eligibleElements(original), ids.group]) {
      expect(JSON.stringify(copy.presentationSteps)).not.toContain(id)
    }
  })

  it('duplisering beholder slidens overgang', () => {
    const { deck, slideId } = fixture()
    const withTransition = { ...deck, slides: deck.slides.map((slide): Slide => (slide.id === slideId ? { ...slide, transition: { kind: 'crossfade' } } : slide)) } as unknown as Presentation
    const doubled = unwrap(duplicateSlide(withTransition, slideId))
    expect(doubled.slides[2].transition).toEqual({ kind: 'crossfade' })
  })
})

describe('remapPresentationSteps', () => {
  it('oversetter mål og overstyringer og lar ukjente stå til avstemmingen', () => {
    const remapped = remapPresentationSteps(
      { steps: [{ id: 's', actions: [reveal('a', 'x'), { kind: 'clear-highlight' }] }], initialVisibility: { a: 'hidden' } },
      new Map([['a', 'A']]),
    )
    expect(remapped.steps[0].actions).toEqual([reveal('A', 'x'), { kind: 'clear-highlight' }])
    expect(remapped.initialVisibility).toEqual({ A: 'hidden' })
  })
})
