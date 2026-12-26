// @vitest-environment node
/** `get_image` med den ekte bildebehandlingen og et ekte lager. */

import sharp from 'sharp'
import { afterEach, describe, expect, it } from 'vitest'
import type { ImageView } from '../../agent/operations/imageView'
import {
  agentOperation,
  agentRefusal,
  closeTestDatabases,
  newAgentDeck,
  testAgentContext,
  type TestDeckContext,
} from '../../agent/testDeck'
import { sharpRasterProcess } from './raster'

afterEach(closeTestDatabases)

interface Deck {
  context: TestDeckContext
  presentationId: string
}

async function deck(): Promise<Deck> {
  const context = testAgentContext({ processRaster: sharpRasterProcess })
  const { presentationId } = await newAgentDeck(context)
  return { context, presentationId }
}

async function store({ context, presentationId }: Deck, width: number, height: number): Promise<string> {
  const png = await sharp({ create: { width, height, channels: 3, background: '#2a7' } }).png().toBuffer()
  const { assetId } = await agentOperation<{ assetId: string }>(context, 'upload_asset', {
    presentationId,
    name: 'skog.png',
    content: { encoding: 'bytes', data: new Uint8Array(png) },
    aiGenerated: true,
  })
  return assetId
}

const view = ({ context, presentationId }: Deck, assetId: string, extra: Record<string, unknown> = {}) =>
  agentOperation<ImageView>(context, 'get_image', { presentationId, assetId, ...extra })

describe('get_image', () => {
  it('svarer med en nedskalert kopi og målene på originalen', async () => {
    const target = await deck()
    const answer = await view(target, await store(target, 1600, 800))
    expect(answer).toMatchObject({ name: 'skog.png', storedWidth: 1600, storedHeight: 800, aiGenerated: true })
    expect(answer.image).toMatchObject({ width: 1024, height: 512 })
    expect(await sharp(answer.image.bytes).metadata()).toMatchObject({ width: 1024, height: 512 })
  })

  it('følger lengste side for et stående bilde, og forstørrer aldri', async () => {
    const target = await deck()
    const assetId = await store(target, 300, 600)
    expect((await view(target, assetId, { maxEdge: 200 })).image).toMatchObject({ width: 100, height: 200 })
    expect((await view(target, assetId)).image).toMatchObject({ width: 300, height: 600 })
  })

  it('viser ikke filer fra en annen presentasjon, og henviser til sliden for en vektorfil', async () => {
    const target = await deck()
    const foreign = await store(target, 20, 20)
    const other = await newAgentDeck(target.context)
    const ask = (presentationId: string, assetId: string) =>
      agentRefusal(target.context, 'get_image', { presentationId, assetId })
    expect((await ask(other.presentationId, foreign)).code).toBe('ASSET_NOT_FOUND')

    const { assetId } = await agentOperation<{ assetId: string }>(target.context, 'create_svg_asset', {
      presentationId: target.presentationId,
      name: 'figur',
      svgMarkup: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    })
    expect((await ask(target.presentationId, assetId)).code).toBe('UNSUPPORTED_MEDIA_TYPE')
  })

  it('sier fra når installasjonen ikke kan behandle bilder', async () => {
    const target = await deck()
    const assetId = await store(target, 20, 20)
    delete target.context.processRaster
    expect((await agentRefusal(target.context, 'get_image', { presentationId: target.presentationId, assetId })).code).toBe('PREVIEW_UNAVAILABLE')
  })
})
