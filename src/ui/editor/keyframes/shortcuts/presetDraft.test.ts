import { describe, expect, it } from 'vitest'
import { TITLE_NODE_ID } from '../../../../domain/geometry'
import { cardTitleElementId } from '../../../../domain/keyframes/elementIds'
import { slideElements } from '../../../../domain/keyframes/elements'
import { ELEMENT_CLASSES, ELEMENT_PROPERTIES } from '../../../../domain/keyframes/model'
import { slidePoseAt } from '../../../../domain/keyframes/pose'
import { keyframeTestDeck } from '../../../../domain/keyframes/testSlide'
import type { ElementValues, KeyframePreset } from '../../../../domain/keyframes/types'
import type { Presentation } from '../../../../domain/types'
import { selectedLevels, type Level } from '../keyframeEdits'
import { canCombine, canSave, choicesFor, editDraft, newDraft, propertiesOf, renameDraft, savePresetCommand, type PresetDraft } from './presetDraft'

/** Slidetittelen står over sliden til venstre, og kort A er dempet og flyttet. */
function fixture(presets: KeyframePreset[] = []) {
  const { slide, deck, a } = keyframeTestDeck()
  slide.keyframes = [{ id: 'k1', elements: { [a.id]: { opacity: 0.5, y: 40 }, [TITLE_NODE_ID]: { x: 'left' } } }]
  const elements = slideElements(slide, deck.theme)
  const level = (id: string): Level => selectedLevels(elements, [id])[0]
  const save = (draft: PresetDraft, id: string, from: Presentation = { ...deck, keyframePresets: presets }) => {
    const result = savePresetCommand(draft, level(id), slidePoseAt(slide, 0)!)(from)
    if (!result.ok) throw new Error(result.error.message)
    return result.value.keyframePresets!
  }
  return { a, level, save }
}
const labels = (draft: PresetDraft): string[] => draft.choices!.map(({ label }) => label)
const preset = (elementClass: KeyframePreset['elementClass'], values: ElementValues): KeyframePreset => ({ id: 'p', name: 'Min', elementClass, values })

describe('hva en ny innstilling kan omfatte', () => {
  it('hver egenskap et element kan ha, finnes blant valgene', () => {
    const { a, level } = fixture()
    const levels = [level(a.id), level(cardTitleElementId(a.id)), level(TITLE_NODE_ID)]
    const offered = new Set(levels.flatMap((each) => propertiesOf(choicesFor(each))))
    expect(offered).toEqual(new Set(ELEMENT_CLASSES.flatMap((each) => ELEMENT_PROPERTIES[each])))
  })

  it('alt som kan lagres sammen, er krysset av', () => {
    const { a, level } = fixture()
    expect(labels(newDraft(level(a.id)))).toEqual(['Opasitet', 'Forskyvning'])
    expect(labels(newDraft(level(cardTitleElementId(a.id))))).toEqual(['Opasitet', 'Tittelpanel', 'Justering'])
  })

  it('skrevet tekst på slidetittelen kan bare lagres sammen med opasitet', () => {
    const title = fixture().level(TITLE_NODE_ID)
    const [opacity, offset, align, written] = choicesFor(title)
    expect(labels(newDraft(title))).toEqual(['Opasitet', 'Forskyvning', 'Justering'])
    expect(canCombine(title, [opacity, offset, align], written)).toBe(false)
    expect(canCombine(title, [opacity], written)).toBe(true)
    expect(canCombine(title, [written], offset)).toBe(false)
  })

  it('kan ikke lagres uten navn eller uten noe å omfatte', () => {
    const { a, level } = fixture()
    const draft = newDraft(level(a.id))
    expect(canSave(draft)).toBe(false)
    expect(canSave({ ...draft, name: ' ' })).toBe(false)
    expect(canSave({ ...draft, name: 'Min' })).toBe(true)
    expect(canSave({ ...draft, name: 'Min', choices: [] })).toBe(false)
  })
})

describe('lagringen', () => {
  it('tar verdiene det valgte har nå, og bare dem som er krysset av', () => {
    const { a, level, save } = fixture()
    const draft = { ...newDraft(level(a.id)), name: 'Min' }
    expect(save(draft, a.id)).toMatchObject([{ name: 'Min', elementClass: 'object', values: { opacity: 0.5, x: 0, y: 40 } }])
    const [only] = save({ ...draft, choices: [draft.choices![0]] }, a.id)
    expect(only.values).toEqual({ opacity: 0.5 })
  })

  it('nytt navn lar verdiene stå', () => {
    const old = preset('object', { opacity: 0.2 })
    const { a, save } = fixture([old])
    expect(save({ ...renameDraft(old), name: 'Ny' }, a.id)).toEqual([{ ...old, name: 'Ny' }])
  })

  it('endres den fra slidetittelen, gjelder den fortsatt alle objekter så lenge det er mulig', () => {
    const old = preset('object', { x: 5, y: 5 })
    const { level, save } = fixture([old])
    const draft = editDraft(old)
    expect(labels(draft)).toEqual(['Forskyvning'])
    expect(save(draft, TITLE_NODE_ID)).toEqual([{ ...old, values: { x: 'left', y: 0 } }])
    const withAlign = { ...draft, choices: choicesFor(level(TITLE_NODE_ID)).filter(({ label }) => label !== 'Skrevet tekst') }
    expect(save(withAlign, TITLE_NODE_ID)[0].elementClass).toBe('title')
  })
})
