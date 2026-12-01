/**
 * PDF-eksport tegnet på serveren, bestilt fra appen (prøveversjon).
 *
 * `POST /api/agent/v1/export/pdf` med `{ "presentationId": "…" }` svarer med
 * selve PDF-filen. Rekkefølgen er den samme som i administrasjonen, og ingenting
 * tegnes før alle tre er avgjort:
 *
 *  1. kalleren viser tilgangstokenet fra sin vanlige innlogging, og Supabase
 *     Auth sier hvem det er. Agenttokens og delegeringer avvises;
 *  2. kalleren må være en aktiv Slaids-bruker;
 *  3. presentasjonen leses fra kallerens egne presentasjoner, aldri fra en id
 *     forespørselen kan peke på hos noen andre.
 *
 * Tegningen er serverens dyreste arbeid. Én instans tegner og sender derfor
 * høyst `MAX_CONCURRENT_EXPORTS` PDF-er samtidig, og flere svarer `PDF_BUSY`
 * med `Retry-After`. Plassen holdes så lenge arbeidet faktisk pågår: til
 * tegningen er ferdig eller avbrutt og fanen lukket, og deretter til filen er
 * sendt, avbrutt av mottakeren eller har ligget ulest i `STREAM_IDLE_MS`. Hvor
 * mye hver eksport får bruke, står i `SERVER_PDF_LIMITS`, og at en PDF aldri
 * tegnes samtidig med forhåndsvisningene, sørger `src/render/gate.ts` for.
 *
 * Filen sendes som en strøm. Vercel kutter ferdigbufrede svar ved 4,5 MB, men
 * ikke strømmede, og et dekk med fotografier blir fort større enn det.
 */

import type { PreviewAssetReader } from '../../agent/preview'
import type { CitationStyle } from '../../domain/references'
import type { Presentation } from '../../domain/types'
import type { DeckPdfRenderer } from '../../export/deckPdf'
import { AGENT_API_BASE_PATH, PDF_EXPORT_PATH } from '../../routing'
import { readBody } from '../agent/body'
import { agentApiHeaders, errorResponse, type ApiError } from '../agent/protocol'
import { authenticateSession, type SessionUserResolver } from '../session'

/** PDF-adressen slik agentruteren ser den: etter grunnadressen. */
export const PDF_EXPORT_SUBPATH = PDF_EXPORT_PATH.slice(AGENT_API_BASE_PATH.length)

/** Tegn i det foreslåtte filnavnet, før `.pdf`. */
const MAX_FILE_NAME_CHARS = 120

/** En forespørsel er én presentasjons-id. */
const MAX_BODY_BYTES = 4 * 1024

/**
 * Samtidige eksporter per serverinstans. Hver av dem har en nettleserfane med
 * hele dekket lagt ut: det største testdekket (48 sider med mange bilder) brukte
 * om lag 1,5 GB, og funksjonen har 2 GB minne, delt med forhåndsvisningene.
 */
export const MAX_CONCURRENT_EXPORTS = 1

/**
 * Lengste tid tegningen får. Da avbrytes den, nettleserfanen lukkes, og plassen
 * frigjøres når det er gjort. Kortere enn funksjonens egen grense (300 s i
 * `vercel.json`), så svaret blir en lesbar feil.
 */
export const RENDER_DEADLINE_MS = 240_000

/**
 * Hvor lenge en ferdig PDF venter på at mottakeren leser videre. Står strømmen
 * stille lenger, avsluttes den med en feil, filen slippes og plassen frigjøres.
 */
export const STREAM_IDLE_MS = 60_000

/** Bytes per bit av strømmen. */
const CHUNK_BYTES = 256 * 1024

export interface PdfExportSource {
  presentation: Presentation
  citationStyle?: CitationStyle
  includeReferencesInProgress?: boolean
  assets: PreviewAssetReader
}

export interface PdfExportDeps {
  sessionUser: SessionUserResolver
  /** Om brukeren står som aktiv på Slaids' tilgangsliste. */
  isActiveUser(userId: string): Promise<boolean>
  /** Brukerens egen presentasjon med visningsvalg og filer, eller `null`. */
  load(userId: string, presentationId: string): Promise<PdfExportSource | null>
  render: DeckPdfRenderer
}

const UNAUTHENTICATED: ApiError = {
  code: 'UNAUTHENTICATED',
  message: 'Logg inn i Slaids på nytt for å lage PDF.',
}

const FORBIDDEN: ApiError = {
  code: 'FORBIDDEN',
  message: 'Bare aktive Slaids-brukere kan lage PDF.',
}

const NOT_FOUND: ApiError = {
  code: 'PRESENTATION_NOT_FOUND',
  message: 'Fant ikke presentasjonen.',
}

const ABORTED: ApiError = {
  code: 'PDF_FAILED',
  message: 'Forespørselen ble avbrutt før PDF-en ble laget.',
}

const BUSY: ApiError = {
  code: 'PDF_BUSY',
  message: 'Serveren lager andre PDF-er akkurat nå. Prøv igjen om et halvt minutt.',
}

/** Eksportene som holder en plass i denne instansen; se `MAX_CONCURRENT_EXPORTS`. */
const active = new Set<symbol>()

