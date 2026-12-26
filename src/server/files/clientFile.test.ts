// @vitest-environment node
/** Hvilke filer serveren henter på vegne av en klient, og at adressen aldri lekker ut i en feil. */

import { describe, expect, it, vi } from 'vitest'
import { clientFileFetcher } from './clientFile'

const HEMMELIG = 'sig=hemmelig-signatur'
const ADRESSE = `https://files.oaiusercontent.com/file-1?${HEMMELIG}`
const BYTES = new Uint8Array([1, 2, 3, 4])

function svarer(...svar: (Response | Error)[]) {
  const kall = vi.fn((_input: string | URL | Request, _init?: RequestInit): Promise<Response> => {
    const neste = svar.shift()
    if (!neste) throw new Error('Uventet ekstra henting.')
    return neste instanceof Error ? Promise.reject(neste) : Promise.resolve(neste)
  })
  return { kall, hent: clientFileFetcher({ fetch: kall }) }
}

const videre = (location: string): Response => new Response(null, { status: 302, headers: { location } })

describe('henting av filer fra klienten', () => {
  it('gir bytene tilbake uendret, og følger ikke omdirigeringer på egen hånd', async () => {
    const { kall, hent } = svarer(new Response(BYTES))
    expect(await hent(ADRESSE, 100)).toEqual({ ok: true, value: BYTES })
    expect(kall.mock.calls[0][1]).toMatchObject({ redirect: 'manual' })
  })

  it.each([
    ['en annen vert', 'https://example.com/a.png'],
    ['en vert som bare ligner', 'https://oaiusercontent.com.example.com/a.png'],
    ['et navn som slutter likt', 'https://evilchatgpt.com/a.png'],
    ['en annen port', 'https://files.oaiusercontent.com:8443/a.png'],
    ['innlogging i adressen', 'https://bruker:passord@files.oaiusercontent.com/a.png'],
    ['en intern adresse', 'https://169.254.169.254/latest/meta-data'],
  ])('henter ikke fra %s', async (_navn, adresse) => {
    const { kall, hent } = svarer()
    expect(await hent(adresse, 100)).toMatchObject({ ok: false, error: { code: 'FILE_HOST_NOT_ALLOWED' } })
    expect(kall).not.toHaveBeenCalled()
  })

  it.each(['chat_upload', '/mnt/data/bilde.png', 'data:image/png;base64,AAAA', 'http://chatgpt.com/a.png'])(
    'avviser «%s» som ikke er en filadresse',
    async (adresse) => {
      const { kall, hent } = svarer()
      expect(await hent(adresse, 100)).toMatchObject({ ok: false, error: { code: 'FILE_REFERENCE_INVALID' } })
      expect(kall).not.toHaveBeenCalled()
    },
  )

  it('følger en omdirigering mellom tillatte verter, men ikke ut av dem', async () => {
    const lov = svarer(videre('https://sdmntpr.oaiusercontent.com/b'), new Response(BYTES))
    expect(await lov.hent('https://chatgpt.com/fil', 100)).toEqual({ ok: true, value: BYTES })

    const ulovlig = svarer(videre('https://169.254.169.254/'))
    expect(await ulovlig.hent(ADRESSE, 100)).toMatchObject({ error: { code: 'FILE_HOST_NOT_ALLOWED' } })
    expect(ulovlig.kall).toHaveBeenCalledTimes(1)
  })

  it('gir opp en ring av omdirigeringer', async () => {
    const { kall, hent } = svarer(...Array.from({ length: 10 }, () => videre(ADRESSE)))
    expect(await hent(ADRESSE, 100)).toMatchObject({ error: { code: 'FILE_DOWNLOAD_FAILED' } })
    expect(kall).toHaveBeenCalledTimes(4)
  })

  it.each([401, 403, 404, 410])('sier at adressen er utløpt ved %i', async (status) => {
    const { hent } = svarer(new Response('nei', { status }))
    expect(await hent(ADRESSE, 100)).toMatchObject({ error: { code: 'FILE_UNAVAILABLE', details: { httpStatus: status } } })
  })

  it('stanser en for stor fil, også når svaret lyver om størrelsen', async () => {
    const { hent } = svarer(new Response(BYTES), new Response(BYTES, { headers: { 'content-length': '1' } }))
    expect(await hent(ADRESSE, 3)).toMatchObject({ error: { code: 'ASSET_TOO_LARGE' } })
    expect(await hent(ADRESSE, 3)).toMatchObject({ error: { code: 'ASSET_TOO_LARGE' } })
  })

  it('gir opp en overføring som stopper opp underveis', async () => {
    const treg = clientFileFetcher({
      timeoutMs: 20,
      fetch: (_input, init) =>
        Promise.resolve(
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(BYTES)
                init?.signal?.addEventListener('abort', () => controller.error(new Error('avbrutt')))
              },
            }),
          ),
        ),
    })
    expect(await treg(ADRESSE, 100)).toMatchObject({ error: { code: 'FILE_DOWNLOAD_FAILED', details: { timedOut: true } } })
  })

  it('gjengir aldri adressen i en feil', async () => {
    const feil = [
      new Error(`fetch failed: ${ADRESSE}`),
      new Response(ADRESSE, { status: 403 }),
      new Response(ADRESSE, { status: 500 }),
      videre(`https://example.com/?${HEMMELIG}`),
      videre(`http://example.com/?${HEMMELIG}`),
    ]
    for (const svar of feil) {
      const resultat = await svarer(svar).hent(ADRESSE, 100)
      expect(resultat.ok).toBe(false)
      expect(JSON.stringify(resultat)).not.toContain('hemmelig')
    }
  })
})
