import { describe, expect, it } from 'vitest'
import { fillContrast } from './fill'
import { gradientRefusal } from './gradient'
import { BUILT_IN_GRADIENTS, GRADIENT_NAME_MAX, normalizeGradientName, parseSavedGradient, suggestedGradientName } from './gradientLibrary'

describe('the built-in gradients', () => {
  it('are the nine named ones, valid and in their one way of writing', () => {
    expect(BUILT_IN_GRADIENTS.map((entry) => entry.name)).toEqual([
      'Hav',
      'Skifer',
      'Skog',
      'Sand',
      'Nordlys',
      'Skumring',
      'Is',
      'Grafitt',
      'Lavendel',
    ])
    expect(new Set(BUILT_IN_GRADIENTS.map((entry) => entry.id)).size).toBe(BUILT_IN_GRADIENTS.length)
    for (const entry of BUILT_IN_GRADIENTS) expect(gradientRefusal(entry.gradient)).toBeNull()
  })

  it('keep text readable over the whole surface', () => {
    for (const entry of BUILT_IN_GRADIENTS) expect(fillContrast(entry.gradient).sufficient, entry.name).toBe(true)
  })
})

describe('saved gradients', () => {
  const gradient = BUILT_IN_GRADIENTS[0].gradient
  const row = { id: 'g1', name: '  Min   blå ', gradient, createdAt: '2026-12-02', updatedAt: '2026-12-02' }

  it('reads a row, tidying its name', () => {
    expect(parseSavedGradient(row)).toEqual({ ...row, name: 'Min blå' })
  })

  it('skips a row that is not a gradient with a name', () => {
    expect(parseSavedGradient({ ...row, name: ' ' })).toBeNull()
    expect(parseSavedGradient({ ...row, name: 'x'.repeat(GRADIENT_NAME_MAX + 1) })).toBeNull()
    expect(parseSavedGradient({ ...row, gradient: { stops: [] } })).toBeNull()
    expect(parseSavedGradient({ ...row, id: '' })).toBeNull()
  })

  it('takes a name of up to the limit', () => {
    expect(normalizeGradientName('x'.repeat(GRADIENT_NAME_MAX))).toHaveLength(GRADIENT_NAME_MAX)
    expect(normalizeGradientName(3)).toBeNull()
  })
})

describe('et navn som foreslås for biblioteket', () => {
  it('ryddes og kortes ned til et navn biblioteket tar', () => {
    expect(suggestedGradientName('  Nordlys   over\nfjellet ')).toBe('Nordlys over fjellet')
    expect(suggestedGradientName('   ')).toBe('')
    for (const long of ['a'.repeat(200), `${'ord '.repeat(60)}`, '🌅'.repeat(100), `${'x'.repeat(79)}🌅`]) {
      const name = suggestedGradientName(long)
      expect(normalizeGradientName(name)).toBe(name)
      expect(name.length).toBeLessThanOrEqual(GRADIENT_NAME_MAX)
      // Ingen tegn deles.
      expect(name).not.toMatch(/[\uD800-\uDBFF]$/)
    }
  })
})
