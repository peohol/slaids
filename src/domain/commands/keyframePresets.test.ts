import { describe, expect, it } from 'vitest'
import { createContainer, createTitledCard, createUntitledCard } from '../content'
import { slideElements } from '../keyframes/elements'
import { levelOf } from '../keyframes/levels'
import { MAX_KEYFRAME_PRESETS, presetRefusal } from '../keyframes/model'
import { slidePoseAt } from '../keyframes/pose'
import { BUILT_IN_KEYFRAME_PRESETS, keyframePresets, presetFromLevel, presetIsApplied, presetsFor } from '../keyframes/presets'
import type { ElementState, KeyframePreset } from '../keyframes/types'
import { createLeaf, createSplit } from '../layout'
import { migratePresentation } from '../migrations'
import { createPresentation, createSlide } from '../presentation'
import type { Result } from '../result'
import type { ContentSlide, Presentation } from '../types'
import { addKeyframePreset, applyKeyframePreset, deleteKeyframePreset, updateKeyframePreset } from './keyframePresets'

function fixture() {
  const card = createTitledCard('Kort')
  const plain = createUntitledCard()
  const box = createContainer()
  const slide: ContentSlide = {
    ...createSlide({ root: createSplit('x', [1, 1, 1], [createLeaf(card), createLeaf(plain), createLeaf(box)]), title: 'Tittel' }),
    keyframes: [{ id: 'k1' }, { id: 'k2' }, { id: 'k3' }],
  }
  const deck = createPresentation({ title: 'Dekk' })
  const field = `${box.id}#field:${box.body.subfields[0].id}`
  return { deck: { ...deck, slides: [deck.slides[0], slide] } as Presentation, slide, card: card.id, plain: plain.id, box: box.id, field }
}

