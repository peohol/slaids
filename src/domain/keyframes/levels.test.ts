import { describe, expect, it } from 'vitest'
import { shownElement } from './levels'

describe('elementet flaten viser', () => {
  const elements = new Map([
    ['kort', { sameAs: null }],
    ['felt', { sameAs: 'kort' }],
    ['tekst', { sameAs: 'felt' }],
    ['løst', { sameAs: 'borte' }],
  ])

  it('følges i flere ledd', () => {
    expect(shownElement(elements, 'tekst')).toBe('kort')
    expect(shownElement(elements, 'kort')).toBe('kort')
  })

  it('er elementet selv når det det er samme objekt som, eller det selv, ikke finnes', () => {
    expect(shownElement(elements, 'løst')).toBe('løst')
    expect(shownElement(elements, 'ukjent')).toBe('ukjent')
  })
})
