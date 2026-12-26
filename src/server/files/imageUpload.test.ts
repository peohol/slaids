// @vitest-environment node
/**
 * `upload_image` fra adresse til slide, med den ekte nedlastingen, den ekte
 * bildebehandlingen og et ekte lager. Bare nettet er byttet ut.
 */

import sharp from 'sharp'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { hashBytes } from '../../domain/assetHash'
import { imagePanelOf } from '../../domain/content'
import { collectLeaves } from '../../domain/layout'
import { docToPlainText } from '../../domain/richdoc'
import type { ContentSlide, Presentation } from '../../domain/types'
import { contentAt } from '../../domain/testDecks'
import { blobToBytes } from '../../persistence/blob'
import { RepositoryError } from '../../persistence/repository'
import type { ImageBriefView, PlannedImageView } from '../../agent/operations/deck'
import type { UploadedImage } from '../../agent/operations/imageUpload'
import {
  agentOperation,
  agentRefusal,
  closeTestDatabases,
  newAgentDeck,
  storedPresentation,
  testAgentContext,
  zoneIdsOf,
  type TestDeckContext,
} from '../../agent/testDeck'
import { clientFileFetcher } from './clientFile'
import { sharpRasterProcess } from './raster'

const PICTURES = ['rød', 'grønn', 'blå', 'gul', 'fiolett'] as const
type Picture = (typeof PICTURES)[number]
const files = new Map<string, Uint8Array>()

/** Støy over en farge: et bilde som er stort nok til at optimaliseringen har noe å gjøre. */
async function noisy(seed: number): Promise<Uint8Array> {
  const [width, height] = [320, 200]
  const data = Buffer.alloc(width * height * 3)
  let state = seed
  for (let i = 0; i < data.length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    data[i] = 60 + (state >>> 24) / 2
  }
  return new Uint8Array(await sharp(data, { raw: { width, height, channels: 3 } }).png().toBuffer())
}

beforeAll(async () => {
  for (const [index, name] of PICTURES.entries()) files.set(name, await noisy(index + 1))
})
afterEach(closeTestDatabases)

const address = (name: string): string => `https://files.oaiusercontent.com/${encodeURIComponent(name)}?sig=hemmelig`
const file = (name: string) => ({
  download_url: address(name),
  file_id: `file-${name}`,
  mime_type: 'image/png',
  file_name: `${name}.png`,
})

const nett = vi.fn((input: string | URL | Request): Promise<Response> => {
  const name = decodeURIComponent(new URL(String(input)).pathname.slice(1))
  const bytes = files.get(name)
  return Promise.resolve(bytes ? new Response(bytes.slice()) : new Response(null, { status: 403 }))
})

interface Slide {
  context: TestDeckContext
  presentationId: string
  slideId: string
  zones: string[]
}

async function slideWithZones(count: number): Promise<Slide> {
  nett.mockClear()
  const context = testAgentContext({
    fetchFile: clientFileFetcher({ fetch: nett }),
    processRaster: sharpRasterProcess,
  })
  const { presentationId, slideId, rootNodeId } = await newAgentDeck(context)
  if (count === 1) return { context, presentationId, slideId, zones: [rootNodeId] }
  await agentOperation(context, 'split_zone', {
    presentationId,
    slideId,
    nodeId: rootNodeId,
    axis: 'x',
    weights: Array.from({ length: count }, () => 1),
  })
  return { context, presentationId, slideId, zones: await zoneIdsOf(context, presentationId, slideId) }
}

const call = (slide: Slide, zone: number, picture: string, extra: Record<string, unknown> = {}) => ({
  presentationId: slide.presentationId,
  slideId: slide.slideId,
  nodeId: slide.zones[zone],
  file: file(picture),
  ...extra,
})
const upload = (slide: Slide, zone: number, picture: Picture, extra?: Record<string, unknown>) =>
  agentOperation<UploadedImage>(slide.context, 'upload_image', call(slide, zone, picture, extra))
const refused = (slide: Slide, zone: number, picture: string, extra?: Record<string, unknown>) =>
  agentRefusal(slide.context, 'upload_image', call(slide, zone, picture, extra))

const stored = (slide: Slide): Promise<Presentation> => storedPresentation(slide.context, slide.presentationId)
async function contentOf(slide: Slide, zone: number) {
  const page = contentAt(await stored(slide), 1) as ContentSlide
  return collectLeaves(page.root).find((leaf) => leaf.id === slide.zones[zone])?.content ?? null
}
const storedFiles = (slide: Slide): Promise<number> => slide.context.database.assets.count()