function value(result: Result<Presentation>): Presentation {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

const code = (result: Result<Presentation>) => (result.ok ? 'ok' : result.error.code)
const statesOf = (deck: Presentation, id: string): (ElementState | undefined)[] =>
  (deck.slides[1] as ContentSlide).keyframes!.map((keyframe) => keyframe.elements?.[id])
const builtIn = (elementClass: string, name: string): KeyframePreset =>
  BUILT_IN_KEYFRAME_PRESETS.find((preset) => preset.elementClass === elementClass && preset.name === name)!

describe('de innebygde hurtiginnstillingene', () => {
  it('for objekter er de bestilte, med verdiene skrevet ut', () => {
    const rows = BUILT_IN_KEYFRAME_PRESETS.filter((preset) => preset.elementClass === 'object').map(({ name, values }) => [name, values.opacity, values.x, values.y])
    expect(rows).toEqual([
      ['Normal', 1, 0, 0],
      ['Skjult', 0, 0, 0],
      ['Dempet', 0.8, 0, 0],
      ['Fremhevet', 1, 0, -20],
      ['Før landing', 0, 0, -30],
      ['Før oppstigning', 0, 0, 30],
    ])
  })

  it('er gyldige, og har hver sin id', () => {
    expect(BUILT_IN_KEYFRAME_PRESETS.map(presetRefusal).filter(Boolean)).toEqual([])
    expect(new Set(BUILT_IN_KEYFRAME_PRESETS.map(({ id }) => id)).size).toBe(BUILT_IN_KEYFRAME_PRESETS.length)
  })
})

describe('hvilke som tilbys', () => {
  const { slide, card, plain, box, field } = fixture()
  const names = (style: 'text' | 'pill', ...ids: string[]) => {
    const elements = slideElements(slide, { slideTitleStyle: style })
    return presetsFor(BUILT_IN_KEYFRAME_PRESETS, ids.map((id) => levelOf(elements, id))).map(({ name }) => name)
  }
  const forObjects = ['Normal', 'Skjult', 'Dempet', 'Fremhevet', 'Før landing', 'Før oppstigning']

  it('bare de som passer elementet, og for slidetittelen også dem for objekter', () => {
    expect(names('text', card)).toEqual(forObjects)
    expect(names('text', `${card}#title`)).toEqual(['Normal', 'Trukket ned', 'Skjult'])
    expect(names('text', `${card}#body`)).toEqual(['Normal', 'Skjult', 'Dempet'])
    expect(names('text', `${card}#title-text`)).toEqual(['Normal', 'Skjult', 'Dempet', 'Uskrevet', 'Skrevet'])
    expect(names('pill', '__title__')).toEqual([...forObjects, 'Utenfor venstre'])
  })

  it('et nivå som er flere elementer, får skriveeffekten i tillegg, men ingen navn to ganger', () => {
    expect(names('text', field)).toEqual([...forObjects, 'Uskrevet', 'Skrevet'])
    expect(names('text', '__title__')).toEqual([...forObjects, 'Utenfor venstre', 'Uskrevet', 'Skrevet'])
  })

  it('ved flere valgte bare de som passer alle', () => {
    expect(names('pill', '__title__', plain, box)).toEqual(forObjects)
    expect(names('text', plain, `${card}#body`)).toEqual([])
    expect(names('text')).toEqual([])
  })
})

describe('å bruke en hurtiginnstilling', () => {
  it('skriver bare egenskapene den omfatter', () => {
    const fix = fixture()
    const at = { slideId: fix.slide.id, keyframeId: 'k2', elementIds: [fix.plain] }
    const landed = value(applyKeyframePreset(fix.deck, { ...at, presetId: builtIn('object', 'Før landing').id }))
    expect(statesOf(landed, fix.plain)).toEqual([undefined, { opacity: 0, y: -30 }, undefined])
    const added = value(addKeyframePreset(landed, { id: 'halv', name: 'Halv', elementClass: 'object', values: { opacity: 0.35 } }))
    expect(statesOf(value(applyKeyframePreset(added, { ...at, presetId: 'halv', scope: 'following' })), fix.plain)).toEqual([
      undefined,
      { opacity: 0.35, y: -30 },
      { opacity: 0.35 },
    ])
  })

  it('kopierer verdiene, så en senere endring eller sletting ikke påvirker nøkkelbildene', () => {
    const fix = fixture()
    let deck = value(addKeyframePreset(fix.deck, { id: 'p', name: 'Min', elementClass: 'object', values: { y: 40 } }))
    deck = value(applyKeyframePreset(deck, { slideId: fix.slide.id, keyframeId: 'k1', elementIds: [fix.plain], presetId: 'p' }))
    deck = value(updateKeyframePreset(deck, { presetId: 'p', values: { y: 80 } }))
    deck = value(deleteKeyframePreset(deck, { presetId: 'p' }))
    expect(statesOf(deck, fix.plain)[0]).toEqual({ y: 40 })
  })

  it('på et enslig delfelt bærer beholderen opasiteten og feltet skriveeffekten', () => {
    const fix = fixture()
    const deck = value(addKeyframePreset(fix.deck, { id: 'p', name: 'Klar', elementClass: 'text', values: { opacity: 0.5, written: false } }))
    const applied = value(applyKeyframePreset(deck, { slideId: fix.slide.id, keyframeId: 'k1', elementIds: [fix.field], presetId: 'p' }))
    expect(statesOf(applied, fix.box)[0]).toEqual({ opacity: 0.5 })
    expect(statesOf(applied, fix.field)[0]).toEqual({ written: false })
  })

  it('avvises for et element den ikke passer, og når noe mangler', () => {
    const fix = fixture()
    const at = { slideId: fix.slide.id, keyframeId: 'k1', elementIds: [`${fix.card}#body`], presetId: builtIn('object', 'Skjult').id }
    expect(code(applyKeyframePreset(fix.deck, at))).toBe('INVALID_KEYFRAME_PRESET')
    expect(code(applyKeyframePreset(fix.deck, { ...at, presetId: 'nei' }))).toBe('KEYFRAME_PRESET_NOT_FOUND')
    expect(code(applyKeyframePreset(fix.deck, { ...at, elementIds: ['nei'] }))).toBe('INVALID_KEYFRAMES')
    expect(code(applyKeyframePreset(fix.deck, { ...at, slideId: 'nei' }))).toBe('SLIDE_NOT_FOUND')
    expect(code(applyKeyframePreset(fix.deck, { ...at, elementIds: [fix.plain], keyframeId: 'nei' }))).toBe('KEYFRAME_NOT_FOUND')
  })
})

describe('egne hurtiginnstillinger', () => {
  const mine = { id: 'p', name: '  Min  ', elementClass: 'object' as const, values: { opacity: 0.5, x: undefined } }

  it('lagres, overlever lagring og innlasting, og står etter de innebygde', () => {
    const deck = value(addKeyframePreset(fixture().deck, mine))
    expect(deck.keyframePresets).toEqual([{ id: 'p', name: 'Min', elementClass: 'object', values: { opacity: 0.5 } }])
    const loaded = migratePresentation(JSON.parse(JSON.stringify(deck)))
    expect(loaded.ok && loaded.value.keyframePresets).toEqual(deck.keyframePresets)
    expect(keyframePresets(deck).at(-1)!.id).toBe('p')
  })

  it('kan ikke lastes inn med en id som er forbeholdt de innebygde', () => {
    const deck = value(addKeyframePreset(fixture().deck, mine))
    const [preset] = deck.keyframePresets!
    const loaded = migratePresentation({ ...deck, keyframePresets: [{ ...preset, id: builtIn('object', 'Normal').id }] })
    expect(loaded.ok).toBe(false)
  })

  it('får nytt navn og nye verdier hver for seg', () => {
    const deck = value(addKeyframePreset(fixture().deck, mine))
    const renamed = value(updateKeyframePreset(deck, { presetId: 'p', name: 'Ny' }))
    expect(renamed.keyframePresets![0]).toEqual({ id: 'p', name: 'Ny', elementClass: 'object', values: { opacity: 0.5 } })
    expect(value(updateKeyframePreset(renamed, { presetId: 'p', values: { y: -5 } })).keyframePresets![0].values).toEqual({ y: -5 })
    expect(value(updateKeyframePreset(deck, { presetId: 'p', name: 'Min' }))).toBe(deck)
  })

  it('feltet forsvinner med den siste', () => {
    const deck = value(addKeyframePreset(fixture().deck, mine))
    expect(value(deleteKeyframePreset(deck, { presetId: 'p' }))).not.toHaveProperty('keyframePresets')
  })

  it('avviser ugyldige, for mange, ukjente og innebygde', () => {
    const { deck } = fixture()
    expect(code(addKeyframePreset(deck, { ...mine, name: ' ' }))).toBe('INVALID_KEYFRAME_PRESET')
    expect(code(addKeyframePreset(deck, { ...mine, values: {} }))).toBe('INVALID_KEYFRAME_PRESET')
    expect(code(addKeyframePreset(deck, { ...mine, elementClass: 'panel', values: { x: 1 } }))).toBe('INVALID_KEYFRAME_PRESET')
    const full = { ...deck, keyframePresets: Array.from({ length: MAX_KEYFRAME_PRESETS }, (_, i) => ({ ...mine, id: `p${i}` })) }
    expect(code(addKeyframePreset(full, mine))).toBe('INVALID_KEYFRAME_PRESET')
    expect(code(deleteKeyframePreset(deck, { presetId: 'nei' }))).toBe('KEYFRAME_PRESET_NOT_FOUND')
    expect(code(updateKeyframePreset(deck, { presetId: builtIn('object', 'Normal').id, name: 'Min' }))).toBe('INVALID_KEYFRAME_PRESET')
  })
})

describe('egne hurtiginnstillinger fra et kall med feil innhold, som i JSON fra en agent', () => {
  const preset = { id: 'p', name: 'Min', elementClass: 'object' as const, values: { opacity: 0.5 } }
  const wrongFields = [
    { name: 5 }, { name: null }, { name: '' }, { elementClass: 'kort' }, { elementClass: null },
    { values: null }, { values: [1] }, { values: 'x' }, { values: {} }, { values: { opacity: '1' } }, { values: { x: 1.5 } },
    { values: { foo: 1 } }, { values: { constructor: 1 } }, { values: JSON.parse('{"__proto__": 1}') }, { values: { opacity: 1, foo: 1 } },
  ]

  it.each(wrongFields)('%j avvises', (wrong) => {
    const { deck } = fixture()
    expect(code(addKeyframePreset(deck, { ...preset, ...wrong } as KeyframePreset))).toBe('INVALID_KEYFRAME_PRESET')
    expect(code(updateKeyframePreset(value(addKeyframePreset(deck, preset)), { presetId: 'p', ...wrong } as never))).toBe('INVALID_KEYFRAME_PRESET')
  })

  it.each([[''], [5], [true], [null], [[]], [{}], ['builtin:min'], ['p']])('id %j avvises', (id) => {
    const deck = value(addKeyframePreset(fixture().deck, preset))
    expect(code(addKeyframePreset(deck, { ...preset, id: id as never }))).toBe('INVALID_KEYFRAME_PRESET')
  })

  it('det som godtas, kan alltid lastes inn igjen uendret', () => {
    const odd = [undefined, null, '', ' ', 0, 1, 0.5, -1.5, true, false, 'left', 'up', 'down', 'object', 'text', [], {}, { opacity: 1 }, { foo: 1 }, { opacity: undefined }]
    const start = value(addKeyframePreset(fixture().deck, preset))
    const calls = odd.flatMap((each) => [
      ...['id', 'name', 'elementClass', 'values'].flatMap((field) => [
        addKeyframePreset(start, { ...preset, id: 'q', [field]: each }),
        updateKeyframePreset(start, { presetId: 'p', [field]: each }),
      ]),
      ...['opacity', 'x', 'y', 'align', 'panel', 'written', 'foo'].flatMap((property) => [
        addKeyframePreset(start, { ...preset, id: 'q', values: { [property]: each } }),
        updateKeyframePreset(start, { presetId: 'p', values: { opacity: 0, [property]: each } }),
      ]),
    ])
    const accepted = calls.flatMap((result) => (result.ok ? [result.value] : []))
    expect(accepted.length).toBeGreaterThan(20)
    for (const deck of accepted) {
      const loaded = migratePresentation(JSON.parse(JSON.stringify(deck)))
      expect(loaded.ok && loaded.value.keyframePresets, JSON.stringify(deck.keyframePresets)).toEqual(deck.keyframePresets)
    }
  })

  it.each([[5], ['a'], [true], [null], [undefined], [{}], [[5]], [[]]])('elementIds %j avvises når en innstilling brukes', (elementIds) => {
    const { deck, slide } = fixture()
    const input = { slideId: slide.id, keyframeId: 'k1', presetId: builtIn('object', 'Skjult').id, elementIds: elementIds as never }
    expect(code(applyKeyframePreset(deck, input))).toBe('INVALID_KEYFRAMES')
  })
})

describe('en ny innstilling fra det valgte', () => {
  const fix = fixture()
  const slide: ContentSlide = {
    ...fix.slide,
    keyframes: [{ id: 'k1', elements: { [fix.box]: { opacity: 0.4, x: 'left' }, [fix.field]: { written: false }, [`${fix.card}#title`]: { panel: 'down' } } }],
  }
  const elements = slideElements(slide)
  const pose = slidePoseAt(slide, 0)!

  it('har de valgte egenskapene, med ordinære verdier skrevet ut', () => {
    const level = levelOf(elements, fix.box)
    expect(presetFromLevel(level, pose, ['opacity', 'x', 'y'])).toEqual({ elementClass: 'object', values: { opacity: 0.4, x: 'left', y: 0 } })
    expect(presetFromLevel(level, pose, ['opacity', 'written'])).toEqual({ elementClass: 'text', values: { opacity: 0.4, written: false } })
    expect(presetFromLevel(levelOf(elements, `${fix.card}#title`), pose, ['panel', 'align'])).toEqual({
      elementClass: 'card-title',
      // Korttitler er midtstilt fra start.
      values: { panel: 'down', align: 'center' },
    })
  })

  it('finnes ikke når ingen klasse har alle egenskapene', () => {
    expect(presetFromLevel(levelOf(elements, fix.box), pose, ['x', 'written'])).toBeNull()
    expect(presetFromLevel(levelOf(elements, fix.box), pose, [])).toBeNull()
  })

  it('en innstilling er i bruk når alle verdiene den omfatter, stemmer', () => {
    const level = levelOf(elements, fix.box)
    expect(presetIsApplied({ values: { opacity: 0.4 } }, level, pose)).toBe(true)
    expect(presetIsApplied({ values: { opacity: 0.4, written: false } }, level, pose)).toBe(true)
    expect(presetIsApplied({ values: { opacity: 0.4, y: 10 } }, level, pose)).toBe(false)
  })
})
