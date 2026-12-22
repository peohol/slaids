/**
 * Nøkkelbilder gjennom Agent Core (§ 24.2 M).
 *
 * Lesingen prøves mot fasiten i `e2e/keyframesDeck.ts`, som er regnet for hånd.
 * Skrivingen prøves mot dokumentet editorens kommandoer gir.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { EXPECTED_KEYFRAMES, KEYFRAMES_DECK_PAGES, buildKeyframesDeck, type ExpectedElement, type KeyframedPage } from '../../e2e/keyframesDeck'
import { applyKeyframePreset, revealOneByOne } from '../domain/commands'
import type { KeyframedSlide } from '../domain/keyframes/elements'
import { TITLE_NODE_ID } from '../domain/geometry'
import { motionPlan } from '../domain/keyframes/motion'
import { BUILT_IN_KEYFRAME_PRESETS } from '../domain/keyframes/presets'
import { slidePoseAt } from '../domain/keyframes/pose'
import { keyframeTestDeck, testSlideOf } from '../domain/keyframes/testSlide'
import type { Keyframe } from '../domain/keyframes/types'
import type { Result } from '../domain/result'
import type { Presentation } from '../domain/types'
import { agentImage } from './image'
import type { ContentSlideInspection, PresentationView, SectionSlideInspection } from './operations/deck'
import {
  editKeyframesOperation,
  keyframeOperations,
  manageKeyframePresetsOperation,
  setKeyframesOperation,
  type KeyframePresetsWritten,
  type KeyframesWritten,
} from './operations/keyframes'
import type { SlidePreviewView } from './operations/preview'
import type { ValidationReport } from './operations/validation'
import type { SlidePreviewRequest } from './preview'
import { describeOperation, executeOperation, findOperation, unknownOperationError } from './registry'
import { agentOperation, agentRefusal, closeTestDatabases, storedPresentation, testAgentContext } from './testDeck'
import type { AgentContext, AgentError, AnyAgentOperation } from './types'

afterEach(closeTestDatabases)

type Inspection = ContentSlideInspection | SectionSlideInspection

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.value
}

const asJson = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

async function run<T>(context: AgentContext, operation: AnyAgentOperation, input: unknown): Promise<T> {
  const result = await executeOperation(context, operation, input)
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.value as T
}

async function refused(context: AgentContext, operation: AnyAgentOperation, input: unknown): Promise<AgentError> {
  const result = await executeOperation(context, operation, input)
  if (result.ok) throw new Error('Forventet en avvisning.')
  return result.error
}

/** Testsliden lagret: en tittel, kortet A og en gruppe med kortene B og C. */
async function savedTestDeck(keyframes?: Keyframe[], extra: Partial<AgentContext> = {}) {
  const context = testAgentContext(extra)
  const made = keyframeTestDeck(keyframes)
  await context.repository.savePresentation(made.deck)
  const base = { presentationId: made.deck.id, slideId: made.slide.id }
  return {
    ...made,
    context,
    base,
    edit: (...actions: unknown[]) => run<KeyframesWritten>(context, editKeyframesOperation, { ...base, actions }),
    editRefused: (...actions: unknown[]) => refused(context, editKeyframesOperation, { ...base, actions }),
    inspect: (keyframe?: string | number) => agentOperation<ContentSlideInspection>(context, 'inspect_slide', { ...base, ...(keyframe === undefined ? {} : { keyframe }) }),
    stored: async () => testSlideOf(await storedPresentation(context, made.deck.id)).keyframes,
  }
}

const PAGES = Object.keys(EXPECTED_KEYFRAMES) as KeyframedPage[]