async function titledCard(slide: Slide, zone: number, title: string): Promise<void> {
  await agentOperation(slide.context, 'set_zone_card', {
    presentationId: slide.presentationId,
    slideId: slide.slideId,
    nodeId: slide.zones[zone],
    kind: 'titled-image-card',
    title: [{ text: title }],
  })
}

describe('et bilde fra klienten til en sone', () => {
  it('lagres, plasseres og kvitteres for i ett kall', async () => {
    const slide = await slideWithZones(1)
    const receipt = await upload(slide, 0, 'rød', { name: 'Rødt landskap.png' })

    const original = files.get('rød') as Uint8Array
    expect(receipt).toMatchObject({
      success: true,
      presentationId: slide.presentationId,
      slideId: slide.slideId,
      nodeId: slide.zones[0],
      name: 'Rødt landskap.webp',
      mimeType: 'image/webp',
      width: 320,
      height: 200,
      originalSizeBytes: original.byteLength,
      originalSha256: await hashBytes(original),
      optimized: true,
      received: true,
      stored: true,
      placed: true,
      deduplicated: false,
      alreadyPlaced: false,
      replacedAssetId: null,
      imagePlan: null,
    })
    const content = await contentOf(slide, 0)
    expect(content && imagePanelOf(content)?.assetId).toBe(receipt.assetId)
    const kept = await slide.context.repository.getAsset(receipt.assetId)
    const bytes = await blobToBytes((kept as { blob: Blob }).blob)
    expect(bytes.byteLength).toBe(receipt.storedSizeBytes)
    expect(await sharp(bytes).metadata()).toMatchObject({ format: 'webp', width: 320, height: 200 })
  })

  it('lagrer aldri den midlertidige adressen, og viser den aldri', async () => {
    const slide = await slideWithZones(2)
    const receipt = await upload(slide, 0, 'rød')
    const failure = await refused(slide, 1, 'finnes-ikke')
    expect(failure).toMatchObject({
      code: 'FILE_UNAVAILABLE',
      details: { transfer: { received: false, stored: false, placed: false } },
    })
    const everything = JSON.stringify([receipt, failure, await stored(slide), await slide.context.database.assets.toArray()])
    expect(everything).not.toMatch(/hemmelig|oaiusercontent\.com\/|file-rød/)
  })

  it('beholder korttittel og bildeplan, og lar resten av bildene vente', async () => {
    const slide = await slideWithZones(2)
    await titledCard(slide, 0, 'Afarensis')
    await titledCard(slide, 1, 'Boisei')
    await agentOperation(slide.context, 'set_image_context', { presentationId: slide.presentationId, context: 'Fossiler.' })
    await agentOperation(slide.context, 'plan_deck_images', {
      presentationId: slide.presentationId,
      images: slide.zones.map((nodeId, index) => ({
        slideId: slide.slideId,
        nodeId,
        subject: `Motiv ${index}`,
        composition: 'Helfigur, midtstilt.',
        requirements: '',
        avoid: '',
      })),
    })
    expect((await upload(slide, 1, 'blå')).imagePlan).toEqual({
      imagePlanId: expect.any(String),
      number: 2,
      status: 'placed',
      remaining: 1,
    })

    const after = await contentOf(slide, 1)
    if (after?.kind !== 'titled-image-card') throw new Error('Kortet mistet typen sin.')
    expect(docToPlainText(after.title)).toBe('Boisei')
    expect(imagePanelOf(after)?.caption).toBeFalsy()
    expect((await upload(slide, 0, 'rød')).imagePlan).toMatchObject({ number: 1, remaining: 0 })
  })

  it('husker at bildet er laget av en bildegenerator, og bare når det er oppgitt', async () => {
    const slide = await slideWithZones(2)
    const generated = await upload(slide, 0, 'rød', { aiGenerated: true })
    const other = await upload(slide, 1, 'blå')
    const { assets } = await stored(slide)
    expect(assets.find((asset) => asset.id === generated.assetId)?.aiGenerated).toBe(true)
    expect(assets.find((asset) => asset.id === other.assetId)).not.toHaveProperty('aiGenerated')
  })

  it('beholder en ekte bildetekst og utsnittet når bildet byttes', async () => {
    const slide = await slideWithZones(1)
    const first = await upload(slide, 0, 'rød')
    const zone = { presentationId: slide.presentationId, slideId: slide.slideId, nodeId: slide.zones[0] }
    await agentOperation(slide.context, 'set_image_caption', { ...zone, position: 'bottom', spans: [{ text: 'Foto: Peder' }] })
    await agentOperation(slide.context, 'set_image_focus', { ...zone, x: 0.2, y: 0.7 })

    const second = await upload(slide, 0, 'blå', { replaceAssetId: first.assetId })
    expect(second.replacedAssetId).toBe(first.assetId)
    const content = await contentOf(slide, 0)
    const panel = content && imagePanelOf(content)
    expect(panel?.assetId).toBe(second.assetId)
    expect(panel && docToPlainText(panel.caption!.doc)).toBe('Foto: Peder')
    expect(panel?.focus).toEqual({ x: 0.2, y: 0.7 })
    // Den gamle filen er ikke ødelagt.
    expect((await stored(slide)).assets.map((asset) => asset.id)).toContain(first.assetId)
  })
})

