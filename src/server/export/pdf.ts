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
 * Tegningen er serverens dyreste arbeid. Én instans tegner derfor høyst
 * `MAX_CONCURRENT_EXPORTS` PDF-er samtidig, og flere svarer `PDF_BUSY` med
 * `Retry-After` i stedet for å sulte ut forhåndsvisningene til agentene.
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

/** En forespørsel er én presentasjons-id. */
const MAX_BODY_BYTES = 4 * 1024

/**
 * Samtidige eksporter per serverinstans. Hver av dem har en nettleserfane med
 * hele dekket lagt ut: det største testdekket (48 sider med mange bilder) brukte
 * om lag 1,5 GB, og funksjonen har 2 GB minne, delt med forhåndsvisningene.
 */
export const MAX_CONCURRENT_EXPORTS = 1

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

const BUSY: ApiError = {
  code: 'PDF_BUSY',
  message: 'Serveren lager andre PDF-er akkurat nå. Prøv igjen om et halvt minutt.',
}

/** Teller per instans; se `MAX_CONCURRENT_EXPORTS`. */
let running = 0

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

  if (running >= MAX_CONCURRENT_EXPORTS) {
    return errorResponse(BUSY, { extraHeaders: { 'Retry-After': '30' } })
  }
  running += 1
  let outcome
  try {
    outcome = await deps.render(source)
  } finally {
    running -= 1
  }
  if (!outcome.ok) return errorResponse({ code: outcome.error.code, message: outcome.error.message })

  const { bytes, pageCount, fontsReady } = outcome.value
  return new Response(chunked(bytes), {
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

/** Test seam: glem tellingen, som en kald start. */
export function resetPdfExportConcurrency(): void {
  running = 0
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

function chunked(bytes: Uint8Array): ReadableStream<Uint8Array> {
  let offset = 0
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close()
        return
      }
      controller.enqueue(bytes.slice(offset, offset + CHUNK_BYTES))
      offset += CHUNK_BYTES
    },
  })
}

/**
 * Filnavnet nettleseren foreslår: presentasjonens tittel. Et ASCII-navn for
 * eldre klienter, og det fulle navnet etter RFC 5987 for alle andre.
 */
export function contentDisposition(title: string): string {
  const base = title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'presentasjon'
  const ascii = base.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim() || 'presentasjon'
  return `attachment; filename="${ascii}.pdf"; filename*=UTF-8''${encodeURIComponent(`${base}.pdf`)}`
}
