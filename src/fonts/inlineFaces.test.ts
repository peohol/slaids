// @vitest-environment node
/**
 * Statiske fontinstanser (for PDF) hentes som en egen variant, ved siden av de
 * variable fontene forhåndsvisningen bruker, og de to blandes aldri i lageret.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { inlineFontFaces, resetInlinedFontCache } from './inlineFaces'

afterEach(resetInlinedFontCache)

function googleFonts() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const agent = new Headers(init?.headers).get('user-agent') ?? ''
    // Som Google: en gammel Chrome får én statisk fil per vekt.
    const file = /Chrome\/60\./.test(agent) ? 'static' : 'variable'
    if (url.startsWith('https://fonts.googleapis.com/')) {
      return new Response(`@font-face { src: url(https://fonts.gstatic.com/s/${file}.woff2) format('woff2'); }`)
    }
    return new Response(new TextEncoder().encode(file))
  })
}

describe('fonter bygget inn i dokumentet', () => {
  it('henter statiske instanser bare når de blir bedt om, og lagrer dem hver for seg', async () => {
    const fetch = googleFonts() as unknown as typeof globalThis.fetch
    const variable = await inlineFontFaces(['Inter'], { fetch })
    const instances = await inlineFontFaces(['Inter'], { fetch, staticInstances: true })
    expect(variable.css).toContain(`base64,${btoa('variable')}`)
    expect(instances.css).toContain(`base64,${btoa('static')}`)

    // Fra lageret, uten nye forespørsler.
    const calls = vi.mocked(fetch).mock.calls.length
    expect((await inlineFontFaces(['Inter'], { fetch, staticInstances: true })).css).toBe(instances.css)
    expect(vi.mocked(fetch).mock.calls.length).toBe(calls)
  })
})
