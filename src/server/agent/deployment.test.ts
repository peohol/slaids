// @vitest-environment node
/**
 * The routing that happens *before* this directory's one function runs.
 *
 * `src/server/agent/handler.test.ts` drives the router with `Request` objects
 * it builds itself, so every address in it is correct by construction. That is
 * exactly the blind spot this file exists for: the agent API's first production
 * failure was not in the handler at all. `GET /api/agent/v1/operations` came
 * back with the catalogue while `POST /api/agent/v1/operations/<name>` — the
 * address every single operation is called at — came back as Vercel's own
 * `NOT_FOUND` text page, which an agent then tried to parse as JSON. The
 * request never reached `serveAgentApi`, and no unit test of `serveAgentApi`
 * could have noticed.
 *
 * The cause was routing the API by file name: a `[...path]` catch-all is
 * expanded by the platform, out of sight of the repository, and what it
 * actually expanded to was one segment. So this test asserts the shape that
 * removes the guesswork instead of the shape that failed:
 *
 *  - one **static** function under `api/`, whose address is its file name;
 *  - an **explicit** rewrite in `vercel.json` for everything under the version
 *    prefix, compiled here by Vercel's own `convertRewrites` — the same code
 *    that turns `vercel.json` into the deployment's route table;
 *  - and the SPA rewrite still never touching `/api/`.
 *
 * It then follows an address the whole way: through the rewrite, into the
 * function's URL, through the router and out as the operation's own answer. Two
 * segments after the version prefix is the case that was broken, so it is the
 * case that is checked.
 *
 * It lives under `src/` rather than next to `api/agent/v1.ts` for a deployment
 * reason of its own: Vercel turns *every* `.ts` file under `api/` into a public
 * function, so a test file there would ship as an endpoint.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { convertRewrites } from '@vercel/routing-utils'
import { agentImage } from '../../agent/image'
import type { SlidePreviewRenderer } from '../../agent/preview'
import { realImages } from '../../domain/testImages'
import type { AgentContext } from '../../agent/types'
import { runOperation } from '../../agent/registry'
import { DexieSlaidsRepository } from '../../persistence/dexieRepository'
import { SlaidsDatabase } from '../../persistence/db'
import {
  AGENT_API_BASE_PATH,
  AGENT_API_PATH_PARAM,
  AGENT_MCP_PATH,
  MCP_PROTECTED_RESOURCE_METADATA_PATH,
  PROTECTED_RESOURCE_METADATA_PATH,
  SHARE_PAGE_PATH,
  canonicalMcpUrl,
  sharePageRoute,
} from '../../routing'
import type { AgentAuditRecord, AgentAuditSink } from './audit'
import { handleAgentRequest, type AgentApiDeps } from './handler'
import type { AgentPrincipal, AuthOutcome } from './tokens'

/** The repository root: this test reads the deployment's own files. */
const ROOT = process.cwd()
const ORIGIN = 'https://slaids.example'
const TOKEN = 'slaids_at_0123456789012345678901234567890123456789042'

type HeaderCondition = NonNullable<Rewrite['has']>[number]
type Rewrite = Parameters<typeof convertRewrites>[0][number]

interface VercelConfig {
  rewrites?: Rewrite[]
  functions?: Record<
    string,
    { includeFiles?: string; excludeFiles?: string; maxDuration?: number }
  >
}

const config = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as VercelConfig
const rewrites = config.rewrites ?? []

/**
 * The Chromium the preview renders with is intentionally absent from the
 * deployed function bundle.
 *
 * `@sparticuz/chromium` stays an ordinary dependency so local development and
 * the Linux test suite can use its exact, pinned browser. Production is
 * different: each Vercel deployment is retained as Function Storage, so copying
 * the roughly 70 MB browser payload into every preview and production deploy
 * multiplies storage without changing behaviour. The renderer therefore falls
 * back to the same versioned Chromium pack over HTTPS when these files are not
 * present, and this configuration explicitly prevents Vercel's tracer from
 * putting them back into the function later.
 */
const CHROMIUM_BIN_GLOB = 'node_modules/@sparticuz/chromium/bin/**'

