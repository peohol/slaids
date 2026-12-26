/**
 * Bildeplanen gjennom verktøyene: et arbeidsgrunnlag som blir stående når
 * bildene kommer på plass, og der en liten endring er et lite kall.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { MAX_IMAGE_SERIES_CHARS } from '../domain/constants'
import { depositIsOpen } from '../domain/imageDeposit'
import type { ImageBriefView } from './operations/deck'
import {
  agentOperation,
  agentRefusal,
  closeTestDatabases,
  newAgentDeck,
  storedPresentation,
  testAgentContext,
  zoneIdsOf,
  type TestDeckContext,
} from './testDeck'

afterEach(closeTestDatabases)

const SUBJECTS = ['En okapi i regnskogen.', 'En strutseflokk på savannen.', 'En skilpadde i brenningene.']

interface PlannedDeck {
  context: TestDeckContext
  presentationId: string
  slideId: string
  zones: string[]
  ids: string[]
}

const plan = (deck: Omit<PlannedDeck, 'ids'>, input: Record<string, unknown>) =>
  agentOperation<ImageBriefView>(deck.context, 'plan_deck_images', { presentationId: deck.presentationId, ...input })
const read = (deck: PlannedDeck, input: Record<string, unknown> = {}) =>
  agentOperation<ImageBriefView>(deck.context, 'get_image_brief', { presentationId: deck.presentationId, ...input })

/** Tre bildesoner på én slide, alle med hver sin oppføring. */
async function plannedDeck(): Promise<PlannedDeck> {
  const context = testAgentContext()
  const { presentationId, slideId, rootNodeId } = await newAgentDeck(context)
  await agentOperation(context, 'split_zone', { presentationId, slideId, nodeId: rootNodeId, axis: 'x', weights: [1, 1, 1] })
  const zones = await zoneIdsOf(context, presentationId, slideId)
  for (const nodeId of zones) {
    await agentOperation(context, 'set_zone_card', { presentationId, slideId, nodeId, kind: 'image' })
  }
  await agentOperation(context, 'set_image_context', { presentationId, context: 'Akvarell, dempede farger.' })
  const deck = { context, presentationId, slideId, zones }
  const written = await plan(deck, {
    images: zones.map((nodeId, index) => ({
      slideId,
      nodeId,
      subject: SUBJECTS[index],
      composition: 'Hele dyret, midtstilt.',
      series: 'Dyr',
    })),
  })
  return { ...deck, ids: written.images.map((image) => image.imagePlanId) }
}

/** Sett en fil i sonen, og svar med id-en den fikk. */
async function fill(deck: PlannedDeck, zone: number, color: string, replace = false): Promise<string> {
  const { context, presentationId, slideId } = deck
  const { assetId } = await agentOperation<{ assetId: string }>(context, 'create_svg_asset', {
    presentationId,
    name: color,
    svgMarkup: `<svg viewBox="0 0 120 60"><rect width="120" height="60" fill="${color}"/></svg>`,
  })
  await agentOperation(context, 'set_zone_asset', { presentationId, slideId, nodeId: deck.zones[zone], assetId, replace })
  return assetId
}

describe('plan_deck_images', () => {
  it('endrer bare oppføringen og feltet kallet nevner', async () => {
    const deck = await plannedDeck()
    const before = (await read(deck)).images

    await plan(deck, { images: [{ imagePlanId: deck.ids[1], subject: 'En ensom struts i motlys.' }] })

    const after = (await read(deck)).images
    expect(after).toEqual([before[0], { ...before[1], subject: 'En ensom struts i motlys.' }, before[2]])
  })

  it('fjerner bare oppføringen som er nevnt, og tar bildet ut av serien med null', async () => {
    const deck = await plannedDeck()
    const written = await plan(deck, {
      images: [{ imagePlanId: deck.ids[0], series: null }],
      removeImagePlanIds: [deck.ids[2]],
    })
    expect(written.images.map((image) => [image.imagePlanId, image.series])).toEqual([
      [deck.ids[0], null],
      [deck.ids[1], 'Dyr'],
    ])
  })

  it('avviser en ukjent id, en ny oppføring uten motiv og et for langt serienavn', async () => {
    const deck = await plannedDeck()
    const refuse = (images: Record<string, unknown>[]) =>
      agentRefusal(deck.context, 'plan_deck_images', { presentationId: deck.presentationId, images })
    await plan(deck, { removeImagePlanIds: [deck.ids[0]] })
    const before = await storedPresentation(deck.context, deck.presentationId)

    expect((await refuse([{ imagePlanId: deck.ids[0], subject: 'Borte.' }])).code).toBe('INVALID_ARGUMENT')
    expect((await refuse([{ slideId: deck.slideId, nodeId: deck.zones[0], composition: 'Nært.' }])).code).toBe('INVALID_ARGUMENT')
    expect(
      (await refuse([{ imagePlanId: deck.ids[1], series: 'x'.repeat(MAX_IMAGE_SERIES_CHARS + 1) }])).code,
    ).toBe('INVALID_INPUT')
    expect(await storedPresentation(deck.context, deck.presentationId)).toEqual(before)
  })
})

