// @vitest-environment node
/**
 * Reservefontene legges der fontoppsettet leser dem, én gang, og en feil
 * stopper aldri nettleserstarten.
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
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

  it('starter likevel når fontmappen ikke kan lages', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const parent = directory()
    const blocker = join(parent, 'fil')
    writeFileSync(blocker, 'ikke en mappe')
    const fetch = googleFonts()
    await expect(installFallbackFonts(join(blocker, 'fonts'), fetch)).resolves.toEqual([...SERVER_FALLBACK_FONT_FAMILIES])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('legger aldri igjen en halvskrevet fil, og prøver igjen neste gang', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const target = directory()
    const broken = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('https://fonts.googleapis.com/css2')) {
        return new Response("@font-face { src: url(https://fonts.gstatic.com/s/Font.ttf); }")
      }
      // Forbindelsen brytes midt i filen.
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array([1, 2, 3]))
            controller.error(new Error('avbrutt'))
          },
        }),
      )
    }) as unknown as typeof globalThis.fetch
    expect(await installFallbackFonts(target, broken)).toEqual([...SERVER_FALLBACK_FONT_FAMILIES])
    expect(readdirSync(target)).toEqual([])
    expect(await installFallbackFonts(target, googleFonts())).toEqual([])
    expect(readdirSync(target)).toHaveLength(SERVER_FALLBACK_FONT_FAMILIES.length)
  })

  it('gir fontene som feilet i fast rekkefølge, uansett hvilken henting som blir ferdig først', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const families = [...SERVER_FALLBACK_FONT_FAMILIES]
    for (const slow of families) {
      // Den ene fonten feiler sist, den andre straks.
      const failing = vi.fn(async (input: RequestInfo | URL) => {
        const family = new URL(String(input)).searchParams.get('family')?.replace(/\+/g, ' ')
        if (family === slow) await new Promise((resolve) => setTimeout(resolve, 20))
        throw new Error('nede')
      }) as unknown as typeof globalThis.fetch
      expect(await installFallbackFonts(directory(), failing)).toEqual(families)
    }
  })
})