/**
 * Every function the platform builds from `api/`, keyed by the address it
 * answers on. `api/agent/v1.ts` is `/api/agent/v1`, and that is the whole rule
 * — which is the point: an address that comes from a file name is an address
 * the repository can state, and one that comes from a `[...]` expansion is not.
 */
function apiFunctions(directory = join(ROOT, 'api')): Map<string, string> {
  const found = new Map<string, string>()
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) {
      for (const [route, file] of apiFunctions(full)) found.set(route, file)
      continue
    }
    if (extname(entry.name) !== '.ts') continue
    const path = relative(ROOT, full).replace(/\.ts$/, '')
    found.set(`/${path}`, relative(ROOT, full))
  }
  return found
}

const functions = apiFunctions()

/** `$1` and `$name` in a rewrite destination, filled in from the match. */
function fillCaptures(destination: string, match: RegExpExecArray): string {
  return destination.replace(/\$(\d+|[A-Za-z_][A-Za-z0-9_]*)/g, (_whole, reference: string) => {
    const captured = /^\d+$/.test(reference)
      ? match[Number(reference)]
      : match.groups?.[reference]
    return captured ?? ''
  })
}

/** Om forespørselen har headeren et `has`- eller `missing`-vilkår spør etter. */
function holds(condition: HeaderCondition, headers: Record<string, string>): boolean {
  if (condition.type !== 'header') throw new Error(`Testen kjenner ikke vilkåret «${condition.type}».`)
  const value = headers[condition.key]
  if (value === undefined) return false
  return condition.value === undefined || new RegExp(`^${String(condition.value)}$`).test(value)
}

interface Routed {
  /** The file the platform would invoke, repo-relative. */
  file: string
  /** The URL that function is handed, rewrite parameters and all. */
  url: URL
}

/**
 * What the edge does with one public address.
 *
 * The order is the platform's: a request that matches a file is served by it,
 * and only what is left over reaches the rewrites. The rewritten destination is
 * looked up the same way, and the incoming query survives the rewrite — all
 * three are facts this test would be worthless without, and all three are how
 * Vercel documents rewrites to behave. A rewrite may also ask about the
 * request's headers (`has`/`missing`), whose values must match in full.
 */
function routeOf(address: string, headers: Record<string, string> = {}): Routed | null {
  const requested = new URL(address, ORIGIN)

  const direct = functions.get(requested.pathname)
  if (direct) return { file: direct, url: requested }

  for (const route of convertRewrites(rewrites)) {
    if ('handle' in route) continue
    const match = new RegExp(route.src ?? '').exec(requested.pathname)
    if (!match) continue
    if (!(route.has ?? []).every((condition) => holds(condition, headers))) continue
    if ((route.missing ?? []).some((condition) => holds(condition, headers))) continue

    const destination = new URL(fillCaptures(route.dest ?? '', match), ORIGIN)
    for (const [key, value] of requested.searchParams) destination.searchParams.append(key, value)
    const file = functions.get(destination.pathname)
    return file ? { file, url: destination } : null
  }
  return null
}