describe('gjentatte og samtidige kall', () => {
  it('gjør ingenting når bildet alt er på plass, også med en gammel revisjon', async () => {
    const slide = await slideWithZones(1)
    const { revision } = await agentOperation<{ revision: string }>(slide.context, 'inspect_slide', {
      presentationId: slide.presentationId,
      slideId: slide.slideId,
    })
    const first = await upload(slide, 0, 'rød', { expectedRevision: revision })
    const before = await stored(slide)
    const again = await upload(slide, 0, 'rød', { expectedRevision: revision })
    expect(again).toMatchObject({ assetId: first.assetId, deduplicated: true, alreadyPlaced: true, revision: first.revision })
    expect(await stored(slide)).toEqual(before)
    expect(await storedFiles(slide)).toBe(1)
  })

  it('lagrer samme bilde én gang når det brukes i to soner', async () => {
    const slide = await slideWithZones(2)
    const first = await upload(slide, 0, 'rød')
    expect(await upload(slide, 1, 'rød')).toMatchObject({ assetId: first.assetId, deduplicated: true, alreadyPlaced: false })
    expect(await storedFiles(slide)).toBe(1)
  })

  it('gjenbruker en fil som tidligere ble lagret slik den var', async () => {
    const slide = await slideWithZones(1)
    const bytes = files.get('rød') as Uint8Array
    const plain = await agentOperation<{ assetId: string }>(slide.context, 'upload_asset', {
      presentationId: slide.presentationId,
      name: 'rød.png',
      content: { encoding: 'bytes', data: bytes },
    })
    expect(await upload(slide, 0, 'rød')).toMatchObject({ assetId: plain.assetId, deduplicated: true, placed: true })
  })

  it('kjenner igjen originalen i sonen selv om den optimaliserte utgaven ligger i en annen', async () => {
    const slide = await slideWithZones(2)
    await upload(slide, 0, 'rød')
    const zone = { presentationId: slide.presentationId, slideId: slide.slideId, nodeId: slide.zones[1] }
    const plain = await agentOperation<{ assetId: string }>(slide.context, 'upload_asset', {
      presentationId: slide.presentationId,
      name: 'rød.png',
      content: { encoding: 'bytes', data: files.get('rød') as Uint8Array },
    })
    await agentOperation(slide.context, 'set_zone_asset', { ...zone, assetId: plain.assetId })
    expect(await upload(slide, 1, 'rød')).toMatchObject({ assetId: plain.assetId, alreadyPlaced: true })
  })

  it('regner ikke bildet som på plass når det bare vises i en annen sone', async () => {
    const slide = await slideWithZones(2)
    const red = await upload(slide, 0, 'rød')
    const blue = await upload(slide, 1, 'blå')
    expect(await refused(slide, 1, 'rød')).toMatchObject({
      code: 'TARGET_OCCUPIED',
      details: { currentAssetId: blue.assetId },
    })
    expect(await upload(slide, 1, 'rød', { replaceAssetId: blue.assetId })).toMatchObject({
      assetId: red.assetId,
      deduplicated: true,
      alreadyPlaced: false,
      replacedAssetId: blue.assetId,
    })
  })

  it('får alle bildene på plass når de lastes opp samtidig', async () => {
    const slide = await slideWithZones(PICTURES.length)
    const receipts = await Promise.all(PICTURES.map((picture, zone) => upload(slide, zone, picture)))
    for (const [zone, receipt] of receipts.entries()) {
      const content = await contentOf(slide, zone)
      expect(content && imagePanelOf(content)?.assetId).toBe(receipt.assetId)
    }
    expect((await stored(slide)).assets).toHaveLength(PICTURES.length)
    expect(await storedFiles(slide)).toBe(PICTURES.length)
  })

  it('etterlater én fil når samme kall kommer to ganger samtidig', async () => {
    const slide = await slideWithZones(1)
    const [a, b] = await Promise.all([upload(slide, 0, 'rød'), upload(slide, 0, 'rød')])
    expect(a.assetId).toBe(b.assetId)
    expect(await storedFiles(slide)).toBe(1)
  })

  it('kvitterer for et kall der lagringen lyktes, men svaret ble borte', async () => {
    const slide = await slideWithZones(1)
    const { repository } = slide.context
    const save = repository.savePresentation.bind(repository)
    vi.spyOn(repository, 'savePresentation').mockImplementationOnce(async (...args) => {
      await save(...args)
      throw new RepositoryError('Forbindelsen ble brutt.')
    })
    const receipt = await upload(slide, 0, 'rød')
    expect(receipt).toMatchObject({ placed: true, alreadyPlaced: false })
    expect(await storedFiles(slide)).toBe(1)
  })
})