describe('get_image_brief', () => {
  it('beholder beskrivelsen av bildet som er på plass, og bestiller bare resten', async () => {
    const deck = await plannedDeck()
    const assetId = await fill(deck, 0, 'teal')

    const whole = await read(deck)
    expect(whole.images.map((image) => [image.number, image.status, image.assetId])).toEqual([
      [1, 'placed', assetId],
      [2, 'missing', null],
      [3, 'missing', null],
    ])
    expect(whole.images[0].subject).toBe(SUBJECTS[0])
    expect(whole.brief).toContain('Lag nøyaktig 2 separate bilder')
    expect(whole.brief).not.toContain(SUBJECTS[0])

    const remaining = await read(deck, { remainingOnly: true })
    expect(remaining.images.map((image) => image.imagePlanId)).toEqual(deck.ids.slice(1))
    expect(remaining.imageCount).toBe(3)
  })

  it('sier fra om en id som ikke finnes i planen', async () => {
    const deck = await plannedDeck()
    const input = { presentationId: deck.presentationId, imagePlanIds: [deck.ids[0], 'pi_borte'] }
    expect(await agentRefusal(deck.context, 'get_image_brief', input)).toMatchObject({
      code: 'INVALID_ARGUMENT',
      details: { imagePlanIds: ['pi_borte'] },
    })
  })

  it('gir en selvstendig bestilling for ett bilde, også når det er på plass', async () => {
    const deck = await plannedDeck()
    await fill(deck, 0, 'teal')
    const { images, brief } = await read(deck, { imagePlanIds: [deck.ids[0]] })
    expect(brief).toBeNull()
    expect(images).toHaveLength(1)
    expect(images[0].prompt).toContain(SUBJECTS[0])
    expect(images[0].prompt).toContain('Akvarell, dempede farger.')
    expect(images[0].prompt).not.toContain(SUBJECTS[1])
  })

  it('følger ett bilde fra merket for utskifting til byttet', async () => {
    const deck = await plannedDeck()
    const old = await fill(deck, 0, 'teal')
    for (const zone of [1, 2]) await fill(deck, zone, `rgb(${zone},0,0)`)
    expect((await read(deck)).workflow.complete).toBe(true)

    const marked = await plan(deck, { images: [{ imagePlanId: deck.ids[0], replace: true }] })
    expect(marked.images[0]).toMatchObject({ status: 'replace', assetId: old })
    expect(marked.workflow.complete).toBe(false)
    expect((await read(deck, { remainingOnly: true })).images.map((image) => image.imagePlanId)).toEqual([deck.ids[0]])

    const next = await fill(deck, 0, 'navy', true)
    const done = await read(deck)
    expect(done.images[0]).toMatchObject({ imagePlanId: deck.ids[0], status: 'placed', assetId: next })
    expect(done.workflow.complete).toBe(true)
    expect(done.deposit?.status).toBe('completed')
  })

  it('holder deponeringen i takt når en fil settes inn med set_zone_asset', async () => {
    const deck = await plannedDeck()
    expect((await read(deck)).deposit).toEqual({ status: 'pending', expectedCount: 3 })
    await fill(deck, 0, 'teal')
    expect((await read(deck)).deposit).toEqual({ status: 'pending', expectedCount: 2 })
    expect(depositIsOpen(await storedPresentation(deck.context, deck.presentationId))).toBe(true)
  })

  it('finner igjen et bilde som er parkert, og melder det når bildesonen er borte for godt', async () => {
    const deck = await plannedDeck()
    const { context, presentationId, slideId } = deck
    await agentOperation(context, 'delete_zone', { presentationId, slideId, nodeId: deck.zones[2] })
    const parked = await read(deck)
    expect(parked.images.at(-1)).toMatchObject({
      imagePlanId: deck.ids[2],
      status: 'detached',
      inSandbox: true,
      number: null,
      slideId: null,
      subject: SUBJECTS[2],
    })
    expect(parked.issues).toEqual([])

    const { items } = await agentOperation<{ items: { itemId: string }[] }>(context, 'list_sandbox_items', { presentationId })
    await agentOperation(context, 'delete_sandbox_item', { presentationId, itemId: items[0].itemId })
    const lost = await read(deck)
    expect(lost.images.at(-1)).toMatchObject({ imagePlanId: deck.ids[2], status: 'detached', inSandbox: false })
    expect(lost.issues).toContainEqual(expect.objectContaining({ code: 'ZONE_GONE', imagePlanId: deck.ids[2] }))
  })
})