describe('adressene til agent-API-et', () => {
  it('serveres av én statisk funksjon, ikke av en catch-all plattformen utvider selv', () => {
    // Every file under `api/` becomes a public endpoint, so the list is the
    // deployment's whole function surface — the API at its base path and the
    // share page, with no `[...]` for the platform to expand on its own.
    expect([...functions.keys()].sort()).toEqual([AGENT_API_BASE_PATH, SHARE_PAGE_PATH])
  })

  it.each([
    AGENT_API_BASE_PATH,
    `${AGENT_API_BASE_PATH}/operations`,
    `${AGENT_API_BASE_PATH}/operations/list_presentations`,
    `${AGENT_API_BASE_PATH}/operations/upload_asset?presentationId=p_1&name=figur.png`,
    `${AGENT_API_BASE_PATH}/operations/render_slide_preview`,
    AGENT_MCP_PATH,
    // The two addresses RFC 9728 discovery uses. Neither is under the API's
    // version prefix — they are at the *host* root, which is what the
    // specification builds them from — so neither is carried by the rewrite
    // that carries everything else, and both would land on the SPA without a
    // line of their own.
    MCP_PROTECTED_RESOURCE_METADATA_PATH,
    PROTECTED_RESOURCE_METADATA_PATH,
  ])('%s når inngangsfilen', (address) => {
    expect(routeOf(address)?.file).toBe(join('api', 'agent', 'v1.ts'))
  })

  it.each([MCP_PROTECTED_RESOURCE_METADATA_PATH, PROTECTED_RESOURCE_METADATA_PATH])(
    'lar SPA-rewriten aldri svelge %s',
    (address) => {
      // It would: neither starts with `api/`, so the catch-all matches both.
      // What keeps them out of `index.html` is that their own rewrites are
      // declared *before* it, and a reordering would break discovery silently —
      // a client would fetch the metadata document and get a page of HTML.
      const routes = convertRewrites(rewrites)
      const first = routes.find((route) => new RegExp(route.src ?? '').test(address))
      expect(first?.dest).not.toBe('/index.html')
    },
  )

  it('bærer stien videre i parameteren ruteren pakker den ut av', () => {
    const routed = routeOf(`${AGENT_API_BASE_PATH}/operations/list_presentations`)
    expect(routed?.url.searchParams.get(AGENT_API_PATH_PARAM)).toBe('operations/list_presentations')
  })

  it('lar en råopplastings egne query-felt stå urørt gjennom rewriten', () => {
    const routed = routeOf(`${AGENT_API_BASE_PATH}/operations/upload_asset?presentationId=p_1&name=figur.png`)
    expect(routed?.url.searchParams.get('presentationId')).toBe('p_1')
    expect(routed?.url.searchParams.get('name')).toBe('figur.png')
  })

  it('holder Chromium-binærene utenfor funksjonslagringen', () => {
    const entry = config.functions?.[join('api', 'agent', 'v1.ts')]
    expect(entry?.includeFiles).toBeUndefined()
    expect(entry?.excludeFiles).toBe(CHROMIUM_BIN_GLOB)
    // A cold start may now include one remote download plus inflation before
    // Chromium launches, so the function must keep the existing generous cap.
    expect(entry?.maxDuration).toBeGreaterThanOrEqual(30)
  })

  it('lister nøyaktig den filen som faktisk deployes', () => {
    // The `functions` key is matched against the source path, so a rename of
    // the entry point that forgot this line would silently drop the browser.
    expect([...functions.values()].sort()).toEqual(Object.keys(config.functions ?? {}).sort())
  })

  it.each([
    '/api/agent/v1',
    '/api/agent/v1/operations',
    '/api/agent/v1/operations/list_presentations',
    '/api/agent/v1/mcp',
    '/api/noe-helt-annet',
  ])('lar SPA-rewriten aldri svelge %s', (address) => {
    const spa = convertRewrites(rewrites).find((route) => route.dest === '/index.html')
    expect(spa).toBeDefined()
    expect(new RegExp(spa?.src ?? '').test(address)).toBe(false)
  })
})

describe('delingslenkene', () => {
  const SHARE_TOKEN = '3f2a1b0c-1111-4222-8333-444455556666'
  const CHROME =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
  /** iMessage henter lenken med Safaris motor, som sender `Sec-Fetch-Dest`. */
  const IMESSAGE =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0'

  it('gir en nettleser den statiske siden, uten å gå om en funksjon', () => {
    expect(
      routeOf(`/s/${SHARE_TOKEN}`, { 'sec-fetch-dest': 'document', 'user-agent': CHROME }),
    ).toBeNull()
  })

  it.each([
    ['Teams', { 'user-agent': 'Mozilla/5.0 (Windows NT 6.1; WOW64) SkypeUriPreview Preview/0.5 skype-url-preview@microsoft.com' }],
    ['en ukjent tjeneste', { 'user-agent': CHROME }],
    ['en tjeneste uten navn', {}],
    ['iMessage', { 'sec-fetch-dest': 'document', 'user-agent': IMESSAGE }],
  ])('sender %s til siden med tittelen, med lenken i behold', (_who, headers) => {
    const deck = routeOf(`/s/${SHARE_TOKEN}`, headers)
    expect(deck?.file).toBe(join('api', 'share-page.ts'))
    expect(deck && sharePageRoute(deck.url)).toEqual({ kind: 'shared', token: SHARE_TOKEN })

    const folder = routeOf(`/s/f/${SHARE_TOKEN}`, headers)
    expect(folder?.file).toBe(join('api', 'share-page.ts'))
    expect(folder && sharePageRoute(folder.url)).toEqual({ kind: 'shared-folder', token: SHARE_TOKEN })
  })

  it('rører ikke resten av appen', () => {
    expect(routeOf('/')).toBeNull()
    expect(routeOf('/oauth/consent')).toBeNull()
  })
})

