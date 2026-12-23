/**
 * Forhåndsvisningen av en delingslenke, slik en chattetjeneste leser den.
 *
 * Kjøres mot repoets egen `index.html`. At den ferdigbygde siden også får
 * tittelen satt inn, sjekker `scripts/check-share-page-bundle.mjs` ved hvert bygg.
 */

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SHARE_PAGE_PATH, SHARE_PAGE_PATH_PARAM } from '../../routing'
import { sharePage } from './sharePage'

const APP_PAGE = readFileSync('index.html', 'utf8')
const TOKEN = '3f2a1b0c-1111-4222-8333-444455556666'

const fetchMock = vi.fn<(url: string) => Promise<Response>>()

function answer(body: unknown, status = 200): void {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json(body, { status })))
}

function open(path: string): Promise<Response> {
  const url = new URL(SHARE_PAGE_PATH, 'https://slaids.test')
  url.searchParams.set(SHARE_PAGE_PATH_PARAM, path)
  return sharePage(new Request(url), APP_PAGE)
}

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test')
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('forhåndsvisningen av en delingslenke', () => {
  it('viser tittelen på presentasjonen i stedet for den generelle teksten', async () => {
    answer({ title: 'Kvantemekanikk for alle', slides: [] })
    const response = await open(TOKEN)
    const html = await response.text()

    expect(String(fetchMock.mock.calls[0][0])).toMatch(new RegExp(`\\?token=${TOKEN}$`))
    expect(html).toContain('<title>Kvantemekanikk for alle – Slaids</title>')
    expect(html).toContain('<meta property="og:title" content="Kvantemekanikk for alle" />')
    expect(html).toContain('<meta property="og:description" content="Presentasjon i Slaids" />')
    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(html.match(/name="description"/g)).toHaveLength(1)
    expect(html).not.toContain('matematisk stram')
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('er fortsatt en side som åpner appen', async () => {
    answer({ title: 'Foredrag' })
    const html = await (await open(TOKEN)).text()
    expect(html).toContain('<div id="root"></div>')
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>')
  })

  it('viser navnet på en delt mappe', async () => {
    answer({ name: 'Kurs høsten 2026', presentations: [] })
    const html = await (await open(`f/${TOKEN}`)).text()

    expect(String(fetchMock.mock.calls[0][0])).toMatch(new RegExp(`\\?folder=${TOKEN}$`))
    expect(html).toContain('<meta property="og:title" content="Kurs høsten 2026" />')
    expect(html).toContain('<meta property="og:description" content="Delt mappe i Slaids" />')
  })

  it('lar ingen tittel bli til noe annet enn tekst', async () => {
    answer({ title: `"><script>alert('x')</script> $& & $1` })
    const html = await (await open(TOKEN)).text()

    expect(html).not.toContain('<script>alert')
    expect(html).toContain(
      'content="&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; $&amp; &amp; $1"',
    )
  })

  it.each([
    ['lenken ikke virker', () => answer({ error: 'not_found' }, 404)],
    ['tjenesten svikter', () => answer({}, 500)],
    ['nettet svikter', () => fetchMock.mockRejectedValue(new Error('offline'))],
    ['svaret mangler tittel', () => answer({ noe: 'annet' })],
    ['tittelen er tom', () => answer({ title: '  ' })],
  ])('gir den vanlige siden når %s', async (_when, arrange) => {
    arrange()
    const response = await open(TOKEN)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(APP_PAGE)
  })

  it.each(['', 'ikke-et-token', 'f', 'f/ikke-et-token', `${TOKEN}/mer`])(
    'spør ikke om «%s», som ikke kan være en delingslenke',
    async (path) => {
      expect(await (await open(path)).text()).toBe(APP_PAGE)
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )
})