describe('lesing av testpresentasjonen', () => {
  it('inspect_slide gir tilstanden i fasiten for hvert nøkkelbilde, etter id og etter nummer', async () => {
    const context = testAgentContext()
    const built = buildKeyframesDeck()
    await context.repository.savePresentation(built.deck)
    for (const page of PAGES) {
      const slideId = built.slideIds[page]
      const names = Object.entries(built.elements[page])
      for (const [index, row] of EXPECTED_KEYFRAMES[page].entries()) {
        const where = `${page}, nøkkelbilde ${index + 1}`
        const read = (keyframe: string | number) => agentOperation<Inspection>(context, 'inspect_slide', { presentationId: built.deck.id, slideId, keyframe })
        const inspected = await read(`kf-${page}-${index + 1}`)
        expect(inspected.keyframeCount, where).toBe(EXPECTED_KEYFRAMES[page].length)
        expect(inspected.keyframeState, where).toMatchObject({ keyframeId: `kf-${page}-${index + 1}`, number: index + 1 })
        const drawn = new Map(inspected.keyframeState!.elements.map((element) => [element.elementId, element]))
        expect(drawn.size, where).toBe(names.length)
        for (const [name, id] of names) {
          const want: ExpectedElement = (row as Record<string, ExpectedElement>)[name] ?? {}
          expect(drawn.get(id), `${where}, ${name}`).toMatchObject({
            opacity: want.opacity ?? 1,
            x: want.x ?? 0,
            y: want.y ?? 0,
            hidden: want.hidden ?? false,
            ...(want.align ? { align: want.align } : {}),
            ...(want.panel ? { panel: want.panel } : {}),
            ...(want.written === false ? { written: false } : {}),
          })
        }
        if (page === 'reference') expect((await read(index + 1)).keyframeState, where).toEqual(inspected.keyframeState)
      }
    }
  })

  it('det inspect_slide viser, kan sendes rett tilbake til set_keyframes og gir samme dokument', async () => {
    const context = testAgentContext()
    const { deck, slideIds } = buildKeyframesDeck()
    await context.repository.savePresentation(deck)
    const read = new Map<KeyframedPage, Inspection['keyframes']>()
    for (const page of PAGES) {
      const base = { presentationId: deck.id, slideId: slideIds[page] }
      read.set(page, (await agentOperation<Inspection>(context, 'inspect_slide', base)).keyframes)
      await run(context, setKeyframesOperation, { ...base, keyframes: [] })
    }
    const slideOn = (stored: Presentation, page: KeyframedPage) => stored.slides[KEYFRAMES_DECK_PAGES[page] - 1] as KeyframedSlide
    const empty = await storedPresentation(context, deck.id)
    for (const page of PAGES) expect(slideOn(empty, page), page).not.toHaveProperty('keyframes')

    for (const page of PAGES) {
      const keyframes = read.get(page)!.map(({ keyframeId, entry, elements }) => ({ keyframeId, entry, elements }))
      const written = await run<KeyframesWritten>(context, setKeyframesOperation, { presentationId: deck.id, slideId: slideIds[page], keyframes })
      expect(written.keyframes, page).toEqual(read.get(page))
      expect(written.warnings, page).toEqual([])
    }
    expect(asJson((await storedPresentation(context, deck.id)).slides)).toEqual(asJson(deck.slides))
  })
})

