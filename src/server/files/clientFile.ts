/**
 * Henter en fil en MCP-klient har levert til et verktøy.
 *
 * ChatGPT legger ikke bytene i kallet. Den gir en midlertidig adresse, og
 * serveren henter filen selv. Adressen kommer fra kallet og er derfor ikke til
 * å stole på: det hentes bare fra vertene under, over https på standardporten,
 * og hver omdirigering kontrolleres på nytt. Domenene styres av OpenAI, så en
 * utenforstående kan ikke peke dem mot interne tjenester. OpenAI dokumenterer
 * ingen fast filvert; kommer filene fra en ny, avvises de med vertsnavnet, så
 * listen kan utvides bevisst.
 *
 * Adressen gir tilgang til filen for den som har den. Den lagres derfor aldri,
 * og ingen feil gjengir mer av den enn vertsnavnet – heller ikke feilteksten
 * fra `fetch`, som kan inneholde den.
 */

import { agentErr, agentOk, type AgentResult, type RemoteFileFetcher } from '../../agent/types'

const ALLOWED_HOSTS = ['chatgpt.com']
const ALLOWED_HOST_SUFFIXES = ['.oaiusercontent.com']

const TIMEOUT_MS = 20_000
const MAX_REDIRECTS = 3

/** Svarene som betyr at adressen er utløpt eller avvist, ikke at verten har et problem. */
const UNAVAILABLE_STATUSES = new Set([401, 403, 404, 410])
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export interface ClientFileOptions {
  fetch?: typeof fetch
  timeoutMs?: number
}

export function clientFileFetcher(options: ClientFileOptions = {}): RemoteFileFetcher {
  const { timeoutMs = TIMEOUT_MS } = options
  return async (address, maxBytes) => {
    const request = options.fetch ?? fetch
    // Gjelder hele overføringen, også lesingen av innholdet.
    const signal = AbortSignal.timeout(timeoutMs)
    let checked = checkAddress(address)
    let host = ''
    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        if (!checked.ok) return checked
        host = checked.value.hostname
        const response = await request(checked.value, { redirect: 'manual', cache: 'no-store', signal })
        if (REDIRECT_STATUSES.has(response.status)) {
          await response.body?.cancel()
          const location = response.headers.get('location')
          if (!location) return downloadFailed({ host, httpStatus: response.status })
          checked = checkAddress(location, checked.value)
          continue
        }
        if (!response.ok) {
          await response.body?.cancel()
          const details = { host, httpStatus: response.status }
          return UNAVAILABLE_STATUSES.has(response.status)
            ? agentErr(
                'FILE_UNAVAILABLE',
                'Den midlertidige adressen til filen virker ikke lenger. Lever samme fil på nytt i et nytt kall.',
                details,
              )
            : downloadFailed(details)
        }
        const bytes = await readCapped(response, maxBytes)
        return bytes
          ? agentOk(bytes)
          : agentErr('ASSET_TOO_LARGE', `Filen er for stor (maks ${maxBytes} byte).`, { maxByteSize: maxBytes })
      }
      return downloadFailed({ host, tooManyRedirects: true })
    } catch {
      return downloadFailed({ host, ...(signal.aborted ? { timedOut: true } : {}) })
    }
  }
}

export const fetchClientFile: RemoteFileFetcher = clientFileFetcher()

function checkAddress(raw: string, base?: URL): AgentResult<URL> {
  let url: URL
  try {
    url = new URL(raw, base)
  } catch {
    return invalidReference()
  }
  if (url.protocol !== 'https:') return invalidReference()
  const host = url.hostname
  const allowed =
    ALLOWED_HOSTS.includes(host) || ALLOWED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  if (!allowed || url.port !== '' || url.username !== '' || url.password !== '') {
    return agentErr(
      'FILE_HOST_NOT_ALLOWED',
      'Slaids henter bare filer ChatGPT selv har overført, ikke filer fra andre nettadresser.',
      { host },
    )
  }
  return agentOk(url)
}

function invalidReference(): AgentResult<never> {
  return agentErr(
    'FILE_REFERENCE_INVALID',
    'Filfeltet inneholder ikke en fil Slaids kan hente. Det fylles ut av ChatGPT når en fil fra samtalen legges ved kallet, og kan ikke skrives for hånd. Mobilappene støtter det ikke alltid; prøv i nettleseren.',
  )
}

function downloadFailed(details: Record<string, unknown>): AgentResult<never> {
  return agentErr(
    'FILE_DOWNLOAD_FAILED',
    'Filen kunne ikke hentes akkurat nå. Prøv samme kall på nytt.',
    details,
  )
}

/** Hele svaret, eller `null` så snart det er større enn grensen – uansett hva svaret sier om seg selv. */
async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  if (Number(response.headers.get('content-length') ?? 0) > maxBytes) {
    await response.body?.cancel()
    return null
  }
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = response.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}
