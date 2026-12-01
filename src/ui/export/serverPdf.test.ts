/**
 * Bestillingen av PDF med søkbar tekst: filen når den kommer, og en feil med
 * serverens egen kode når den ikke gjør det, så appen kan falle tilbake.
 */

import { describe, expect, it, vi } from 'vitest'
import { PDF_EXPORT_PATH } from '../../routing'
import { ServerPdfError, requestServerPdf } from './serverPdf'

const token = async () => 'h.p.s'

describe('PDF fra serveren', () => {
  it('sender innloggingen og presentasjonens id, og leser filen', async () => {
    const fetch = vi.fn(async () =>
      new Response(new Uint8Array([37, 80, 68, 70]), {
        headers: { 'Content-Type': 'application/pdf', 'X-Slaids-Pdf-Pages': '3', 'X-Slaids-Pdf-Fonts-Ready': 'false' },
      }),
    )
    const pdf = await requestServerPdf('p_1', { accessToken: token, fetch })
    expect(pdf.pageCount).toBe(3)
    expect(pdf.fontsReady).toBe(false)
    expect(pdf.blob.size).toBe(4)
    const [path, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(path).toBe(PDF_EXPORT_PATH)
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer h.p.s')
    expect(JSON.parse(init.body as string)).toEqual({ presentationId: 'p_1' })
  })

  it('gir serverens kode og setning ved en feil', async () => {
    const fetch = vi.fn(async () =>
      Response.json({ ok: false, error: { code: 'PDF_BUSY', message: 'Prøv igjen.' } }, { status: 503 }),
    )
    await expect(requestServerPdf('p_1', { accessToken: token, fetch })).rejects.toMatchObject({
      code: 'PDF_BUSY',
      message: 'Prøv igjen.',
    })
  })

  it('feiler uten innlogging eller nettverk', async () => {
    await expect(requestServerPdf('p_1', { accessToken: async () => null })).rejects.toBeInstanceOf(ServerPdfError)
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(requestServerPdf('p_1', { accessToken: token, fetch: offline })).rejects.toMatchObject({ code: 'NETWORK' })
  })
})
