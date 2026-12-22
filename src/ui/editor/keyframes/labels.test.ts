import { describe, expect, it } from 'vitest'
import { keyframeName, seconds, transitionSummary } from './labels'

describe('tekstene om et nøkkelbilde', () => {
  it('nummererer fra én og skriver tid i sekunder med komma', () => {
    expect(keyframeName(0)).toBe('Nøkkelbilde 1')
    expect(seconds(300)).toBe('0,3 s')
    expect(seconds(2000)).toBe('2 s')
    expect(seconds(1250)).toBe('1,25 s')
  })

  it('sier hva som starter overgangen, og hvor lenge den varer', () => {
    expect(transitionSummary()).toBe('Klikk · 0,3 s')
    expect(transitionSummary({ start: 'auto', durationMs: 2000 })).toBe('Automatisk · 2 s')
    expect(transitionSummary({ start: 'auto', waitMs: 500, durationMs: 0 })).toBe('Etter 0,5 s · med en gang')
  })
})
