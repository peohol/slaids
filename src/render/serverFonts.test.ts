// @vitest-environment node
/**
 * Reservefontene legges der fontoppsettet leser dem, én gang, og en feil
 * stopper aldri nettleserstarten.
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SERVER_FALLBACK_FONT_FAMILIES, installFallbackFonts } from './serverFonts'

const directories: string[] = []
afterEach(() => {
  directories.splice(0).forEach((directory) => rmSync(directory, { recursive: true, force: true }))
  vi.restoreAllMocks()
})

function directory(): string {
  const made = mkdtempSync(join(tmpdir(), 'slaids-fonts-'))
  directories.push(made)
  return made
}

function googleFonts(fileOrigin = 'https://fonts.gstatic.com/'): typeof globalThis.fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.startsWith('https://fonts.googleapis.com/css2')) {
      const family = new URL(url).searchParams.get('family')!.replace(/\s+/g, '')
      return new Response(`@font-face { src: url(${fileOrigin}s/${family}.ttf) format('truetype'); }`)
    }
    return new Response(new TextEncoder().encode(`font:${url}`))
  }) as unknown as typeof globalThis.fetch
}

describe('reservefontene på serveren', () => {
  it('henter hver font som TrueType, og bare én gang', async () => {
    const target = directory()
    const fetch = googleFonts()
    expect(await installFallbackFonts(target, fetch)).toEqual([])
    expect(readdirSync(target).sort()).toEqual(['slaids-noto-color-emoji.ttf', 'slaids-noto-sans-math.ttf'])
    expect(readFileSync(join(target, 'slaids-noto-sans-math.ttf'), 'utf8')).toBe(
      'font:https://fonts.gstatic.com/s/NotoSansMath.ttf',
    )
    expect(fetch).toHaveBeenCalledTimes(2 * SERVER_FALLBACK_FONT_FAMILIES.length)

    await installFallbackFonts(target, fetch)
    expect(fetch).toHaveBeenCalledTimes(2 * SERVER_FALLBACK_FONT_FAMILIES.length)
  })

  it('henter bare fra Google Fonts, og en feil er ikke fatal', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const target = directory()
    expect(await installFallbackFonts(target, googleFonts('https://example.com/'))).toEqual([
      ...SERVER_FALLBACK_FONT_FAMILIES,
    ])
    const offline = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof globalThis.fetch
    expect(await installFallbackFonts(target, offline)).toEqual([...SERVER_FALLBACK_FONT_FAMILIES])
    expect(readdirSync(target)).toEqual([])
  })
})
