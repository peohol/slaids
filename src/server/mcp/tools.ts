/**
 * The tool catalogue, which is the operation catalogue with a prefix on it.
 *
 * §44 asks for MCP to be an adapter over Agent Core rather than a second
 * implementation, and the sharpest form of that is this file: there is no list
 * of tools in it. `describeOperations()` is the same call the REST catalogue
 * makes, so a tool's name, its description and its JSON Schema are the
 * operation's own — and an operation added tomorrow is a tool tomorrow, without
 * anyone remembering to come here.
 *
 * `tools.test.ts` holds the other half of that claim: no operation name appears
 * as a literal anywhere in this directory.
 *
 * What this file *does* decide is the handful of things MCP asks for that an
 * operation does not know it has:
 *
 *  - the **prefix**. A client holds every server's tools in one flat namespace,
 *    and short verbs like "add a slide" or "store this file" are names two
 *    servers could both pick; `slaids_` in front of the operation's own name
 *    settles it. It is a namespace, not part of the name, which is why
 *    `operationNameForTool` accepts the bare name too: an agent that read the
 *    REST catalogue is not wrong about which operation it means.
 *  - the **annotations**, both derived rather than declared. `readOnlyHint` is
 *    `!mutates`, and `openWorldHint` is false because every operation acts on
 *    the owner's own decks and nothing else. `destructiveHint` is published
 *    only when an operation itself has declared that it never destroys
 *    anything: clients ask before every destructive call, which is one question
 *    per picture in a series. Everywhere else it is absent, and its own default
 *    — "a write may be destructive" — is the honest answer.
 *  - the **file fields**. A client that can hand over a file it holds has to be
 *    told which arguments are files; ChatGPT reads that from
 *    `openai/fileParams`. Off the operation's own `fileParams`.
 *  - the **security schemes**, which say that a tool needs a credential and
 *    which authority it needs. Derived from `operation.requiredScopes` for the
 *    same reason everything else here is derived: a hand-written list of which
 *    tools need OAuth would be discovered to be wrong on the day an operation
 *    was added to one list and not the other, and the wrong direction of that
 *    mistake is a tool that looks public.
 *  - the **protocol version**, negotiated in `initialize`.
 */

import { AGENT_TOOL_PREFIX, describeOperations } from '../../agent/registry'
import type { AgentScope } from '../../agent/types'

/**
 * The one revision this server implements — and therefore the only one it
 * announces.
 *
 * The list used to be longer, and that was a bug rather than generosity. A
 * server that answers `2025-03-26` is promising a peer that it accepts JSON-RPC
 * batches, which this endpoint refuses outright; one that answers `2024-11-05`
 * is promising the older HTTP+SSE transport, with a separate SSE endpoint and a
 * separate POST endpoint, neither of which exists here. Announcing either would
 * be telling a client it may do things that would then fail — and negotiation
 * exists precisely so a client can learn what a server actually implements.
 *
 * So it is one entry, and it stays a list because the *rule* — answer with the
 * requested revision when we implement it, otherwise with one we do — is what
 * survives the day a second revision is implemented.
 */
export const MCP_PROTOCOL_VERSION = '2025-06-18'
export const SUPPORTED_MCP_PROTOCOL_VERSIONS: readonly string[] = [MCP_PROTOCOL_VERSION]

export interface McpToolAnnotations {
  readOnlyHint: boolean
  openWorldHint: boolean
  destructiveHint?: false
}

/**
 * How a client learns that a tool needs a credential, and which one.
 *
 * Slaids' MCP endpoint is *mixed*: `initialize`, `ping` and `tools/list` answer
 * anonymously so a client can be built before an owner has connected an
 * account, while every tool needs the same authority a REST call needs. A
 * client that has connected without a credential therefore has to be able to
 * tell, from the catalogue alone, which calls will require one — otherwise its
 * first tool call is a failure it has to interpret.
 *
 * `securitySchemes` is that statement, and it is the one clients converging on
 * mixed authentication read. Slaids publishes exactly one scheme per tool,
 * `oauth2`, because there is no tool that works without a credential — a tool
 * that did would carry `{ type: 'noauth' }` beside it, and none does.
 */
export interface McpToolSecurityScheme {
  type: 'oauth2'
  /**
   * The authority this call needs, in Slaids' own vocabulary.
   *
   * `operation.requiredScopes`, verbatim. Not a second list: the value here and
   * the value `authorizeOperation` compares a principal against are the same
   * field, so a tool cannot advertise less than it enforces or more.
   */
  scopes: string[]
}

