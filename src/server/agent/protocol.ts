/**
 * The wire contract: what an answer looks like, and which HTTP status it gets.
 *
 * `IMPLEMENTATION_PLAN.md` §44 asks for results an agent can act on from the
 * machine-readable parts alone. So every response is one of exactly two shapes,
 * the code is the same vocabulary the domain already speaks, and the status is
 * a second, coarser reading of that same code — never a third opinion.
 *
 * The status table is a total `Record` over every code on purpose: adding an
 * error code anywhere in the domain or in this layer stops the build here until
 * somebody decides what it means over HTTP. A default branch would instead have
 * quietly answered `500` for a new fit error, which an agent would read as "the
 * server is broken" rather than "shorten the text".
 */

import type { AgentError, AgentErrorCode } from '../../agent/types'

/** Failures that belong to the transport, not to Agent Core. */
export type TransportErrorCode =
  /** No token, a token that is not one, or one the database will not honour. */
  | 'UNAUTHENTICATED'
  /** A valid token without the authority this operation needs. */
  | 'FORBIDDEN_SCOPE'
  /** A browser origin that is not this deployment's. MCP only; see `mcp/endpoint.ts`. */
  | 'FORBIDDEN_ORIGIN'
  /** No such route. Not the same as `UNKNOWN_OPERATION`, which is a real route. */
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'UNSUPPORTED_CONTENT_TYPE'
  /** A protocol revision this deployment does not speak. MCP only; see `mcp/endpoint.ts`. */
  | 'UNSUPPORTED_PROTOCOL_VERSION'
  | 'REQUEST_TOO_LARGE'
  | 'MALFORMED_BODY'
  /** The deployment has no Supabase to act on; see `config.ts`. */
  | 'SERVER_NOT_CONFIGURED'
  /** Administration: a signed-in caller who is not an active administrator. */
  | 'FORBIDDEN'
  /** Administration: the address is already a Slaids user. */
  | 'ALREADY_MEMBER'
  /** Administration: the change would leave Slaids without an active administrator. */
  | 'LAST_ACTIVE_ADMIN'
  /** PDF-eksport: denne installasjonen har ingen nettleser å skrive ut med. */
  | 'PDF_UNAVAILABLE'
  /** PDF-eksport: utskriften feilet, og et nytt forsøk kan lykkes. */
  | 'PDF_FAILED'
  /** PDF-eksport: dekket har flere sider enn én eksport tegner. */
  | 'PDF_TOO_LARGE'
  /** PDF-eksport: en fil dekket bruker, mangler. */
  | 'PDF_ASSET_MISSING'
  /** PDF-eksport: serveren lager allerede så mange PDF-er den tåler samtidig. */
  | 'PDF_BUSY'

export type ApiErrorCode = AgentErrorCode | TransportErrorCode

export interface ApiError {
  code: ApiErrorCode
  message: string
  details?: Record<string, unknown>
}

export type ApiResponseBody =
  | {
      ok: true
      operation?: string
      /**
       * The reading this answer produced, lifted out of `data` where there is
       * one. Copied rather than moved: an agent that reads the envelope and an
       * agent that reads the operation's own result both find it.
       */
      revision?: string
      data: unknown
    }
  | { ok: false; operation?: string; error: ApiError }

/**
 * Code → status.
 *
 *  - `409 CONFLICT` is the one §44 names explicitly: a stale write has to be
 *    something an agent can branch on without parsing prose, and it is the
 *    signal to read again before retrying.
 *  - `422` is the bulk of the domain: the request was understood and the rules
 *    refused it. Content that does not fit is the archetype — nothing about the
 *    request was malformed, and retrying it unchanged will fail again.
 *  - `400` is reserved for a request that was wrong on its face, so an agent
 *    can tell "I sent nonsense" from "Slaids said no".
 *  - `502` for a store that did not answer, never `500`: the API is up, the
 *    thing behind it is not, and retrying later is reasonable.
 */
