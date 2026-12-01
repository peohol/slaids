// @vitest-environment node
/**
 * PDF-adressen på serveren: hvem som får en PDF, og hva svaret sier.
 *
 * Tegningen er byttet ut med en stand-in her; at selve PDF-en har tekst,
 * fonter og riktig utseende, kontrolleres i `src/render/pdfParity.test.ts`.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGENT_API_BASE_PATH, PDF_EXPORT_PATH } from '../../routing'
import { createPresentation } from '../../domain/presentation'
import type { DeckPdfOutcome, DeckPdfRequest } from '../../export/deckPdf'
import { handleAgentRequest, type AgentApiDeps } from '../agent/handler'
import {
  MAX_CONCURRENT_EXPORTS,
  RENDER_DEADLINE_MS,
  STREAM_IDLE_MS,
  contentDisposition,
  handlePdfExportRequest,
  resetPdfExportConcurrency,
  type PdfExportDeps,
} from './pdf'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const INACTIVE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const jwtFor = (userId: string): string => `h.${btoa(userId).replace(/=+$/, '')}.s`
const PDF_BYTES = new Uint8Array(600 * 1024).map((_, index) => index % 251)

const presentation = { ...createPresentation({ title: 'Årsmøte: «Plan» 2027' }), id: 'p_eier' }

function setup(render?: PdfExportDeps['render']) {
  const loads: Array<[string, string]> = []
  const deps: PdfExportDeps = {
    sessionUser: async (token) => (token === jwtFor(OWNER) ? OWNER : token === jwtFor(INACTIVE) ? INACTIVE : null),
    isActiveUser: async (userId) => userId === OWNER,
    async load(userId, presentationId) {
      loads.push([userId, presentationId])
      return userId === OWNER && presentationId === presentation.id
        ? { presentation, assets: { getAsset: async () => null } }
        : null
    },
    render:
      render ??
      (async (): Promise<DeckPdfOutcome> => ({
        ok: true,
        value: { bytes: PDF_BYTES, pageCount: 2, fontsReady: true, warnings: [], documentBytes: 1 },
      })),
  }
  return { deps, loads }
}

function post(body: unknown, options: { as?: string; token?: string; method?: string } = {}): Request {
  const token = options.token ?? (options.as ? jwtFor(options.as) : undefined)
  return new Request(`https://slaids.example${PDF_EXPORT_PATH}`, {
    method: options.method ?? 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(options.method === 'GET' ? {} : { body: JSON.stringify(body) }),
  })
}

async function codeOf(response: Response): Promise<string> {
  return ((await response.json()) as { error: { code: string } }).error.code
}

afterEach(() => {
  resetPdfExportConcurrency()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('PDF-eksporten på serveren', () => {
  it('sender PDF-en som en strøm, med filnavn og antall sider', async () => {
    const { deps, loads } = setup()
    const response = await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(response.headers.get('content-length')).toBe(String(PDF_BYTES.byteLength))
    expect(response.headers.get('x-slaids-pdf-pages')).toBe('2')
    expect(response.headers.get('x-slaids-pdf-fonts-ready')).toBe('true')
    expect(response.headers.get('content-disposition')).toContain('filename*=UTF-8')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PDF_BYTES)
    // Presentasjonen leses med den innloggede brukeren som eier.
    expect(loads).toEqual([[OWNER, presentation.id]])
  })

  it('krever innlogging, og godtar ikke et agenttoken', async () => {
    const { deps, loads } = setup()
    for (const options of [{}, { token: 'slaids_at_0123456789012345678901234567890123456789012' }, { token: 'h.ukjent.s' }]) {
      const response = await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, options))
      expect(response.status).toBe(401)
    }
    expect(loads).toEqual([])
  })

  it('avviser en bruker som ikke er aktiv', async () => {
    const { deps, loads } = setup()
    const response = await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: INACTIVE }))
    expect(response.status).toBe(403)
    expect(loads).toEqual([])
  })

  it('finner ikke en presentasjon brukeren ikke eier', async () => {
    const { deps } = setup()
    const response = await handlePdfExportRequest(deps, post({ presentationId: 'p_noen_andre' }, { as: OWNER }))
    expect(response.status).toBe(404)
    expect(await codeOf(response)).toBe('PRESENTATION_NOT_FOUND')
  })

  it('avviser en forespørsel uten gyldig id, og andre metoder enn POST', async () => {
    const { deps } = setup()
    for (const body of [{}, { presentationId: '../x' }, { presentationId: 7 }, 'tekst']) {
      expect(await codeOf(await handlePdfExportRequest(deps, post(body, { as: OWNER })))).toBe('MALFORMED_BODY')
    }
    const get = await handlePdfExportRequest(deps, post(null, { as: OWNER, method: 'GET' }))
    expect(get.status).toBe(405)
    expect(get.headers.get('allow')).toBe('POST')
  })

  it('sier fra med Retry-After når serveren allerede lager nok PDF-er', async () => {
    const release: Array<() => void> = []
    const done: DeckPdfOutcome = { ok: true, value: { bytes: PDF_BYTES, pageCount: 1, fontsReady: true, warnings: [], documentBytes: 1 } }
    let hold = true
    const { deps } = setup(() =>
      hold ? new Promise<DeckPdfOutcome>((resolve) => release.push(() => resolve(done))) : Promise.resolve(done),
    )
    const running = Array.from({ length: MAX_CONCURRENT_EXPORTS }, () =>
      handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER })),
    )
    await vi.waitFor(() => expect(release).toHaveLength(MAX_CONCURRENT_EXPORTS))
    const busy = await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))
    expect(busy.status).toBe(503)
    expect(busy.headers.get('retry-after')).toBe('30')
    hold = false
    release.forEach((finish) => finish())
    const responses = await Promise.all(running)
    expect(responses.map((response) => response.status)).toEqual(Array(MAX_CONCURRENT_EXPORTS).fill(200))
    // Tegnet, men ikke sendt: plassen holdes til filen er lest ferdig.
    expect((await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))).status).toBe(503)
    await Promise.all(responses.map((response) => response.arrayBuffer()))
    expect((await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))).status).toBe(200)
  })

  it('gir fra seg plassen når mottakeren avbryter nedlastingen', async () => {
    const { deps } = setup()
    const response = await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))
    expect(response.status).toBe(200)
    await response.body!.cancel()
    const next = await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))
    expect(next.status).toBe(200)
    await next.arrayBuffer()
  })

  it('holder plassen så lenge tegningen pågår, og avbryter den ved fristen', async () => {
    vi.useFakeTimers()
    let finish: ((outcome: DeckPdfOutcome) => void) | null = null
    let signal: AbortSignal | undefined
    const done: DeckPdfOutcome = { ok: true, value: { bytes: PDF_BYTES, pageCount: 1, fontsReady: true, warnings: [], documentBytes: 1 } }
    const { deps } = setup((request: DeckPdfRequest) => {
      // Bare den første tegningen henger; den neste er ferdig med en gang.
      if (finish) return Promise.resolve(done)
      signal = request.signal
      return new Promise<DeckPdfOutcome>((resolve) => (finish = resolve))
    })
    const exportNow = () => handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))
    const running = exportNow()
    await vi.advanceTimersByTimeAsync(0)
    expect(signal?.aborted).toBe(false)

    // Lenger enn utskriftens egen grense: ingen klokke slipper inn en ny eksport.
    await vi.advanceTimersByTimeAsync(200_000)
    expect((await exportNow()).status).toBe(503)

    // Ved fristen avbrytes tegningen, men plassen holdes til den har stoppet.
    await vi.advanceTimersByTimeAsync(RENDER_DEADLINE_MS - 200_000)
    expect(signal?.aborted).toBe(true)
    expect((await exportNow()).status).toBe(503)

    finish!({ ok: false, error: { code: 'PDF_FAILED', message: 'PDF-eksporten ble avbrutt.' } })
    expect((await running).status).toBe(502)
    const next = await exportNow()
    expect(next.status).toBe(200)
    await next.body!.cancel()
  })

  it('starter ingen eksport for en mottaker som gikk under oppslaget', async () => {
    const render = vi.fn(async (): Promise<DeckPdfOutcome> => ({ ok: false, error: { code: 'PDF_FAILED', message: 'x' } }))
    const { deps } = setup(render)
    const gone = new AbortController()
    const load = deps.load
    deps.load = async (userId, presentationId) => {
      gone.abort()
      return load(userId, presentationId)
    }
    const request = new Request(post({ presentationId: presentation.id }, { as: OWNER }), { signal: gone.signal })
    const response = await handlePdfExportRequest(deps, request)
    expect(response.status).toBe(502)
    expect(render).not.toHaveBeenCalled()
    // Plassen ble aldri tatt.
    const next = await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))
    expect(next.status).toBe(502)
    expect(render).toHaveBeenCalledTimes(1)
  })

  it('slipper filen og plassen når ingen leser svaret', async () => {
    vi.useFakeTimers()
    const { deps } = setup()
    const exportNow = () => handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))
    const unread = await exportNow()
    expect(unread.status).toBe(200)
    await vi.advanceTimersByTimeAsync(STREAM_IDLE_MS - 1)
    expect((await exportNow()).status).toBe(503)

    await vi.advanceTimersByTimeAsync(1)
    // Strømmen er avsluttet med en feil: filen holdes ikke lenger.
    await expect(unread.arrayBuffer()).rejects.toThrow()
    const next = await exportNow()
    expect(next.status).toBe(200)
    expect(new Uint8Array(await next.arrayBuffer())).toEqual(PDF_BYTES)
  })

  it('sier «prøv igjen» når instansens minne er i bruk av andre tegninger', async () => {
    const { deps } = setup(async () => ({ ok: false, error: { code: 'PDF_BUSY', message: 'Opptatt.' } }))
    const response = await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))
    expect(response.status).toBe(503)
    expect(response.headers.get('retry-after')).toBe('30')
    expect(await codeOf(response)).toBe('PDF_BUSY')
  })

  it('videresender tegnefeil med sin egen kode, og frigjør plassen', async () => {
    const { deps } = setup(async () => ({ ok: false, error: { code: 'PDF_TOO_LARGE', message: 'For mange sider.' } }))
    for (let attempt = 0; attempt <= MAX_CONCURRENT_EXPORTS; attempt += 1) {
      const response = await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))
      expect(response.status).toBe(413)
      expect(await codeOf(response)).toBe('PDF_TOO_LARGE')
    }
  })

  it('svarer med en lesbar feil når lagringen svikter', async () => {
    const { deps } = setup()
    deps.load = async () => {
      throw new Error('relation "presentations" does not exist')
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await handlePdfExportRequest(deps, post({ presentationId: presentation.id }, { as: OWNER }))
    expect(response.status).toBe(502)
    expect(await response.text()).not.toContain('relation')
  })
})

describe('PDF-adressen i agentfunksjonen', () => {
  function agentDeps(pdfExport?: PdfExportDeps): AgentApiDeps {
    return {
      authenticate: async () => ({
        ok: true,
        principal: { kind: 'agent_token', ownerId: OWNER, scopes: ['presentations:read'], tokenId: 't', tokenName: 'n' },
      }),
      contextFor: () => {
        throw new Error('ikke i bruk')
      },
      audit: { record: async () => {} },
      maxRequestBytes: 1024,
      now: () => new Date('2026-12-01T00:00:00Z'),
      ...(pdfExport ? { pdfExport } : {}),
    }
  }

  it('nås med innloggingen, men ikke med et agenttoken', async () => {
    const { deps } = setup()
    expect(PDF_EXPORT_PATH.startsWith(AGENT_API_BASE_PATH)).toBe(true)
    const signedIn = await handleAgentRequest(agentDeps(deps), post({ presentationId: presentation.id }, { as: OWNER }))
    expect(signedIn.status).toBe(200)
    const agent = await handleAgentRequest(
      agentDeps(deps),
      post({ presentationId: presentation.id }, { token: 'slaids_at_0123456789012345678901234567890123456789012' }),
    )
    expect(agent.status).toBe(401)
  })

  it('finnes ikke i en installasjon som ikke kan tegne', async () => {
    const response = await handleAgentRequest(agentDeps(), post({ presentationId: presentation.id }, { as: OWNER }))
    expect(response.status).toBe(404)
  })
})

describe('filnavnet', () => {
  it('beholder tittelen, uten tegn et filsystem avviser', () => {
    const header = contentDisposition('Årsmøte: «Plan» 2027')
    expect(header).toContain(`filename="Arsmte Plan 2027.pdf"`)
    expect(decodeURIComponent(header.split("UTF-8''")[1])).toBe('Årsmøte «Plan» 2027.pdf')
    expect(contentDisposition('  /// ')).toContain('filename="presentasjon.pdf"')
  })

  it('deler aldri en emoji, selv ved lengdegrensen', () => {
    for (const offset of [0, 1]) {
      const title = `${'a'.repeat(119 + offset)}🌿🌿 slutt`
      const header = contentDisposition(title)
      const full = decodeURIComponent(header.split("UTF-8''")[1])
      expect(Array.from(full.replace(/\.pdf$/, ''))).toHaveLength(120)
      expect(full).not.toMatch(/[\uD800-\uDFFF](?![\uDC00-\uDFFF])/u)
    }
    // En ensom halvdel av en emoji i selve tittelen gir ingen feil.
    expect(() => contentDisposition('Tittel \uD83C')).not.toThrow()
  })

  it('lager et gyldig ASCII-navn også når normaliseringen lager nye spesialtegn', () => {
    const header = contentDisposition('Ｐｌａｎ ＂２０２７＂ ＼ utkast')
    const ascii = /filename="([^"]*)"/.exec(header)?.[1]
    expect(ascii).toBe('Plan 2027 utkast.pdf')
    expect(header.match(/"/g)).toHaveLength(2)
    expect(header).not.toContain('\\')
  })
})