describe('metadata', () => {
  it('fjernes også når serveren ikke kan behandle bildet, og retningen beholdes', async () => {
    const slide = await slideWithZones(1)
    const process = vi.fn(() => Promise.reject(new Error('Bildet er for stort til å behandles på serveren.')))
    slide.context.processRaster = process
    const logg = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    files.set(
      'ferie',
      new Uint8Array(
        await sharp(files.get('rød') as Uint8Array)
          .withExif({ IFD0: { Model: 'Lommekamera' }, IFD3: { GPSLatitude: '59/1 54/1 0/1' } })
          .withMetadata({ orientation: 6 })
          .png()
          .toBuffer(),
      ),
    )
    const receipt = await agentOperation<UploadedImage>(slide.context, 'upload_image', call(slide, 0, 'ferie'))
    logg.mockRestore()
    // Uten forsøket er det ikke reserveveien som er prøvd.
    expect(process).toHaveBeenCalledOnce()
    expect(receipt.mimeType).toBe('image/png')
    const saved = await slide.context.repository.getAsset(receipt.assetId)
    const bytes = await blobToBytes(saved!.blob)
    expect(Buffer.from(files.get('ferie')!).includes('Lommekamera')).toBe(true)
    expect(Buffer.from(bytes).includes('Lommekamera')).toBe(false)
    expect((await sharp(bytes).metadata()).orientation).toBe(6)
  })
})

describe('det som ikke overskrives', () => {
  it('lar et annet bilde stå, og sier hvilket det er', async () => {
    const slide = await slideWithZones(1)
    const first = await upload(slide, 0, 'rød')
    expect(await refused(slide, 0, 'blå')).toMatchObject({
      code: 'TARGET_OCCUPIED',
      details: { currentAssetId: first.assetId, transfer: { received: true, stored: false, placed: false } },
    })
    expect(await storedFiles(slide)).toBe(1)
  })

  it('lar en forsinket erstatning være når noen har byttet bildet i mellomtiden', async () => {
    const slide = await slideWithZones(1)
    const first = await upload(slide, 0, 'rød')
    const newer = await upload(slide, 0, 'blå', { replaceAssetId: first.assetId })
    expect(await refused(slide, 0, 'gul', { replaceAssetId: first.assetId })).toMatchObject({
      code: 'TARGET_OCCUPIED',
      details: { currentAssetId: newer.assetId },
    })
    const content = await contentOf(slide, 0)
    expect(content && imagePanelOf(content)?.assetId).toBe(newer.assetId)
  })

  it('fyller ikke en sone som er tømt, når kallet gjaldt en erstatning', async () => {
    const slide = await slideWithZones(1)
    expect(await refused(slide, 0, 'gul', { replaceAssetId: 'asset_borte' })).toMatchObject({ code: 'TARGET_EMPTY' })
    expect(await storedFiles(slide)).toBe(0)
  })

  it('avviser en feil sone eller en gammel revisjon uten å hente filen', async () => {
    const slide = await slideWithZones(2)
    await agentOperation(slide.context, 'set_zone_text', {
      presentationId: slide.presentationId,
      slideId: slide.slideId,
      nodeId: slide.zones[0],
      blocks: [{ type: 'paragraph', spans: [{ text: 'Tekst' }] }],
    })
    expect(await refused(slide, 0, 'rød')).toMatchObject({ code: 'TARGET_OCCUPIED' })
    expect(await refused(slide, 1, 'rød', { nodeId: 'finnes-ikke' })).toMatchObject({ code: 'NODE_NOT_FOUND' })
    expect(await refused(slide, 1, 'rød', { slideId: 'finnes-ikke' })).toMatchObject({ code: 'SLIDE_NOT_FOUND' })
    expect(await refused(slide, 1, 'rød', { expectedRevision: 'gammel' })).toMatchObject({ code: 'CONFLICT' })
    expect(nett).not.toHaveBeenCalled()
  })

  it('stanser når presentasjonen ble endret mens filen ble hentet, og rydder etter seg', async () => {
    const slide = await slideWithZones(2)
    const { revision } = await agentOperation<{ revision: string }>(slide.context, 'inspect_slide', {
      presentationId: slide.presentationId,
      slideId: slide.slideId,
    })
    const { repository } = slide.context
    const put = repository.putAsset.bind(repository)
    vi.spyOn(repository, 'putAsset').mockImplementationOnce(async (...args) => {
      await put(...args)
      await agentOperation(slide.context, 'set_slide_title', {
        presentationId: slide.presentationId,
        slideId: slide.slideId,
        spans: [{ text: 'Endret av Peder' }],
      })
    })
    expect(await refused(slide, 0, 'rød', { expectedRevision: revision })).toMatchObject({
      code: 'CONFLICT',
      details: { transfer: { received: true, stored: false, placed: false } },
    })
    expect(await storedFiles(slide)).toBe(0)
  })
})