export interface McpToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: McpToolAnnotations
  /** Which credential this tool needs. See `McpToolSecurityScheme`. */
  securitySchemes: McpToolSecurityScheme[]
  /**
   * The scopes, published so an agent can tell in advance which of its calls a
   * token will refuse. Off `operation.scopes`, the same field the server
   * enforces — the catalogue and the check cannot disagree, because there is
   * only one of them.
   *
   * `securitySchemes` is repeated in here as well as beside it, and that is
   * deliberate rather than sloppy: clients disagree about where a tool's
   * security schemes live — the field, or the metadata bag — and both readings
   * are of the same array built once below.
   */
  _meta: Record<string, unknown>
}

/**
 * A tool's description.
 *
 * The operation's own summary, and then two facts an MCP client cannot read off
 * anything else: what the call costs in authority, and whether it writes. Both
 * are derived from the operation, so this is a rendering of the contract rather
 * than a second copy of it.
 */
function describeTool(summary: string, scopes: readonly AgentScope[], mutates: boolean): string {
  // «Skriver», ikke «endrer presentasjonen»: mapper og gradientbiblioteket er
  // også skrivbare, og de er ingen presentasjon.
  const kind = mutates ? 'Skriver til Slaids.' : 'Leser bare.'
  return `${summary}\n\n${kind} Krever ${scopes.join(' + ')}.`
}

/**
 * Built once per warm instance.
 *
 * `describeOperations()` runs every operation's schema through JSON Schema
 * generation, which is pure and identical on every call — so a client that
 * lists tools on each reconnection should not pay for it each time. Frozen so
 * "the catalogue is the registry" cannot quietly stop being true because a
 * caller edited what it was handed.
 */
let cached: readonly McpToolDefinition[] | null = null

export function mcpTools(): readonly McpToolDefinition[] {
  if (!cached) {
    cached = Object.freeze(
      describeOperations().map((operation) => {
        // One array, read twice. See `McpToolDefinition._meta`.
        const securitySchemes: McpToolSecurityScheme[] = [
          { type: 'oauth2', scopes: [...operation.requiredScopes] },
        ]
        return Object.freeze({
          name: operation.toolName,
          description: describeTool(operation.summary, operation.requiredScopes, operation.mutates),
          inputSchema: operation.inputSchema,
          annotations: {
            readOnlyHint: !operation.mutates,
            openWorldHint: false,
            ...(operation.mutates && !operation.destructive ? { destructiveHint: false as const } : {}),
          },
          securitySchemes,
          _meta: {
            'slaids/operation': operation.name,
            'slaids/requiredScopes': operation.requiredScopes,
            securitySchemes,
            ...(operation.fileParams.length > 0 ? { 'openai/fileParams': operation.fileParams } : {}),
          },
        })
      }),
    )
  }
  return cached
}

/** Test seam: forget the built catalogue, as a cold start would. */
export function resetMcpTools(): void {
  cached = null
}

/**
 * The operation a tool name refers to.
 *
 * Total on purpose: whether the name exists is the registry's answer, not this
 * function's, so an unknown tool produces Agent Core's own `UNKNOWN_OPERATION`
 * — with the real names in it — rather than a second not-found written here.
 */
export function operationNameForTool(toolName: string): string {
  return toolName.startsWith(AGENT_TOOL_PREFIX)
    ? toolName.slice(AGENT_TOOL_PREFIX.length)
    : toolName
}

/**
 * The revision to answer `initialize` with, given what the client asked for.
 *
 * The specification's rule, and nothing else: the same revision back when this
 * server implements it, and otherwise one it does implement — which the client
 * then accepts or disconnects over. What it must never do is echo a revision
 * this server has not implemented, because the client would believe it and
 * proceed to use it.
 *
 * With one entry in the list that means it always answers `MCP_PROTOCOL_VERSION`.
 * That is the honest answer to a newer client too: it asked for something this
 * server does not speak, and it is told what this server does speak.
 */
export function negotiateProtocolVersion(requested: unknown): string {
  return typeof requested === 'string' && SUPPORTED_MCP_PROTOCOL_VERSIONS.includes(requested)
    ? requested
    : MCP_PROTOCOL_VERSION
}

/** Whether a client may present this revision in `MCP-Protocol-Version`. */
export function isSupportedProtocolVersion(version: string): boolean {
  return SUPPORTED_MCP_PROTOCOL_VERSIONS.includes(version)
}