export async function handlePdfExportRequest(deps: PdfExportDeps, request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return errorResponse(
      { code: 'METHOD_NOT_ALLOWED', message: 'Bruk POST på denne adressen.' },
      { extraHeaders: { Allow: 'POST' } },
    )
  }

  const userId = await authenticateSession(deps.sessionUser, request, 'slaids-pdf')
  if (userId === null) return errorResponse(UNAUTHENTICATED)

  const body = await readBody(request, { maxRequestBytes: MAX_BODY_BYTES })
  if (!body.ok) return errorResponse(body.error)
  const presentationId = presentationIdIn(body.bytes)
  if (presentationId === null) {
    return errorResponse({ code: 'MALFORMED_BODY', message: 'Forventet { "presentationId": "…" }.' })
  }

  let source: PdfExportSource | null
  try {
    if (!(await deps.isActiveUser(userId))) return errorResponse(FORBIDDEN)
    source = await deps.load(userId, presentationId)
  } catch (error) {
    console.error('slaids-pdf: kunne ikke lese presentasjonen', error)
    return errorResponse({ code: 'STORAGE_FAILED', message: 'Fikk ikke lest presentasjonen. Prøv igjen om litt.' })
  }
  if (!source) return errorResponse(NOT_FOUND)
  // Mottakeren kan ha gått mens innloggingen og oppslaget pågikk.
  if (request.signal?.aborted) return errorResponse(ABORTED)

  if (active.size >= MAX_CONCURRENT_EXPORTS) {
    return errorResponse(BUSY, { extraHeaders: { 'Retry-After': '30' } })
  }
  // Plassen holdes til den ferdige PDF-en er sendt eller forespørselen er
  // avbrutt, ikke bare til den er tegnet: filen ligger i minnet til da.
  const release = holdSlot()
  // Går mottakeren, eller er fristen ute, avbrytes tegningen og fanen lukkes.
  // Plassen gis likevel ikke fra seg før tegningen faktisk har stoppet.
  const abort = new AbortController()
  const stop = () => abort.abort()
  const deadline = setTimeout(stop, RENDER_DEADLINE_MS)
  request.signal?.addEventListener('abort', stop, { once: true })
  if (request.signal?.aborted) stop()
  let outcome
  try {
    outcome = await deps.render({ ...source, signal: abort.signal })
  } catch (error) {
    release()
    throw error
  } finally {
    clearTimeout(deadline)
    request.signal?.removeEventListener('abort', stop)
  }
  if (!outcome.ok) {
    release()
    return errorResponse(
      { code: outcome.error.code, message: outcome.error.message },
      outcome.error.code === 'PDF_BUSY' ? { extraHeaders: { 'Retry-After': '30' } } : {},
    )
  }

  const { bytes, pageCount, fontsReady } = outcome.value
  return new Response(chunked(bytes, release, STREAM_IDLE_MS), {
    status: 200,
    headers: agentApiHeaders({
      'Content-Type': 'application/pdf',
      'Content-Length': String(bytes.byteLength),
      'Content-Disposition': contentDisposition(source.presentation.title),
      'X-Slaids-Pdf-Pages': String(pageCount),
      'X-Slaids-Pdf-Fonts-Ready': String(fontsReady),
    }),
  })
}

/**
 * Ta en plass, og få tilbake funksjonen som gir den fra seg – én gang, uansett
 * hvor mange ganger den kalles. Ingen klokke frigjør den: det gjør bare
 * arbeidet selv når det er ferdig eller har stoppet.
 */
function holdSlot(): () => void {
  const slot = Symbol('pdf-export')
  active.add(slot)
  return () => active.delete(slot)
}

/** Test seam: glem tellingen, som en kald start. */
export function resetPdfExportConcurrency(): void {
  active.clear()
}

function presentationIdIn(bytes: Uint8Array): string | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (!value || typeof value !== 'object') return null
    const id = (value as Record<string, unknown>).presentationId
    return typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : null
  } catch {
    return null
  }
}

/**
 * Filen som en strøm. `done` kalles én gang: når alt er lest, når mottakeren
 * avbryter, eller når ingen har lest på `idleMs` – da avsluttes strømmen med en
 * feil, og filen holdes ikke lenger.
 */
function chunked(bytes: Uint8Array, done: () => void, idleMs: number): ReadableStream<Uint8Array> {
  let remaining: Uint8Array | null = bytes
  let offset = 0
  let idle: ReturnType<typeof setTimeout> | undefined
  const finish = () => {
    clearTimeout(idle)
    remaining = null
    done()
  }
  const watch = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    clearTimeout(idle)
    idle = setTimeout(() => {
      if (!remaining) return
      finish()
      controller.error(new Error('PDF-en ble ikke lest ferdig i tide.'))
    }, idleMs)
  }
  return new ReadableStream<Uint8Array>({
    start: watch,
    pull(controller) {
      if (!remaining) return
      if (offset >= remaining.byteLength) {
        controller.close()
        finish()
        return
      }
      controller.enqueue(remaining.slice(offset, offset + CHUNK_BYTES))
      offset += CHUNK_BYTES
      watch(controller)
    },
    cancel: finish,
  })
}

/**
 * Filnavnet nettleseren foreslår: presentasjonens tittel. Et ASCII-navn for
 * eldre klienter, og det fulle navnet etter RFC 5987 for alle andre.
 *
 * Tittelen kuttes på hele tegn, så en emoji aldri deles i to, og ASCII-navnet
 * renses etter normaliseringen, fordi den kan lage nye anførselstegn og
 * skråstreker (fullbredde «＂» blir «"»).
 */
export function contentDisposition(title: string): string {
  const base = safeFileName(Array.from(safeFileName(title)).slice(0, MAX_FILE_NAME_CHARS).join('')) || 'presentasjon'
  const ascii = safeFileName(base.normalize('NFKD').replace(/[^\x20-\x7e]/g, '')) || 'presentasjon'
  return `attachment; filename="${ascii}.pdf"; filename*=UTF-8''${encodeURIComponent(`${base}.pdf`)}`
}

/** Tegn et filnavn ikke kan ha, ensomme surrogater og overflødige mellomrom bort. */
function safeFileName(name: string): string {
  return name
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, ' ')
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
