// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { createDocument, defaultAnimation, defaultStaticDocument, MAX_NAME_LENGTH } from '../../../../src/domain/mesh'
import { listSaved, loadSaved, saveGradient } from './storage'

describe('lagring i nettleseren', () => {
  beforeEach(() => localStorage.clear())

  it('lar en statisk og en animert variant med samme navn finnes samtidig, og erstatter bare samme type', () => {
    const still = { ...defaultStaticDocument(), name: 'Solnedgang' }
    const moving = createDocument('Solnedgang', still.mesh, defaultAnimation(5))
    expect(saveGradient(still)).toEqual({ ok: true, replaced: false })
    expect(saveGradient(moving)).toEqual({ ok: true, replaced: false })
    expect(listSaved().map((g) => g.animated).sort()).toEqual([false, true])
    expect(saveGradient(still)).toEqual({ ok: true, replaced: true })
    expect(listSaved()).toHaveLength(2)
    // Begge kan åpnes igjen, med riktig type.
    for (const entry of listSaved()) {
      const opened = loadSaved(entry)
      expect(opened.ok).toBe(true)
      if (opened.ok) expect(opened.document.animation !== null).toBe(entry.animated)
    }
  })

  it('lagrer aldri en definisjon som ikke kan åpnes igjen', () => {
    const tooLong = { ...defaultStaticDocument(), name: 'x'.repeat(MAX_NAME_LENGTH + 1) }
    const result = saveGradient(tooLong)
    expect(result.ok).toBe(false)
    expect(listSaved()).toHaveLength(0)
  })
})
