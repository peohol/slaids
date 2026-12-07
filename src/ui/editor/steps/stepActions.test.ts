import { describe, expect, it } from 'vitest'
import type { StepAction } from '../../../domain/types'
import { STEP_ACTION_KINDS, targetsOf, toggleAction, withDim, withDuration, withTargets } from './stepActions'

const reveal: StepAction = { kind: 'reveal', targets: ['a'] }
const highlight: StepAction = { kind: 'highlight', targets: ['b'], dimOpacity: 0.5 }

describe('handlingslisten i ett trinn', () => {
  it('holder alltid typene i fast rekkefølge, uansett hvilken som slås på sist', () => {
    let actions: StepAction[] = []
    for (const kind of [...STEP_ACTION_KINDS].reverse().filter((kind) => kind !== 'clear-highlight')) {
      actions = toggleAction(actions, kind, true, ['x'])
    }
    expect(actions.map((action) => action.kind)).toEqual(['reveal', 'hide', 'highlight'])
  })

  it('lar fremheving og oppheving utelukke hverandre i begge retninger', () => {
    expect(toggleAction([reveal, highlight], 'clear-highlight', true).map((action) => action.kind)).toEqual([
      'reveal',
      'clear-highlight',
    ])
    expect(toggleAction([{ kind: 'clear-highlight' }], 'highlight', true, ['c'])).toEqual([
      { kind: 'highlight', targets: ['c'] },
    ])
  })

  it('slår av bare den ene typen og rører ikke resten', () => {
    expect(toggleAction([reveal, highlight], 'reveal', false)).toEqual([highlight])
  })

  it('gir oppheving ingen mål og fjerner duplikater i mål', () => {
    expect(toggleAction([], 'clear-highlight', true, ['a'])).toEqual([{ kind: 'clear-highlight' }])
    expect(toggleAction([], 'hide', true, ['a', 'a', 'b'])).toEqual([{ kind: 'hide', targets: ['a', 'b'] }])
  })

  it('endrer mål, varighet og nedtoning på riktig handling og beholder resten av feltene', () => {
    expect(withTargets([reveal, highlight], 'highlight', ['c', 'c'])).toEqual([
      reveal,
      { kind: 'highlight', targets: ['c'], dimOpacity: 0.5 },
    ])
    expect(withDuration([reveal, highlight], 'reveal', 0)).toEqual([{ ...reveal, durationMs: 0 }, highlight])
    expect(withDim([reveal, highlight], 0.2)).toEqual([reveal, { ...highlight, dimOpacity: 0.2 }])
    expect(withDim([reveal], 0.2)).toEqual([reveal])
  })

  it('leser målene til en type, og ingen for oppheving eller en type som mangler', () => {
    expect(targetsOf([reveal, highlight], 'highlight')).toEqual(['b'])
    expect(targetsOf([reveal, { kind: 'clear-highlight' }], 'clear-highlight')).toEqual([])
    expect(targetsOf([reveal], 'hide')).toEqual([])
  })
})
