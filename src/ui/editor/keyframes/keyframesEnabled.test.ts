import { describe, expect, it } from 'vitest'
import { keyframesEnabled } from './keyframesEnabled'

describe('bryteren for nøkkelbilder', () => {
  it('er på bare når adressen har ?nokkelbilder', () => {
    expect(keyframesEnabled('?nokkelbilder')).toBe(true)
    expect(keyframesEnabled('?a=1&nokkelbilder=1')).toBe(true)
    expect(keyframesEnabled('')).toBe(false)
    expect(keyframesEnabled('?nokkelbilde')).toBe(false)
  })
})
