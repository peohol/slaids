/**
 * «Slett ubrukte filer», bestilt fra appen.
 *
 * `POST /api/agent/v1/files/delete-unused` med
 * `{ "presentationId": "…", "assetIds": ["…"] }`. Rekkefølgen er PDF-eksportens:
 *
 *  1. kalleren viser tilgangstokenet fra sin vanlige innlogging, og Supabase
 *     Auth sier hvem det er. Agenttokens og delegeringer avvises;
 *  2. kalleren må være en aktiv Slaids-bruker;
 *  3. agentoperasjonen `delete_unused_assets` kjøres med et lager låst til
 *     kalleren som eier, så en id kan bare peke på brukerens egne presentasjoner.
 *
 * Det er nettopp poenget at det er serveren som avgjør. Listen fra appen er
 * bare filene brukeren har sett og bekreftet; operasjonen leser det lagrede
 * dokumentet på nytt, tar bare ut filer ingenting viser *nå*, og lagrer med
 * vakt mot samtidige endringer før en eneste byte slettes. Agenter gjør det
 * samme gjennom REST og MCP, med samme operasjon og samme regel.
 */

import type { AgentContext } from '../../agent/types'
import { AGENT_API_BASE_PATH, FILE_CLEANUP_PATH } from '../../routing'
import { readBody } from '../agent/body'
import { performOperation } from '../agent/invoke'
import { errorResponse, jsonResponse, type ApiError } from '../agent/protocol'
import { authenticateSession, type SessionUserResolver } from '../session'

/** Adressen slik agentruteren ser den: etter grunnadressen. */
export const FILE_CLEANUP_SUBPATH = FILE_CLEANUP_PATH.slice(AGENT_API_BASE_PATH.length)

/** Operasjonen appen kjører. */
const OPERATION = 'delete_unused_assets'

/** En forespørsel er en id og en liste fil-id-er. */
const MAX_BODY_BYTES = 128 * 1024

export interface FileCleanupDeps {
  sessionUser: SessionUserResolver
  /** Om brukeren står som aktiv på Slaids' tilgangsliste. */
  isActiveUser(userId: string): Promise<boolean>
  /** Agent Core-konteksten for brukeren, med lageret låst til brukeren som eier. */
  contextFor(userId: string): AgentContext
}

const UNAUTHENTICATED: ApiError = {
  code: 'UNAUTHENTICATED',
  message: 'Logg inn i Slaids på nytt for å slette filer.',
}

const FORBIDDEN: ApiError = {
  code: 'FORBIDDEN',
  message: 'Bare aktive Slaids-brukere kan slette filer.',
}

const MALFORMED: ApiError = {
  code: 'MALFORMED_BODY',
  message: 'Forventet { "presentationId": "…", "assetIds": ["…"] }.',
}

export async function handleFileCleanupRequest(deps: FileCleanupDeps, request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return errorResponse(
      { code: 'METHOD_NOT_ALLOWED', message: 'Bruk POST på denne adressen.' },
      { extraHeaders: { Allow: 'POST' } },
    )
  }

  const userId = await authenticateSession(deps.sessionUser, request, 'slaids-files')
  if (userId === null) return errorResponse(UNAUTHENTICATED)

  const body = await readBody(request, { maxRequestBytes: MAX_BODY_BYTES })
  if (!body.ok) return errorResponse(body.error)
  const input = cleanupInputIn(body.bytes)
  if (input === null) return errorResponse(MALFORMED)

  try {
    if (!(await deps.isActiveUser(userId))) return errorResponse(FORBIDDEN)
  } catch (error) {
    console.error('slaids-files: kunne ikke lese tilgangslisten', error)
    return errorResponse({ code: 'STORAGE_FAILED', message: 'Fikk ikke sjekket tilgangen. Prøv igjen om litt.' })
  }

  // Operasjonens egen validering og feilkoder gjelder uendret: en ugyldig id er
  // `INVALID_INPUT`, en samtidig endring `CONFLICT`, akkurat som over REST.
  const outcome = await performOperation(deps.contextFor(userId), OPERATION, input)
  if (outcome.error) return errorResponse(outcome.error, { operation: OPERATION })
  return jsonResponse(
    { ok: true, operation: OPERATION, ...(outcome.revision ? { revision: outcome.revision } : {}), data: outcome.data },
    200,
  )
}

/** Bare de to feltene sendes videre; alt annet i kroppen ignoreres. */
function cleanupInputIn(bytes: Uint8Array): { presentationId: string; assetIds: unknown } | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (!value || typeof value !== 'object') return null
    const { presentationId, assetIds } = value as Record<string, unknown>
    if (typeof presentationId !== 'string' || !Array.isArray(assetIds)) return null
    return { presentationId, assetIds }
  } catch {
    return null
  }
}