describe('inspect_slide og get_presentation', () => {
  it('viser hierarkiet, og hvilket element hver sone er, før det finnes nøkkelbilder', async () => {
    const { a, b, c, group, root, leafA, inspect } = await savedTestDeck()
    const inspected = await inspect()
    expect(inspected.keyframes).toEqual([])
    expect(inspected.keyframeCount).toBe(0)
    expect(inspected.keyframeState).toBeUndefined()
    const byId = new Map(inspected.elements.map((element) => [element.elementId, element]))
    expect(byId.get('__title__')).toEqual({
      elementId: '__title__',
      name: 'Slidetittel',
      kind: 'title',
      elementClass: 'title',
      parentId: null,
      // Standardtemaet midtstiller slidetitlene.
      align: 'center',
    })
    expect(byId.get('__title__#text')).toMatchObject({ elementClass: 'text', sameAs: '__title__' })
    expect(byId.get(b.id)).toMatchObject({ name: 'B', elementClass: 'object', parentId: group.id })
    expect(byId.get(`${c.id}#title`)).toMatchObject({ elementClass: 'card-title', parentId: c.id })
    const zones = new Map(inspected.zones.map((zone) => [zone.nodeId, zone.elementId]))
    expect(zones.get(leafA.id)).toBe(a.id)
    expect(zones.get(group.id)).toBe(group.id)
    expect(zones.get(root.id)).toBe(root.id)
  })

  it('fyller ut overgangen, beskriver hvert nøkkelbilde og lagrer bare avvik', async () => {
    const { a, edit, inspect } = await savedTestDeck([
      { id: 'k1' },
      { id: 'k2', entry: { start: 'auto', waitMs: 500, durationMs: 800, easing: 'spring' } },
    ])
    await edit({ kind: 'set-values', keyframe: 1, elements: { [a.id]: { opacity: 0, x: 0 } } })
    expect((await inspect()).keyframes).toEqual([
      {
        keyframeId: 'k1',
        number: 1,
        description: 'Utgangstilstand: «A» er skjult',
        entry: { start: 'click', durationMs: 300, easing: 'ease-in-out' },
        elements: { [a.id]: { opacity: 0 } },
      },
      {
        keyframeId: 'k2',
        number: 2,
        description: 'Vis «A»',
        entry: { start: 'auto', waitMs: 500, durationMs: 800, easing: 'spring' },
        elements: {},
      },
    ])
  })

  it('get_presentation teller nøkkelbilder og viser presentasjonens egne hurtiginnstillinger', async () => {
    const context = testAgentContext()
    const { deck } = buildKeyframesDeck()
    const preset = { id: 'kp1', name: 'Svak', elementClass: 'object' as const, values: { opacity: 0.35 } }
    await context.repository.savePresentation({ ...deck, keyframePresets: [preset] })
    const view = await agentOperation<PresentationView>(context, 'get_presentation', { presentationId: deck.id })
    expect(view.keyframePresets).toEqual([{ presetId: 'kp1', name: 'Svak', elementClass: 'object', values: { opacity: 0.35 } }])
    expect(view.slides.map((slide) => ('keyframeCount' in slide ? slide.keyframeCount : null))).toEqual([3, 7, 5, 4, 7, 5, 6, 5, 3, 3, 0])
  })

  it('sier fra om et nøkkelbilde som ikke finnes, med hvor mange det er', async () => {
    const { context, base, deck } = await savedTestDeck([{ id: 'k1' }, { id: 'k2' }])
    for (const keyframe of [3, 'borte']) {
      const error = await agentRefusal(context, 'inspect_slide', { ...base, keyframe })
      expect(error).toMatchObject({ code: 'KEYFRAME_NOT_FOUND', details: { keyframe, keyframeCount: 2 } })
    }
    expect((await agentRefusal(context, 'inspect_slide', { ...base, keyframe: 0 })).code).toBe('INVALID_INPUT')
    const front = await agentRefusal(context, 'inspect_slide', { ...base, slideId: deck.slides[0].id, keyframe: 1 })
    expect(front).toMatchObject({ code: 'KEYFRAME_NOT_FOUND', details: { keyframeCount: 0 } })
  })
})

