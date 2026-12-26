/**
 * The agent API's side of Supabase: the only impure part of this layer.
 *
 * Three things live here, and each of them is a round trip the rules in the
 * neighbouring files deliberately do not know how to make:
 *
 *  - the server-side client, built from the secret key. It bypasses row level
 *    security, which is exactly why the repository it feeds is pinned to the
 *    token's owner and filters every query on it. Nothing here ever takes an
 *    owner from a caller.
 *  - looking a presented token up by its hash, checking that its owner is an
 *    active Slaids user, and marking it used;
 *  - writing one audit row per call.
 *
 * The client is memoised at module scope so a warm serverless instance reuses
 * it. The *repository* deliberately is not: it remembers which database version
 * each reading came from, and that memory is what makes a guarded save a guard.
 * Sharing it between requests would let one request's write be guarded by
 * another request's reading, which is the exact overwrite the guard exists to
 * stop.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { SlidePreviewRenderer } from '../../agent/preview'
import type { AgentContext } from '../../agent/types'
import { AGENT_AUDIT_TABLE, hashAgentToken } from '../../persistence/agentTokens'
import type { SupabaseAgentTokens } from '../../persistence/agentTokens'
import { SupabaseSlaidsRepository } from '../../persistence/supabaseRepository'
import { fetchClientFile } from '../files/clientFile'
import { sharpRasterProcess } from '../files/raster'
import type { AgentAuditRecord, AgentAuditSink } from './audit'
import type { AgentApiConfig } from './config'
import { JwksCache, authenticateOAuthToken, type OAuthResourceConfig } from './oauth'
import {
  admitActiveOwner,
  tokenValidity,
  type AgentPrincipal,
  type AuthOutcome,
  type OwnerAccessLookup,
} from './tokens'

export function createServerClient(config: AgentApiConfig): SupabaseClient {
  return createClient(config.supabaseUrl, config.secretKey, {
    // There is no browser here and no session to keep: the agent token is the
    // credential, and it is presented on every request.
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

/**
 * Resolve a presented token.
 *
 * The lookup is by hash, which is both the security property and the reason
 * this is a single indexed equality: nothing compares two secrets in
 * JavaScript, so there is no timing signal to read.
 *
 * A token that is valid is still only as good as its owner's place on the
 * access list: a deactivated owner's tokens stop on the next call, without the
 * owner — or an administrator — having to revoke them one by one. Reactivation
 * brings them back, exactly as they were.
 *
 * `last_used_at` is written only for a token that was accepted, and a failure to
 * write it is swallowed: the owner losing a timestamp is a smaller problem than
 * an agent losing a request over bookkeeping.
 */
export async function authenticateAgentToken(
  tokens: SupabaseAgentTokens,
  ownerAccess: OwnerAccessLookup,
  presentedToken: string,
  now: Date,
): Promise<AuthOutcome> {
  let outcome: AuthOutcome
  try {
    outcome = tokenValidity(await tokens.findByHash(await hashAgentToken(presentedToken)), now)
  } catch (error) {
    // A store that did not answer is not a caller who presented a bad token,
    // and the log should say so — but the answer outward is the same 401, so a
    // probe cannot tell the difference either.
    console.error('slaids-agent: kunne ikke slå opp agenttokenet', error)
    return { ok: false, reason: 'unavailable' }
  }
  outcome = await admitActiveOwner(outcome, ownerAccess)

  if (outcome.ok && outcome.principal.kind === 'agent_token') {
    try {
      await tokens.touch(outcome.principal.tokenId, now)
    } catch (error) {
      console.warn('slaids-agent: kunne ikke oppdatere last_used_at', error)
    }
  }
  return outcome
}