describe('filer som ikke kan brukes', () => {
  it('avviser alt som ikke er et helt rasterbilde', async () => {
    const slide = await slideWithZones(1)
    files.set('tekst', new TextEncoder().encode('ikke et bilde'))
    files.set('svg', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'))
    files.set('halv', (files.get('rød') as Uint8Array).slice(0, 4000))
    expect((await refused(slide, 0, 'tekst')).code).toBe('UNSUPPORTED_MEDIA_TYPE')
    expect((await refused(slide, 0, 'svg')).code).toBe('UNSUPPORTED_MEDIA_TYPE')
    expect((await refused(slide, 0, 'halv')).code).toBe('INVALID_IMAGE')
    expect(await storedFiles(slide)).toBe(0)
  })

  it('forklarer at feltet må være en fil', async () => {
    const slide = await slideWithZones(1)
    const failure = await refused(slide, 0, 'rød', { file: '/mnt/data/bilde.png' })
    expect(failure.code).toBe('INVALID_INPUT')
    expect(JSON.stringify(failure.details)).toContain('må være en fil klienten overfører')
  })

  it('lagrer filen som den er når bildebehandlingen svikter', async () => {
    const slide = await slideWithZones(1)
    slide.context.processRaster = () => Promise.reject(new Error('sharp mangler'))
    const logg = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await upload(slide, 0, 'rød')).toMatchObject({ mimeType: 'image/png', optimized: false, placed: true })
    expect(logg).toHaveBeenCalledOnce()
    logg.mockRestore()
  })

  it('sier fra når installasjonen ikke kan hente filer', async () => {
    const slide = await slideWithZones(1)
    slide.context.fetchFile = undefined
    expect(await refused(slide, 0, 'rød')).toMatchObject({ code: 'FILE_TRANSFER_UNAVAILABLE' })
  })
})

/*
 * Tjenersiden av en hel illustrert presentasjon. Filene er laget her, så testen sier
 * ingenting om at ChatGPT lager eller overfører bilder. Det prøves i ChatGPT.
 */