class MemoryAudit implements AgentAuditSink {
  readonly entries: AgentAuditRecord[] = []

  record(entry: AgentAuditRecord): Promise<void> {
    this.entries.push(entry)
    return Promise.resolve()
  }
}

let counter = 0
const databases: SlaidsDatabase[] = []

afterEach(async () => {
  while (databases.length > 0) await databases.pop()?.delete()
})

interface Deployment {
  deps: AgentApiDeps
  context: AgentContext
}

/** The canonical origin and authorization server the metadata test expects. */
const PUBLIC_ORIGIN = 'https://www.slaids.no'
const OAUTH_ISSUER = 'https://project.supabase.co/auth/v1'

function deployment(options: { preview?: SlidePreviewRenderer; oauth?: boolean } = {}): Deployment {
  counter += 1
  const database = new SlaidsDatabase(`slaids-api-routing-${counter}`)
  databases.push(database)
  const context: AgentContext = {
    repository: new DexieSlaidsRepository(database),
    ...(options.preview ? { preview: options.preview } : {}),
  }
  const principal: AgentPrincipal = {
    kind: 'agent_token',
    tokenId: 'token-1',
    tokenName: 'Testagenten',
    ownerId: 'owner-1',
    scopes: ['presentations:read'],
  }

  return {
    context,
    deps: {
      authenticate: (presented): Promise<AuthOutcome> =>
        Promise.resolve(
          presented === TOKEN ? { ok: true, principal } : { ok: false, reason: 'unknown' },
        ),
      contextFor: () => context,
      audit: new MemoryAudit(),
      maxRequestBytes: 1024 * 1024,
      now: () => new Date('2026-09-03T12:00:00.000Z'),
      ...(options.oauth
        ? {
            publicOrigin: PUBLIC_ORIGIN,
            oauth: {
              issuer: OAUTH_ISSUER,
              jwksUri: `${OAUTH_ISSUER}/.well-known/jwks.json`,
              audiences: ['authenticated'],
              clients: null,
              defaultScopes: ['presentations:read'],
            },
          }
        : {}),
    },
  }
}

function deps(): AgentApiDeps {
  return deployment().deps
}

/** The request the function is handed for a public address, edge and all. */
function deployed(address: string, init: RequestInit): Request {
  const routed = routeOf(address)
  if (!routed) throw new Error(`Ingen funksjon svarer på ${address} med denne deployen.`)
  return new Request(routed.url, init)
}

