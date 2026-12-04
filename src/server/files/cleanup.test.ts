// @vitest-environment node
/**
 * «Slett ubrukte filer» på serveren: hvem som slipper til, og at det er
 * serverens egen vurdering av det lagrede dokumentet som gjelder – ikke listen
 * appen sender.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { createImage } from '../../domain/content'
import { setZoneContent } from '../../domain/commands'
import { createPresentation } from '../../domain/presentation'
import { contentAt } from '../../domain/testDecks'
import { createSvgAsset } from '../../agent/operations/assets'
import type { AgentContext } from '../../agent/types'
import { SlaidsDatabase } from '../../persistence/db'
import { DexieSlaidsRepository } from '../../persistence/dexieRepository'
import { AGENT_API_BASE_PATH, FILE_CLEANUP_PATH } from '../../routing'
import { handleAgentRequest, type AgentApiDeps } from '../agent/handler'
import { handleFileCleanupRequest, type FileCleanupDeps } from './cleanup'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const INACTIVE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const jwtFor = (userId: string): string => `h.${btoa(userId).replace(/=+$/, '')}.s`

let counter = 0
const databases: SlaidsDatabase[] = []

afterEach(async () => {
  while (databases.length > 0) await databases.pop()?.delete()
})

async function setup() {
  counter += 1
  const database = new SlaidsDatabase(`slaids-cleanup-server-${counter}`)
  databases.push(database)
  const context: AgentContext = { repository: new DexieSlaidsRepository(database) }
  const presentation = createPresentation({ title: 'Server' })
  await context.repository.savePresentation(presentation)
  const svg = (fill: string) => `<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="${fill}"/></svg>`
  const stored = async (name: string, fill: string): Promise<string> => {
    const result = await createSvgAsset.run(context, { presentationId: presentation.id, name, svgMarkup: svg(fill) })
    if (!result.ok) throw new Error(result.error.code)
    return result.value.assetId
  }
  const used = await stored('brukt', '#010101')
  const unused = await stored('ubrukt', '#020202')
  const loaded = await context.repository.loadPresentation(presentation.id)
  const placed = setZoneContent(loaded, {
    slideId: loaded.slides[1].id,
    nodeId: contentAt(loaded, 1).root.id,
    content: createImage(used),
    replace: true,
    replacedDisposition: 'delete',
  })
  if (!placed.ok) throw new Error(placed.error.code)
  await context.repository.savePresentation(placed.value.presentation)

  const contexts: string[] = []
  const deps: FileCleanupDeps = {
    sessionUser: async (token) => (token === jwtFor(OWNER) ? OWNER : token === jwtFor(INACTIVE) ? INACTIVE : null),
    isActiveUser: async (userId) => userId === OWNER,
    contextFor: (userId) => {
      contexts.push(userId)
      return context
    },
  }
  return { deps, context, presentationId: presentation.id, used, unused, contexts }
}

function post(body: unknown, options: { as?: string; token?: string; method?: string } = {}): Request {
  const token = options.token ?? (options.as ? jwtFor(options.as) : undefined)
  return new Request(`https://slaids.example${FILE_CLEANUP_PATH}`, {
    method: options.method ?? 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(options.method === 'GET' ? {} : { body: JSON.stringify(body) }),
  })
}

async function codeOf(response: Response): Promise<string> {
  return ((await response.json()) as { error: { code: string } }).error.code
}

describe('opprydningen på serveren', () => {
  it('sletter bare det serveren selv finner ubrukt, uansett hva appen sender', async () => {
    const { deps, context, presentationId, used, unused, contexts } = await setup()
    const response = await handleFileCleanupRequest(
      deps,
      post({ presentationId, assetIds: [used, unused] }, { as: OWNER }),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      ok: true
      data: { deleted: { assetId: string }[]; keptInUse: string[]; freedBytes: number }
    }
    expect(body.data.deleted.map((file) => file.assetId)).toEqual([unused])
    expect(body.data.keptInUse).toEqual([used])
    expect(body.data.freedBytes).toBeGreaterThan(0)
    expect(contexts).toEqual([OWNER])
    expect(await context.repository.getAsset(used)).not.toBeNull()
    expect(await context.repository.getAsset(unused)).toBeNull()
  })

  it('krever innlogging, en aktiv bruker og POST', async () => {
    const { deps, presentationId, unused, context } = await setup()
    const body = { presentationId, assetIds: [unused] }
    expect(await codeOf(await handleFileCleanupRequest(deps, post(body)))).toBe('UNAUTHENTICATED')
    expect(await codeOf(await handleFileCleanupRequest(deps, post(body, { as: INACTIVE })))).toBe('FORBIDDEN')
    expect((await handleFileCleanupRequest(deps, post(body, { as: OWNER, method: 'GET' }))).status).toBe(405)
    expect(await context.repository.getAsset(unused)).not.toBeNull()
  })

  it('avviser en kropp uten liste, og en ugyldig liste med operasjonens egen kode', async () => {
    const { deps, presentationId } = await setup()
    expect(await codeOf(await handleFileCleanupRequest(deps, post({ presentationId }, { as: OWNER })))).toBe(
      'MALFORMED_BODY',
    )
    const invalid = await handleFileCleanupRequest(deps, post({ presentationId, assetIds: [] }, { as: OWNER }))
    expect(invalid.status).toBe(400)
  })
})

describe('adressen i agentfunksjonen', () => {
  function agentDeps(fileCleanup?: FileCleanupDeps): AgentApiDeps {
    return {
      authenticate: async () => ({
        ok: true,
        principal: { kind: 'agent_token', ownerId: OWNER, scopes: ['assets:write'], tokenId: 't', tokenName: 'n' },
      }),
      contextFor: () => {
        throw new Error('ikke i bruk')
      },
      audit: { record: async () => {} },
      maxRequestBytes: 1024,
      now: () => new Date('2026-12-04T00:00:00Z'),
      ...(fileCleanup ? { fileCleanup } : {}),
    }
  }

  it('nås med innloggingen, men ikke med et agenttoken – agenter bruker operasjonen', async () => {
    const { deps, presentationId, unused } = await setup()
    expect(FILE_CLEANUP_PATH.startsWith(AGENT_API_BASE_PATH)).toBe(true)
    const agent = await handleAgentRequest(
      agentDeps(deps),
      post({ presentationId, assetIds: [unused] }, { token: 'slaids_at_0123456789012345678901234567890123456789012' }),
    )
    expect(agent.status).toBe(401)
    const signedIn = await handleAgentRequest(agentDeps(deps), post({ presentationId, assetIds: [unused] }, { as: OWNER }))
    expect(signedIn.status).toBe(200)
  })

  it('finnes ikke i en installasjon uten den', async () => {
    const response = await handleAgentRequest(agentDeps(), post({ presentationId: 'p_x', assetIds: ['a'] }, { as: OWNER }))
    expect(response.status).toBe(404)
  })
})