describe('en presentasjon med femten bilder i tre serier', () => {
  const SERIES = ['Fjellet', 'Kysten', 'Skogen']
  const HUES = ['i daggry', 'i storm', 'om vinteren', 'ved en elv', 'med folk']

  it('kan avbrytes, flyttes på, gjenopptas og rettes uten at ferdige bilder lages på nytt', async () => {
    const start = await slideWithZones(5)
    const { context, presentationId } = start
    const id = { presentationId }
    const slides = [start]
    for (const axis of ['y', 'x']) {
      const added = await agentOperation<{ slideId: string }>(context, 'add_slide', { ...id, title: axis })
      const [whole] = await zoneIdsOf(context, presentationId, added.slideId)
      const root = { ...id, slideId: added.slideId, nodeId: whole }
      await agentOperation(context, 'split_zone', { ...root, axis: 'x', weights: [2, 1, 1] })
      const [first] = await zoneIdsOf(context, presentationId, added.slideId)
      await agentOperation(context, 'split_zone', { ...root, nodeId: first, axis, weights: [1, 1, 1] })
      slides.push({ ...start, slideId: added.slideId, zones: await zoneIdsOf(context, presentationId, added.slideId) })
    }
    for (const slide of slides) {
      for (const [zone, nodeId] of slide.zones.entries()) {
        if (zone < 3) await agentOperation(context, 'set_zone_card', { ...id, slideId: slide.slideId, nodeId, kind: 'image' })
        else await titledCard(slide, zone, `Kort ${zone}`)
      }
    }
    await agentOperation(context, 'set_image_context', { ...id, context: 'Akvarell med dempede farger.' })
    await agentOperation(context, 'plan_deck_images', {
      ...id,
      images: slides.flatMap((slide, s) =>
        slide.zones.map((nodeId, zone) => ({
          slideId: slide.slideId,
          nodeId,
          subject: `${SERIES[s]} ${HUES[zone]}`,
          composition: 'Rolig forgrunn, motivet midt i bildet.',
          series: SERIES[s],
        })),
      ),
    })
    const read = (input: Record<string, unknown> = {}) =>
      agentOperation<ImageBriefView>(context, 'get_image_brief', { ...id, ...input })
    const plan = await read()
    expect(plan.images).toHaveLength(15)
    expect(plan.issues).toEqual([])
    expect(new Set(plan.images.map((image) => image.aspectRatio)).size).toBeGreaterThan(2)

    let seed = 100
    const send = async (image: PlannedImageView, picture = String(image.subject), extra: Record<string, unknown> = {}) => {
      if (!files.has(picture)) files.set(picture, await noisy((seed += 1)))
      return agentOperation<UploadedImage>(context, 'upload_image', {
        ...id,
        slideId: image.slideId,
        nodeId: image.nodeId,
        file: file(picture),
        aiGenerated: true,
        ...extra,
      })
    }
    const produce = async (series: string) => {
      const { images } = await read({ remainingOnly: true })
      const batch = images.filter((image) => image.series === series)
      expect(batch).toHaveLength(5)
      return Promise.all(batch.map((image) => send(image)))
    }

    // Seriene lages i en annen rekkefølge enn slidene, og arbeidet stopper etter to.
    await produce('Skogen')
    await produce('Fjellet')
    await agentOperation(context, 'move_slide', { ...id, slideId: slides[1].slideId, toIndex: 1 })

    // En ny samtale leser bare det som gjenstår, og det er de samme oppføringene.
    const rest = await read({ remainingOnly: true })
    const coast = plan.images.filter((image) => image.series === 'Kysten')
    expect(rest.images.map((image) => image.imagePlanId)).toEqual(coast.map((image) => image.imagePlanId))
    expect(rest.images.map((image) => image.number)).toEqual([1, 2, 3, 4, 5])
    expect(rest.workflow).toMatchObject({ stage: 'awaiting-images', complete: false, awaitingFileCount: 5 })
    const [first] = await produce('Kysten')
    expect(await send(coast[0])).toMatchObject({ alreadyPlaced: true, assetId: first.assetId })

    // Ett bilde byttes. De fjorten andre står.
    const before = (await read()).images
    await agentOperation(context, 'plan_deck_images', { ...id, images: [{ imagePlanId: coast[1].imagePlanId, replace: true }] })
    const [wanted] = (await read({ remainingOnly: true })).images
    expect(wanted.imagePlanId).toBe(coast[1].imagePlanId)
    await send(wanted, 'Kysten i storm, nytt forsøk', { replaceAssetId: wanted.assetId })

    const after = await read()
    expect(after.workflow).toMatchObject({ stage: 'images-in-deck', complete: true })
    expect(after.images.filter((image, i) => image.assetId !== before[i].assetId).map((image) => image.imagePlanId)).toEqual([
      coast[1].imagePlanId,
    ])
    // Hvert bilde ligger der motivet hører hjemme, i dokumentet slik det er lagret.
    const deck = await stored(start)
    expect(deck.assets).toHaveLength(16)
    const names = new Map(deck.assets.map((asset) => [asset.id, asset.name.replace(/\.\w+$/, '')]))
    for (const image of after.images) expect(names.get(image.assetId as string)).toContain(image.subject)
    expect(await agentOperation(context, 'validate_presentation', id)).toMatchObject({ valid: true })
  }, 30_000)
})