describe('edit_keyframes', () => {
  it('bygger en sekvens med hurtigkommandoer alene, også på en slide uten nøkkelbilder', async () => {
    const { a, b, c, edit } = await savedTestDeck()
    const written = await edit(
      { kind: 'reveal', elementIds: [a.id] },
      { kind: 'reveal', elementIds: [b.id, c.id] },
      { kind: 'highlight', elementIds: [b.id] },
      { kind: 'clear-highlight' },
      { kind: 'hide', elementIds: [a.id] },
    )
    expect(written.keyframes.map((keyframe) => keyframe.description)).toEqual([
      'Utgangstilstand: «A», «B» og «C» er skjult',
      'Vis «A»',
      'Vis «B» og «C»',
      'Sett «A» og «C» til 30 %',
      'Sett «A» og «C» til 100 %',
      'Skjul «A»',
    ])
    expect(written.warnings).toEqual([])
  })

  it('avdekker alt innhold ett og ett, som editorens kommando', async () => {
    const { deck, slide, edit, stored } = await savedTestDeck()
    await edit({ kind: 'reveal-one-by-one' })
    const direct = testSlideOf(unwrap(revealOneByOne(deck, { slideId: slide.id }))).keyframes!
    expect((await stored())!.map(({ elements }) => elements)).toEqual(direct.map(({ elements }) => elements))
  })

  it('oppretter, dupliserer, flytter og sletter, der et nummer gjelder sekvensen slik den er blitt', async () => {
    const { a, edit, stored } = await savedTestDeck([{ id: 'k1' }])
    await edit(
      { kind: 'insert' },
      { kind: 'set-values', keyframe: 2, elements: { [a.id]: { opacity: 0.5 } } },
      { kind: 'set-entry', keyframe: 2, durationMs: 900 },
      { kind: 'duplicate', keyframe: 2 },
      { kind: 'insert', after: null },
      { kind: 'move', keyframe: 4, to: 1 },
      { kind: 'delete', keyframe: 'k1' },
    )
    const half = { entry: { durationMs: 900 }, elements: { [a.id]: { opacity: 0.5 } } }
    expect((await stored())!.map(({ id: _id, ...rest }) => rest)).toEqual([half, {}, half])
  })

  it('endrer bare det som er oppgitt, i nøkkelbildene scope sier', async () => {
    const { a, context, base, edit, stored } = await savedTestDeck([{ id: 'k1' }, { id: 'k2' }, { id: 'k3' }])
    await edit(
      { kind: 'set-values', keyframe: 'k1', elements: { [a.id]: { opacity: 0.5, x: 'left' } }, scope: 'all' },
      { kind: 'set-values', keyframe: 'k2', elements: { [a.id]: { opacity: null } }, scope: 'following' },
      { kind: 'set-motion', keyframe: 'k2', elementIds: [a.id], motion: { durationMs: 800, delayMs: 100 } },
      { kind: 'set-motion', keyframe: 'k2', elementIds: [a.id], motion: { delayMs: null } },
      { kind: 'set-entry', keyframe: 'k3', start: 'auto', waitMs: 400, easing: 'linear' },
    )
    expect(await stored()).toEqual([
      { id: 'k1', elements: { [a.id]: { opacity: 0.5, x: 'left' } } },
      { id: 'k2', elements: { [a.id]: { x: 'left', motion: { durationMs: 800 } } } },
      { id: 'k3', entry: { start: 'auto', waitMs: 400, easing: 'linear' }, elements: { [a.id]: { x: 'left' } } },
    ])
    await edit({ kind: 'set-entry', keyframe: 'k3', start: 'click', easing: null })
    expect((await stored())![2]).toEqual({ id: 'k3', elements: { [a.id]: { x: 'left' } } })
    const before = await storedPresentation(context, base.presentationId)
    // Ingenting å endre: dokumentet lagres ikke på nytt.
    await edit({ kind: 'set-entry', keyframe: 'k3', start: 'click' })
    expect(await storedPresentation(context, base.presentationId)).toEqual(before)
  })

  it('bruker innebygde og egne hurtiginnstillinger som editoren', async () => {
    const { a, b, deck, slide, context, base, edit, stored } = await savedTestDeck([{ id: 'k1' }])
    const { keyframePresets } = await run<KeyframePresetsWritten>(context, manageKeyframePresetsOperation, {
      presentationId: base.presentationId,
      actions: [{ kind: 'create', name: 'Halv', elementClass: 'object', values: { opacity: 0.5 } }],
    })
    await edit(
      { kind: 'apply-preset', keyframe: 1, elementIds: [a.id], presetId: 'builtin:object:for-landing' },
      { kind: 'apply-preset', keyframe: 1, elementIds: [b.id], presetId: keyframePresets[0].presetId },
    )
    const direct = unwrap(applyKeyframePreset(deck, { slideId: slide.id, keyframeId: 'k1', elementIds: [a.id], presetId: 'builtin:object:for-landing' }))
    expect(await stored()).toEqual([{ id: 'k1', elements: { ...testSlideOf(direct).keyframes![0].elements, [b.id]: { opacity: 0.5 } } }])
    expect((await stored())![0].elements![a.id]).toEqual({ opacity: 0, y: -30 })
  })

  it('lagrer ingenting når én handling avvises, og sier hvilken', async () => {
    const { a, editRefused, stored } = await savedTestDeck([{ id: 'k1' }])
    const ok = { kind: 'reveal', elementIds: [a.id] }
    expect(await editRefused(ok, { kind: 'delete', keyframe: 9 })).toMatchObject({
      code: 'KEYFRAME_NOT_FOUND',
      details: { actionIndex: 1, keyframeCount: 2 },
    })
    expect(await editRefused(ok, { kind: 'hide', elementIds: ['borte'] })).toMatchObject({
      code: 'INVALID_KEYFRAMES',
      details: { actionIndex: 1, elementId: 'borte' },
    })
    expect(await editRefused({ kind: 'set-values', keyframe: 1, elements: { [a.id]: { written: false } } })).toMatchObject({
      code: 'INVALID_KEYFRAMES',
      details: { actionIndex: 0, elementId: a.id },
    })
    expect(await editRefused({ kind: 'set-entry', keyframe: 1, waitMs: 100 })).toMatchObject({ code: 'INVALID_KEYFRAMES' })
    expect(await editRefused({ kind: 'move', keyframe: 1, to: 2 })).toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(await editRefused({ kind: 'apply-preset', keyframe: 1, elementIds: [a.id], presetId: 'borte' })).toMatchObject({ code: 'KEYFRAME_PRESET_NOT_FOUND' })
    expect(await stored()).toEqual([{ id: 'k1' }])
  })

  it('skriver en verdi på elementet som bærer den når to er samme objekt, så den aldri ganges med seg selv', async () => {
    const { b, edit, editRefused, stored, base, context } = await savedTestDeck([{ id: 'k1' }])
    // Tittelteksten er samme objekt som tittelen i standardtemaet. Tittelen har ikke skriving, så den blir på teksten.
    await edit({ kind: 'set-values', keyframe: 1, elements: { '__title__#text': { opacity: 0.5, written: false }, [b.id]: { opacity: 0.2 } } })
    const placed = { '__title__': { opacity: 0.5 }, '__title__#text': { written: false }, [b.id]: { opacity: 0.2 } }
    expect((await stored())![0].elements).toEqual(placed)
    const twice = { '__title__': { opacity: 0.5 }, '__title__#text': { opacity: 0.4 } }
    expect(await editRefused({ kind: 'set-values', keyframe: 1, elements: twice })).toMatchObject({
      code: 'INVALID_KEYFRAMES',
      details: { elementId: '__title__#text', ownerId: '__title__', actionIndex: 0 },
    })
    expect(await refused(context, setKeyframesOperation, { ...base, keyframes: [{}, { elements: twice }] })).toMatchObject({
      code: 'INVALID_KEYFRAMES',
      details: { elementId: '__title__#text', ownerId: '__title__', keyframeIndex: 1 },
    })
    // Den samme verdien to ganger er én verdi, og egen timing følger den.
    await run(context, setKeyframesOperation, {
      ...base,
      keyframes: [
        { elements: { '__title__': { opacity: 0.5 }, '__title__#text': { opacity: 0.5 } } },
        { elements: { '__title__#text': { x: 40, motion: { durationMs: 900 } } } },
      ],
    })
    expect((await stored())!.map(({ elements }) => elements)).toEqual([
      { '__title__': { opacity: 0.5 } },
      { '__title__': { x: 40, motion: { durationMs: 900 } }, '__title__#text': { motion: { durationMs: 900 } } },
    ])
  })
})