/**
 * Resolving an OAuth access token.
 *
 * The mirror of `authenticateAgentToken`, and deliberately shaped the same way:
 * one function that turns a presented credential into an outcome, with the
 * round trip it needs held behind it. The round trip here is the authorization
 * server's key set rather than a database, and `JwksCache` keeps it to roughly
 * one fetch per warm instance — the verification itself is local, so a token
 * costs no network at all in the ordinary case.
 *
 * The owner check is the same one an agent token passes, and it is what makes
 * OAuth safe to offer on a Supabase project other apps share: the
 * authorization server will mint a token for any of its users, and only the
 * access list says which of them are Slaids users, and active ones. A
 * deactivated owner's grant is not revoked at the authorization server — Slaids
 * cannot reach it — but every token it yields is refused here.
 *
 * There is no `touch` counterpart. An OAuth token is the authorization server's
 * to account for, it expires on its own within the hour, and Slaids has no row
 * for it to update.
 */
export function oauthAuthenticator(
  config: OAuthResourceConfig,
  ownerAccess: OwnerAccessLookup,
  now: () => Date,
  jwks: JwksCache = new JwksCache(config.jwksUri),
): (presentedToken: string) => Promise<AuthOutcome> {
  return async (presentedToken) =>
    admitActiveOwner(
      await authenticateOAuthToken({ token: presentedToken, config, jwks, now: now() }),
      ownerAccess,
    )
}

/**
 * Agent Core's context for one request.
 *
 * A fresh repository every time, pinned to the token's owner. It is the same
 * class the editor uses, with the same commands and the same fit checkers
 * underneath — an agent gets Slaids' rules because it is Slaids' code, not
 * because the REST layer reimplements them.
 *
 * `sharing`, `themeTemplates` and the gradient library are the same object:
 * `SupabaseSlaidsRepository` implements all four interfaces, and publishing
 * needs the public backend that only exists here. The library takes its owner
 * explicitly on every call, so it is handed the token's owner here.
 */
export function agentContextFor(
  client: SupabaseClient,
  /** Bare eieren brukes: appens egne kall (`../files/cleanup.ts`) har ingen agent. */
  principal: Pick<AgentPrincipal, 'ownerId'>,
  /**
   * The preview renderer, when the deployment has one.
   *
   * Passed in rather than built here for the reason the whole layer is built
   * this way: drawing a slide means React, the app's stylesheets and a browser,
   * and this file may not import any of them (`boundary.test.ts`). It is one
   * object shared between requests — a browser is expensive to start and holds
   * no per-caller state — while the repository stays per-request, because its
   * version bookkeeping is what makes a guarded save a guard.
   */
  preview?: SlidePreviewRenderer,
): AgentContext {
  const repository = new SupabaseSlaidsRepository(() => client, principal.ownerId)
  return {
    repository,
    sharing: repository,
    themeTemplates: repository,
    gradientLibrary: { repository, owner: principal.ownerId },
    fetchFile: fetchClientFile,
    processRaster: sharpRasterProcess,
    ...(preview ? { preview } : {}),
  }
}

/**
 * One row per call.
 *
 * The insert lists the columns explicitly, from a record whose shape is fixed in
 * `audit.ts`. There is no `payload` column and no object spread that could grow
 * one — which is what keeps §44's "ikke logg slideinnhold, binærfiler eller
 * komplette payloads" a property of the schema rather than a habit.
 */
export function supabaseAuditSink(client: SupabaseClient): AgentAuditSink {
  return {
    async record(entry: AgentAuditRecord): Promise<void> {
      const { error } = await client.from(AGENT_AUDIT_TABLE).insert({
        owner_id: entry.ownerId,
        principal_kind: entry.principalKind,
        token_id: entry.tokenId,
        token_name: entry.tokenName,
        client_id: entry.clientId,
        at: entry.at,
        operation: entry.operation,
        presentation_id: entry.presentationId,
        success: entry.success,
        error_code: entry.errorCode,
        status: entry.status,
        duration_ms: entry.durationMs,
      })
      if (error) throw new Error(error.message)
    },
  }
}
