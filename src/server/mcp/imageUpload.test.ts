// @vitest-environment node
/** Bildeopplastingen slik en MCP-klient ser den: verktøyet i listen og et kall gjennom endepunktet. */

import { afterEach, describe, expect, it } from 'vitest'
import { uploadImage } from '../../agent/operations/imageUpload'
import { AGENT_TOOL_PREFIX } from '../../agent/registry'
import { realImages } from '../../domain/testImages'
import { clientFileFetcher } from '../files/clientFile'
import { sharpRasterProcess } from '../files/raster'
import { callError, callOk, closeHarnessDatabases, harness, newPresentation, TOKEN } from './testHarness'
import { mcpTools } from './tools'

const NAME = `${AGENT_TOOL_PREFIX}${uploadImage.name}`
afterEach(closeHarnessDatabases)

describe('verktøyet i listen', () => {
  const tool = mcpTools().find(({ name }) => name === NAME)

  it('sier hvilket felt som er en fil, slik ChatGPT leser det', () => {
    expect(tool?._meta['openai/fileParams']).toEqual(['file'])
    const { file } = (tool?.inputSchema as { properties: Record<string, Record<string, unknown>> }).properties
    expect(Object.keys(file.properties as object)).toEqual(['download_url', 'file_id', 'mime_type', 'file_name'])
    expect(file.required).toEqual(['download_url', 'file_id'])
    expect(file.additionalProperties).not.toBe(false)
  })

  it('krever både fil- og presentasjonsskriving, og er meldt som ikke-ødeleggende', () => {
    expect(tool?._meta['slaids/requiredScopes']).toEqual(['assets:write', 'presentations:write'])
    expect(tool?.annotations).toEqual({ readOnlyHint: false, openWorldHint: false, destructiveHint: false })
  })

  it('er det eneste med et filfelt', () => {
    expect(mcpTools().filter(({ _meta }) => 'openai/fileParams' in _meta).map(({ name }) => name)).toEqual([NAME])
  })
})

describe('et kall gjennom endepunktet', () => {
  const file = { download_url: 'https://files.oaiusercontent.com/a?sig=hemmelig', file_id: 'file-a', openai_new_field: 1 }
  const context = {
    fetchFile: clientFileFetcher({ fetch: () => Promise.resolve(new Response(realImages.png().slice())) }),
    processRaster: sharpRasterProcess,
  }

  it('setter bildet inn og svarer med kvitteringen', async () => {
    const server = harness({ context })
    const { presentationId, slideId, rootNodeId } = await newPresentation(server)
    const receipt = await callOk(server, NAME, { presentationId, slideId, nodeId: rootNodeId, file })
    expect(receipt).toMatchObject({ success: true, received: true, stored: true, placed: true, width: 3, height: 2 })

    const slide = await callOk(server, `${AGENT_TOOL_PREFIX}inspect_slide`, { presentationId, slideId })
    expect(slide.zones).toMatchObject([{ nodeId: rootNodeId, image: { assetId: receipt.assetId } }])
    expect(slide.revision).toBe(receipt.revision)
    expect(JSON.stringify([receipt, server.audit.entries])).not.toMatch(/hemmelig/)
  })

  it('avvises for et token som ikke får endre presentasjoner', async () => {
    const server = harness({ context, scopes: ['presentations:read', 'assets:write'] })
    const failure = await callError(server, NAME, { presentationId: 'p', slideId: 's', nodeId: 'n', file })
    expect(failure.code).toBe('FORBIDDEN_SCOPE')
    expect(JSON.stringify(failure)).not.toContain(TOKEN)
  })
})