export const HTTP_STATUS: Record<ApiErrorCode, number> = {
  // Transport
  UNAUTHENTICATED: 401,
  FORBIDDEN_SCOPE: 403,
  FORBIDDEN_ORIGIN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  UNSUPPORTED_CONTENT_TYPE: 415,
  UNSUPPORTED_PROTOCOL_VERSION: 400,
  REQUEST_TOO_LARGE: 413,
  MALFORMED_BODY: 400,
  SERVER_NOT_CONFIGURED: 503,
  FORBIDDEN: 403,
  ALREADY_MEMBER: 409,
  LAST_ACTIVE_ADMIN: 409,
  // PDF-eksporten følger forhåndsvisningen: 501 betyr «ikke her», 502 «prøv
  // igjen». 503 med Retry-After betyr at serveren er opptatt akkurat nå.
  PDF_UNAVAILABLE: 501,
  PDF_FAILED: 502,
  PDF_TOO_LARGE: 413,
  PDF_ASSET_MISSING: 422,
  PDF_BUSY: 503,

  // Agent Core
  UNKNOWN_OPERATION: 404,
  INVALID_INPUT: 400,
  PRESENTATION_NOT_FOUND: 404,
  FOLDER_NOT_FOUND: 404,
  STORAGE_FAILED: 502,
  CONFLICT: 409,
  SHARING_UNAVAILABLE: 501,
  THEME_TEMPLATES_UNAVAILABLE: 501,
  THEME_TEMPLATE_NOT_FOUND: 404,
  GRADIENT_LIBRARY_UNAVAILABLE: 501,
  GRADIENT_NOT_FOUND: 404,
  // Two codes for the preview, because they call for two different next moves.
  // `501` is this deployment saying it does not draw previews at all, so an
  // agent should stop asking and carry on; `502` is the renderer behind the API
  // failing, which is worth retrying — the same distinction, and the same two
  // statuses, as `SHARING_UNAVAILABLE` against `STORAGE_FAILED`.
  PREVIEW_UNAVAILABLE: 501,
  PREVIEW_FAILED: 502,
  // Filoverføringen: 501 betyr «ikke her», 422 at filen må leveres på nytt eller
  // på en annen måte, 502 at samme kall kan prøves igjen.
  FILE_TRANSFER_UNAVAILABLE: 501,
  FILE_REFERENCE_INVALID: 400,
  FILE_HOST_NOT_ALLOWED: 422,
  FILE_UNAVAILABLE: 422,
  FILE_DOWNLOAD_FAILED: 502,
  INTERNAL_ERROR: 500,

  // Domain — addressing
  SLIDE_NOT_FOUND: 404,
  NODE_NOT_FOUND: 404,
  SUBFIELD_NOT_FOUND: 404,
  REFERENCE_NOT_FOUND: 404,
  ASSET_NOT_FOUND: 404,
  SANDBOX_ITEM_NOT_FOUND: 404,

  // Domain — the request itself was wrong
  //
  // Naming a section where a zone command needs a slide with zones, or a
  // content slide where a section command needs a section, is a mistake about
  // *which page* rather than about which deck: the id exists, it just does not
  // hold what was asked for. `404` would tell an agent to look for a slide that
  // is right there.
  NOT_A_CONTENT_SLIDE: 400,
  NOT_A_SECTION_SLIDE: 400,
  NOT_AN_INTERACTIVE_SLIDE: 400,
  NOT_A_VIDEO_SLIDE: 400,
  INVALID_ARGUMENT: 400,
  // A file that is not a usable miniapp is a request wrong on its face, like
  // an SVG that is not an SVG; one over the per-slide limit is too large the
  // way an asset is, and one the deck has no room for is a rule saying no.
  INVALID_INTERACTIVE_FILE: 400,
  INTERACTIVE_HTML_TOO_LARGE: 413,
  // En videolenke Slaids ikke kan lese som én YouTube- eller Vimeo-video, eller tider som
  // ikke henger sammen, er feil i selve forespørselen – som en ugyldig miniapp.
  INVALID_VIDEO: 400,
  INVALID_WEIGHTS: 400,
  INVALID_CHILD_COUNT: 400,
  INVALID_CONTENT: 400,
  REFERENCE_INVALID: 400,
  SLIDE_INDEX_OUT_OF_RANGE: 400,
  INVALID_SVG: 400,
  INVALID_IMAGE: 400,
  ASSET_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  UNSAFE_SVG: 422,

  // Domain — understood, and refused by the rules
  //
  // A deck opens with a section, so a delete or a move that would leave a
  // content slide first is refused whole: the request was understood, and the
  // rule said no.
  FIRST_SLIDE_MUST_BE_SECTION: 422,
  INTERACTIVE_BUDGET_EXCEEDED: 422,
  CONTENT_DOES_NOT_FIT: 422,
  ZONE_TOO_SMALL: 422,
  NEGATIVE_SPACE_CANNOT_MERGE: 422,
  INVALID_TRANSITION: 422,
  INVALID_SLIDE_START: 422,
  INVALID_KEYFRAMES: 422,
  KEYFRAME_NOT_FOUND: 404,
  INVALID_KEYFRAME_PRESET: 422,
  KEYFRAME_PRESET_NOT_FOUND: 404,
  // The request named a file that exists and a rule refused it, so it belongs
  // with the rest of `422` rather than with `409`: nothing raced, and reading
  // again changes nothing. The way forward is to stop showing the file.
  ASSET_IN_USE: 422,
  NODE_NOT_LEAF: 422,
  NODE_NOT_SPLIT: 422,
  ROOT_CANNOT_BE_DELETED: 422,
  CANNOT_DELETE_LAST_SLIDE: 422,
  TITLE_ALREADY_PRESENT: 422,
  TITLE_ABSENT: 422,
  TARGET_OCCUPIED: 409,
  TARGET_EMPTY: 409,
}

export function statusFor(code: ApiErrorCode): number {
  return HTTP_STATUS[code] ?? 500
}

/**
 * Headers every answer carries.
 *
 * `Access-Control-Allow-Origin: *` without credentials is the right pair for a
 * bearer-token API: there is no cookie and no session for another site to ride
 * on, so a page that has no token gains nothing from being allowed to ask. What
 * would be wrong is allowing credentials, and that is exactly what is absent.
 */
