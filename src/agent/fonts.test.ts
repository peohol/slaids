// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { CURATED_FONT_OPTIONS, isGuaranteedFont } from '../domain/fonts'
import type { FontListEntry } from './operations/fonts'
import { closestAgentFonts, isAgentFontId } from './operations/fonts'
import { findOperation } from './registry'
import type { AgentContext, AgentResult } from './types'

async function listFonts(input: Record<string, unknown>): Promise<{ total: number; fonts: FontListEntry[] }> {
  const operation = findOperation('list_fonts')!
  const result = (await operation.run({} as AgentContext, operation.input.parse(input))) as AgentResult<{
    total: number
    fonts: FontListEntry[]
  }>
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

describe('list_fonts', () => {
  it('foreslår Slaids’ anbefalte først, og bare garanterte fonter', async () => {
    const { total, fonts } = await listFonts({})
    const recommended = CURATED_FONT_OPTIONS.filter(isGuaranteedFont).map((font) => font.id)
    expect(fonts.slice(0, recommended.length).map((font) => font.fontId).sort()).toEqual([...recommended].sort())
    expect(fonts.slice(0, recommended.length).every((font) => font.recommended)).toBe(true)
    expect(fonts).toHaveLength(30)
    expect(total).toBeGreaterThan(1500)
    expect(fonts.every((font) => font.guaranteed)).toBe(true)
  })

  it('søker, filtrerer og blar som editorens velger', async () => {
    const { fonts } = await listFonts({ query: 'playfair', limit: 3 })
    expect(fonts[0]).toMatchObject({ fontId: 'playfair-display', category: 'serif', guaranteed: true })
    const page = await listFonts({ category: 'monospace', sort: 'alphabetical', limit: 5, offset: 5 })
    expect(page.fonts).toHaveLength(5)
    expect(page.fonts.every((font) => font.category === 'monospace')).toBe(true)
    const local = await listFonts({ query: 'calibri', includeUnguaranteed: true })
    expect(local.fonts[0]).toMatchObject({ fontId: 'calibri', guaranteed: false, recommended: true })
    expect((await listFonts({ query: 'calibri' })).total).toBe(0)
  })

  it('avviser ugyldige filtre i skjemaet', () => {
    const input = findOperation('list_fonts')!.input
    expect(input.safeParse({ category: 'cursive' }).success).toBe(false)
    expect(input.safeParse({ limit: 1000 }).success).toBe(false)
  })
})

describe('agentens font-id-er', () => {
  it('godtar garanterte og foreslår nærmeste for en feilskrevet', () => {
    expect(isAgentFontId('inter')).toBe(true)
    expect(isAgentFontId('calibri')).toBe(false)
    expect(isAgentFontId('finnes-ikke')).toBe(false)
    expect(closestAgentFonts('roboto-slabb')).toContain('roboto-slab')
  })
})
