import { describe, expect, it } from 'vitest'
import { entryRefusal, motionRefusal, presetsRefusal, storedElementState, storedEntry, storedMotion, valuesRefusal } from './model'
import type { KeyframePreset } from './types'

describe('grensene', () => {
  it('godtar enhver opasitet fra 0 til 1, og ingenting utenfor', () => {
    for (const opacity of [0, 0.35, 0.175, 1]) expect(valuesRefusal('object', { opacity })).toBeNull()
    for (const opacity of [-0.1, 1.1, Number.NaN]) expect(valuesRefusal('object', { opacity })).toMatch(/fra 0 til 1/)
  })

  it('godtar hele piksler og kanten på sin egen akse', () => {
    expect(valuesRefusal('object', { x: 'left', y: 'bottom' })).toBeNull()
    expect(valuesRefusal('object', { x: -40, y: 0 })).toBeNull()
    expect(valuesRefusal('object', { x: 'top' as 'left' })).toMatch(/left, right/)
    expect(valuesRefusal('object', { y: 1.5 })).toMatch(/hele piksler/)
  })

  it('avviser en egenskap elementklassen ikke har', () => {
    expect(valuesRefusal('object', { panel: 'down' })).toMatch(/panel/)
    expect(valuesRefusal('card-title', { x: 10 })).toMatch(/opacity, panel, align/)
    expect(valuesRefusal('panel', { written: false })).toMatch(/written/)
    expect(valuesRefusal('text', { opacity: 0.5, written: false })).toBeNull()
    expect(valuesRefusal('title', { x: 1, y: 1, align: 'center', opacity: 0.5 })).toBeNull()
  })

  it('avgrenser varighet, forsinkelse, ventetid og kurve', () => {
    expect(entryRefusal({ durationMs: 0 })).toBeNull()
    expect(entryRefusal({ durationMs: 10_000, start: 'auto', waitMs: 60_000, easing: 'spring' })).toBeNull()
    expect(entryRefusal({ durationMs: 10_001 })).toMatch(/Varigheten/)
    expect(entryRefusal({ start: 'auto', waitMs: 60_001 })).toMatch(/Ventetiden/)
    expect(entryRefusal({ waitMs: 100 })).toMatch(/automatisk/)
    expect(entryRefusal({ easing: 'bounce' as 'spring' })).toMatch(/Hastighetsforløpet/)
    expect(motionRefusal({ delayMs: 10_000 })).toBeNull()
    expect(motionRefusal({ delayMs: 10_001 })).toMatch(/Forsinkelsen/)
    expect(motionRefusal({ durationMs: 0.5 })).toMatch(/hele millisekunder/)
  })
})

describe('lagret form', () => {
  it('fjerner standardverdier', () => {
    expect(storedEntry({ durationMs: 300, easing: 'ease-in-out', waitMs: 0, start: 'auto' })).toEqual({ start: 'auto' })
    expect(storedEntry({ durationMs: 300 })).toBeUndefined()
    expect(storedElementState({ opacity: 1, x: 0, y: 0, align: 'left', panel: 'up', written: true, motion: {} }, 'left')).toBeUndefined()
    expect(storedElementState({ align: 'left' }, 'center')).toEqual({ align: 'left' })
  })

  it('beholder en egen varighet lik standarden, som er et valg', () => {
    expect(storedMotion({ durationMs: 300, delayMs: 0 })).toEqual({ durationMs: 300 })
  })
})

describe('presetsRefusal', () => {
  const preset: KeyframePreset = { id: 'p1', name: 'Dempet', elementClass: 'object', values: { opacity: 0.35 } }

  it('godtar ordinære verdier, og avviser tomt navn, tomt innhold, feil egenskap og like id-er', () => {
    expect(presetsRefusal([preset, { ...preset, id: 'p2', values: { opacity: 1, x: 0 } }])).toBeNull()
    expect(presetsRefusal([{ ...preset, name: ' ' }])).toMatchObject({ index: 0 })
    expect(presetsRefusal([{ ...preset, name: 'x'.repeat(61) }])?.message).toMatch(/60 tegn/)
    expect(presetsRefusal([{ ...preset, values: {} }])?.message).toMatch(/minst én/)
    expect(presetsRefusal([{ ...preset, values: { panel: 'up' } }])?.message).toMatch(/panel/)
    expect(presetsRefusal([preset, preset])).toEqual({ message: 'To hurtiginnstillinger har samme id.', index: 1 })
    expect(presetsRefusal(Array.from({ length: 51 }, (_, i) => ({ ...preset, id: `p${i}` })))?.message).toMatch(/høyst 50/)
  })
})