describe('egen timing på et element som er samme objekt som et annet', () => {
  const text = `${TITLE_NODE_ID}#text`

  it('styrer bevegelsen verdien har, og nullstilles for hele nivået', async () => {
    const { edit, editRefused, context, base } = await savedTestDeck([{ id: 'k1' }, { id: 'k2' }])
    const moves = async () => {
      const shown = testSlideOf(await storedPresentation(context, base.presentationId))
      return motionPlan(shown, 0, 1).tracks.map(({ elementId, property, durationMs }) => ({ elementId, property, durationMs }))
    }
    await edit({ kind: 'set-values', keyframe: 1, elements: { [text]: { opacity: 0 } } })
    expect(await moves()).toEqual([{ elementId: TITLE_NODE_ID, property: 'opacity', durationMs: 300 }])
    await edit({ kind: 'set-motion', keyframe: 2, elementIds: [text], motion: { durationMs: 2000 } })
    expect(await moves()).toEqual([{ elementId: TITLE_NODE_ID, property: 'opacity', durationMs: 2000 }])
    await edit({ kind: 'set-motion', keyframe: 2, elementIds: [text], motion: null })
    expect(await moves()).toEqual([{ elementId: TITLE_NODE_ID, property: 'opacity', durationMs: 300 }])
    expect(await editRefused({ kind: 'set-motion', keyframe: 2, elementIds: ['ukjent'], motion: { durationMs: 2000 } })).toMatchObject({
      details: { elementId: 'ukjent', actionIndex: 0 },
    })
  })

  it('gjelder også når den er satt i et annet nøkkelbilde enn verdien, med set_keyframes', async () => {
    const { context, base, stored } = await savedTestDeck([{ id: 'k1' }])
    const own = { durationMs: 2000 }
    await run(context, setKeyframesOperation, {
      ...base,
      keyframes: [{ elements: { [text]: { opacity: 0 } } }, { elements: { [text]: { motion: own } } }, { elements: { [TITLE_NODE_ID]: { motion: { durationMs: 700 } }, [text]: { motion: own } } }],
    })
    expect((await stored())!.map(({ elements }) => elements)).toEqual([
      { [TITLE_NODE_ID]: { opacity: 0 } },
      { [TITLE_NODE_ID]: { motion: own }, [text]: { motion: own } },
      { [TITLE_NODE_ID]: { motion: { durationMs: 700 } }, [text]: { motion: own } },
    ])
  })
})