export function agentApiHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    // `mcp-*` are the Streamable HTTP transport's own headers. A browser MCP
    // client sends them, so a preflight that did not name them would fail before
    // the request the endpoint would have answered with a plain `405`.
    'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
    // A picture's metadata travels in headers, and a browser sees none of them
    // unless they are named here: without this, a browser-based caller would get
    // the PNG and lose the revision it needs to write against.
    'Access-Control-Expose-Headers':
      'x-slaids-operation, x-slaids-revision, www-authenticate, content-disposition, x-slaids-pdf-pages, x-slaids-pdf-fonts-ready',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
    ...extra,
  }
}

export function jsonResponse(body: ApiResponseBody, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: agentApiHeaders({ 'Content-Type': 'application/json; charset=utf-8', ...extra }),
  })
}

/**
 * An answer that *is* a picture.
 *
 * The one operation that produces one answers with the bytes rather than with a
 * JSON envelope wrapped around a base64 string, because that string is several
 * hundred kilobytes of the response and the caller has to decode it before it is
 * an image again. `Content-Type` says which of the two shapes arrived, so a
 * client needs no flag and no guessing; the envelope is still available to
 * anyone who asks for it with `Accept: application/json`.
 *
 * The header carries the two things the picture cannot: which operation
 * answered, and the reading it shows — so an agent can render and then write
 * against that revision without a second request.
 */
export function imageResponse(
  bytes: Uint8Array,
  mimeType: string,
  options: { operation: string; revision?: string; extraHeaders?: Record<string, string> } = {
    operation: '',
  },
): Response {
  return new Response(bytes.slice().buffer as ArrayBuffer, {
    status: 200,
    headers: agentApiHeaders({
      'Content-Type': mimeType,
      'Content-Length': String(bytes.byteLength),
      ...(options.operation ? { 'X-Slaids-Operation': options.operation } : {}),
      ...(options.revision ? { 'X-Slaids-Revision': options.revision } : {}),
      ...options.extraHeaders,
    }),
  })
}

/**
 * Whether the caller asked for the envelope rather than the bytes.
 *
 * Only an explicit mention of `application/json` counts. A wildcard Accept —
 * what every default HTTP client sends — means "whatever you have", and what a
 * preview operation has is a picture.
 */
export function prefersJsonResult(accept: string | null): boolean {
  return accept !== null && /(?:^|,)\s*application\/json\b/i.test(accept)
}

/**
 * One sentence for every reason a token is not accepted.
 *
 * Missing, malformed, unknown, revoked and expired all answer the same thing.
 * Which one it was is in the server's own log and, where a token was actually
 * identified, in the audit — but never in the response: an endpoint that tells a
 * caller "that token exists, it is just revoked" is an endpoint that answers
 * questions on behalf of whoever stole it.
 *
 * It lives here, next to the status table, because two transports refuse with
 * it. REST refuses every route this way; MCP refuses the one message kind that
 * can reach a deck. A second sentence written next to the second transport
 * would be a second thing a probe could tell the two of them apart by.
 */
export function unauthenticatedError(): ApiError {
  return {
    code: 'UNAUTHENTICATED',
    message:
      'Mangler en gyldig legitimasjon. Send enten et agenttoken som «Authorization: Bearer slaids_at_…» – de lages og trekkes tilbake i Slaids-biblioteket – eller et OAuth-token fra autorisasjonsserveren WWW-Authenticate peker på.',
  }
}

/** The protection space every Slaids credential belongs to. One API, one realm. */
export const AGENT_REALM = 'slaids-agent'

/**
 * The 401 itself, with the challenge RFC 6750 asks for.
 *
 * The challenge is built by the caller rather than here, and that is the whole
 * change OAuth made to this function: whether there is an authorization server
 * to point at is a fact about the *deployment*, not about the API, and the
 * `resource_metadata` parameter RFC 9728 §5.1 defines must only be sent when
 * the document it names exists. A deployment with no OAuth configured still
 * gets the bare `Bearer realm="slaids-agent"` this always sent.
 *
 * MCP's authorization specification is explicitly optional, and the half of it
 * that binds here is the error table — 401 when a token is required or invalid,
 * 403 when the scopes are short — which is what this and `FORBIDDEN_SCOPE` are.
 */
export function unauthenticatedResponse(challenge?: string): Response {
  return errorResponse(unauthenticatedError(), {
    extraHeaders: { 'WWW-Authenticate': challenge ?? `Bearer realm="${AGENT_REALM}"` },
  })
}

export function errorResponse(
  error: ApiError,
  options: { operation?: string; extraHeaders?: Record<string, string> } = {},
): Response {
  return jsonResponse(
    { ok: false, ...(options.operation ? { operation: options.operation } : {}), error },
    statusFor(error.code),
    options.extraHeaders,
  )
}

/** An Agent Core error, unchanged, as an API error. Codes pass straight through. */
export function fromAgentError(error: AgentError): ApiError {
  return { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) }
}

/** The revision an operation's result reports, when it reports one. */
export function revisionOf(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined
  const revision = (data as { revision?: unknown }).revision
  return typeof revision === 'string' ? revision : undefined
}