describe('en adresse med to ledd etter versjonsprefikset, hele veien', () => {
  it('kommer fram til operasjonen og svarer med Slaids-JSON', async () => {
    const response = await handleAgentRequest(
      deps(),
      deployed(`${AGENT_API_BASE_PATH}/operations/list_presentations`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: '{}',
      }),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    const body = (await response.json()) as { ok: boolean; operation: string; data: unknown }
    expect(body.ok).toBe(true)
    expect(body.operation).toBe('list_presentations')
    expect(body.data).toEqual({ presentations: [] })
  })

  it('bærer et binært previewsvar hele veien ut, med media-typen intakt', async () => {
    // The preview is the one operation whose answer is not JSON, and the
    // platform is the one thing that can quietly turn that into something else:
    // a rewrite that lost the path, a header the router never set. So the
    // picture is followed the same way the JSON is — through `vercel.json`
    // compiled by Vercel's own rules, into the function's URL, and out.
    const bytes = realImages.png()
    const site = deployment({
      preview: () =>
        Promise.resolve({
          ok: true,
          value: {
            image: agentImage({ mimeType: 'image/png', bytes, width: 1600, height: 900 }),
            fontsReady: true,
            warnings: [],
          },
        }),
    })

    const created = await runOperation(site.context, 'create_presentation', { title: 'Deployet' })
    if (!created.ok) throw new Error(created.error.code)
    const deck = created.value as { presentationId: string; slides: { slideId: string }[] }

    const response = await handleAgentRequest(
      site.deps,
      deployed(`${AGENT_API_BASE_PATH}/operations/render_slide_preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presentationId: deck.presentationId,
          slideId: deck.slides[0].slideId,
        }),
      }),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('x-slaids-operation')).toBe('render_slide_preview')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes)
  })

  it('svarer 401 som JSON uten token, ikke plattformens egen side', async () => {
    const response = await handleAgentRequest(
      deps(),
      deployed(`${AGENT_API_BASE_PATH}/operations/list_presentations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
    )

    expect(response.status).toBe(401)
    expect(response.headers.get('content-type')).toContain('application/json')
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('UNAUTHENTICATED')
  })

  it('kommer fram til MCP-endepunktet og svarer JSON-RPC, ikke plattformens 404', async () => {
    // The address that broke before had two segments after the version prefix.
    // This one has one, but it is new, and the deployment that answers it is the
    // same rewrite plus the same static function — so it is followed the whole
    // way here too rather than assumed.
    const response = await handleAgentRequest(
      deps(),
      deployed(AGENT_MCP_PATH, {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    const body = (await response.json()) as { jsonrpc: string; result: { tools: unknown[] } }
    expect(body.jsonrpc).toBe('2.0')
    expect(body.result.tools.length).toBeGreaterThan(0)
  })

  it.each([MCP_PROTECTED_RESOURCE_METADATA_PATH, PROTECTED_RESOURCE_METADATA_PATH])(
    'svarer med metadatadokumentet på %s, uten legitimasjon',
    async (address) => {
      // Followed the whole way — through `vercel.json` compiled by Vercel's own
      // rules, into the function's URL, through the router — because this is a
      // *new* address at the host root, and a new address is exactly the thing
      // that has deployed green and answered the platform's 404 before.
      const site = deployment({ oauth: true })
      const response = await handleAgentRequest(site.deps, deployed(address, { method: 'GET' }))

      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toContain('application/json')
      const document = (await response.json()) as {
        resource: string
        authorization_servers: string[]
      }
      expect(document.resource).toBe(canonicalMcpUrl(PUBLIC_ORIGIN))
      expect(document.authorization_servers).toEqual([OAUTH_ISSUER])
    },
  )

  it('svarer på katalogen og på basisadressen med det de er', async () => {
    const shared = deps()
    const catalogue = await handleAgentRequest(
      shared,
      deployed(`${AGENT_API_BASE_PATH}/operations`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${TOKEN}` },
      }),
    )
    expect(catalogue.status).toBe(200)
    const listed = (await catalogue.json()) as { operation: string; data: { operations: unknown[] } }
    expect(listed.operation).toBe('catalogue')
    expect(listed.data.operations.length).toBeGreaterThan(0)

    const index = await handleAgentRequest(
      shared,
      deployed(AGENT_API_BASE_PATH, { method: 'GET', headers: { Authorization: `Bearer ${TOKEN}` } }),
    )
    expect(index.status).toBe(200)
    const meta = (await index.json()) as {
      operation: string
      data: { operations: string; mcp: string }
    }
    expect(meta.operation).toBe('index')
    expect(meta.data.operations).toBe(`${AGENT_API_BASE_PATH}/operations`)
    // A client that guessed the base address should be able to find the MCP
    // endpoint from it, rather than from documentation it may not have.
    expect(meta.data.mcp).toBe(AGENT_MCP_PATH)
  })
})