describe('kall med feil form', () => {
  it('avvises som INVALID_INPUT før noen kommando ser dem', async () => {
    const { a, context, base, stored } = await savedTestDeck([{ id: 'k1' }])
    const edits = [
      null,
      'reveal',
      [],
      [{ kind: 'ukjent' }],
      [{ kind: 'reveal', elementIds: null }],
      [{ kind: 'reveal', elementIds: [] }],
      [{ kind: 'set-motion', keyframe: 'k1', elementIds: null, motion: null }],
      [{ kind: 'set-motion', keyframe: 'k1', elementIds: a.id, motion: null }],
      [{ kind: 'set-values', keyframe: 'k1', elements: null }],
      [{ kind: 'set-values', keyframe: 'k1', elements: { [a.id]: null } }],
      [{ kind: 'set-values', keyframe: 'k1', elements: { [a.id]: { opacity: '0' } } }],
      [{ kind: 'set-values', keyframe: 'k1', elements: { [a.id]: { x: 'top' } } }],
      [{ kind: 'set-values', keyframe: 'k1', elements: { [a.id]: { farge: 'rød' } } }],
      [{ kind: 'set-values', keyframe: null, elements: {} }],
      [{ kind: 'insert', after: 0 }],
    ]
    for (const actions of edits) {
      expect((await refused(context, editKeyframesOperation, { ...base, actions })).code, JSON.stringify(actions)).toBe('INVALID_INPUT')
    }
    const sequences = [
      null,
      {},
      'k1',
      [null],
      ['k1'],
      [{ elements: [] }],
      [{ elements: { [a.id]: 'skjult' } }],
      [{ entry: { start: 'snart' } }],
      [{ entry: { durationMs: 10_001 } }],
      Array.from({ length: 61 }, () => ({})),
    ]
    for (const keyframes of sequences) {
      expect((await refused(context, setKeyframesOperation, { ...base, keyframes })).code, JSON.stringify(keyframes)).toBe('INVALID_INPUT')
    }
    expect(await stored()).toEqual([{ id: 'k1' }])
  })

  it('set_keyframes peker på nøkkelbildet og elementet kommandoen avviser', async () => {
    const { a, context, base } = await savedTestDeck()
    const error = await refused(context, setKeyframesOperation, { ...base, keyframes: [{}, { elements: { [a.id]: { align: 'left' } } }] })
    expect(error).toMatchObject({ code: 'INVALID_KEYFRAMES', details: { keyframeIndex: 1, elementId: a.id } })
    expect((await refused(context, setKeyframesOperation, { ...base, slideId: 'borte', keyframes: [] })).code).toBe('SLIDE_NOT_FOUND')
  })
})

describe('manage_keyframe_presets', () => {
  it('lager, endrer og sletter, alt eller ingenting', async () => {
    const { context, base } = await savedTestDeck()
    const manage = (...actions: unknown[]) => ({ presentationId: base.presentationId, actions })
    const made = await run<KeyframePresetsWritten>(
      context,
      manageKeyframePresetsOperation,
      manage(
        { kind: 'create', name: ' Svak ', elementClass: 'object', values: { opacity: 0.35 } },
        { kind: 'create', name: 'Ned', elementClass: 'card-title', values: { panel: 'down' } },
      ),
    )
    const [weak, down] = made.keyframePresets
    expect([weak.name, weak.values, down.name]).toEqual(['Svak', { opacity: 0.35 }, 'Ned'])

    const failed = await refused(
      context,
      manageKeyframePresetsOperation,
      manage({ kind: 'delete', presetId: weak.presetId }, { kind: 'update', presetId: BUILT_IN_KEYFRAME_PRESETS[0].id, name: 'Min' }),
    )
    expect(failed).toMatchObject({ code: 'INVALID_KEYFRAME_PRESET', details: { actionIndex: 1 } })
    expect((await storedPresentation(context, base.presentationId)).keyframePresets).toHaveLength(2)

    const changed = await run<KeyframePresetsWritten>(
      context,
      manageKeyframePresetsOperation,
      manage({ kind: 'update', presetId: weak.presetId, values: { opacity: 0.4, x: 0 } }, { kind: 'delete', presetId: down.presetId }),
    )
    expect(changed.keyframePresets).toEqual([{ ...weak, values: { opacity: 0.4, x: 0 } }])
  })
})

describe('render_slide_preview og validate_slide', () => {
  it('tegner nøkkelbildet det blir bedt om, og alt innhold uten', async () => {
    const calls: SlidePreviewRequest[] = []
    const image = agentImage({ mimeType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]), width: 16, height: 9 })
    const { context, base, deck, a, edit } = await savedTestDeck([{ id: 'k1' }], {
      preview: (request) => {
        calls.push(request)
        return Promise.resolve({ ok: true, value: { image, fontsReady: true, warnings: [] } })
      },
    })
    await edit({ kind: 'hide', elementIds: [a.id] })
    const render = (extra: object) => agentOperation<SlidePreviewView>(context, 'render_slide_preview', { ...base, ...extra })
    expect((await render({})).keyframe).toBeUndefined()
    expect(calls[0].pose).toBeUndefined()
    const second = await render({ keyframe: 2 })
    expect(second.keyframe).toMatchObject({ number: 2 })
    const stored = testSlideOf(await storedPresentation(context, deck.id))
    expect(calls[1].pose).toEqual(slidePoseAt(stored, 1))
    expect(calls[1].pose!.get(a.id)!.opacity).toBe(0)
    expect((await render({ keyframe: 'k1' })).keyframe).toEqual({ keyframeId: 'k1', number: 1 })

    expect((await agentRefusal(context, 'render_slide_preview', { ...base, keyframe: 3 })).code).toBe('KEYFRAME_NOT_FOUND')
    expect(calls).toHaveLength(3)
  })

  it('melder varsler uten å gjøre sliden ugyldig', async () => {
    const { context, base, a, edit } = await savedTestDeck([{ id: 'k1' }])
    const written = await edit(
      { kind: 'set-values', keyframe: 1, elements: { [a.id]: { opacity: 0 } } },
      { kind: 'insert' },
    )
    expect(written.warnings.map(({ code, keyframe }) => [code, keyframe])).toEqual([
      ['never-shown', null],
      ['no-change', 2],
    ])
    for (const name of ['validate_slide', 'validate_presentation']) {
      const report = await agentOperation<ValidationReport>(context, name, name === 'validate_slide' ? base : { presentationId: base.presentationId })
      expect(report.valid, name).toBe(true)
      expect(report.keyframes, name).toEqual([{ slideId: base.slideId, warnings: written.warnings }])
    }
  })
})

describe('de skrivende verktøyene', () => {
  it('er tilgjengelige, og det gamle verktøyet peker til dem', () => {
    for (const operation of keyframeOperations) expect(findOperation(operation.name)).toBe(operation)
    expect(findOperation('set_presentation_steps')).toBeNull()
    const answer = unknownOperationError('set_presentation_steps')
    expect(answer).toMatchObject({ code: 'UNKNOWN_OPERATION', details: { replacedBy: ['edit_keyframes', 'set_keyframes'] } })
    expect(answer.message).toMatch(/edit_keyframes.*set_keyframes.*verktøylisten.*oppdateres/)
    expect(unknownOperationError('finnes_ikke').details).not.toHaveProperty('replacedBy')
  })

  it('kan publiseres slik MCP krever', () => {
    for (const operation of keyframeOperations) {
      const { name, inputSchema, requiredScopes } = describeOperation(operation)
      expect(name).toMatch(/^[a-z]+(_[a-z]+)*$/)
      expect(requiredScopes).toEqual(['presentations:write'])
      expect(inputSchema.type).toBe('object')
      const properties = inputSchema.properties as Record<string, { description?: string }>
      expect(properties).toHaveProperty('expectedRevision')
      for (const [field, property] of Object.entries(properties)) expect(property.description, `${name}.${field}`).toBeTruthy()
      expect(JSON.stringify(inputSchema)).not.toContain('"not":{}')
    }
  })
})
