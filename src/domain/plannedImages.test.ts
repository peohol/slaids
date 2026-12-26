/**
 * Bildeplanen over tid: hva som skjer med en oppføring når dekket endres rundt den.
 */

import { describe, expect, it } from 'vitest'
import { duplicateLayoutNode, clearLayoutNode, copyZoneContent, moveZoneContent, setZoneContent } from './commands/layout'
import { registerAsset, replaceAssetUses } from './commands/assets'
import { setContentKind, setImageAsset } from './commands/content'
import { updateImagePlan, type PlannedImageChange } from './commands/imagePlan'
import { moveSlideToSandbox, placeSandboxItem, restoreSandboxSlide } from './commands/sandbox'
import { deleteSlide, duplicateSlide, moveSlide } from './commands/slides'
import { placeZoneImage } from './commands/zoneImage'
import { createImage, imagePanelOf } from './content'
import { depositIsOpen, depositSlots } from './imageDeposit'
import { checkImagePlan, composeImageBrief, detachedPlannedImages, resolveImagePlan } from './imagePlan'
import { collectContent, createLeaf, createSplit } from './layout'
import { createPresentation, createSlide, duplicatePresentationDocument, findContentSlide } from './presentation'
import type { Result } from './result'
import { validatePresentation } from './schema'
import { buildSharedSnapshot } from './sharing'
import type { AssetRef, Presentation } from './types'

const MOTIFS = ['Fjord i morgenlys', 'Reinflokk på vidda', 'Fiskevær under nordlys']

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  return result.value
}

/** Tre slides med ett planlagt bilde og en tom sone hver. */
function plannedDeck() {
  const base = createPresentation({ title: 'Nord-Norge' })
  const slides = MOTIFS.map(() => ({
    ...createSlide(),
    root: createSplit('x', [1, 1], [createLeaf(createImage()), createLeaf()]),
  }))
  const zones = slides.map((slide) => ({
    slideId: slide.id,
    nodeId: slide.root.children[0].id,
    emptyId: slide.root.children[1].id,
  }))
  const deck = must(
    updateImagePlan(
      { ...base, imageContext: 'Dokumentarfoto, kaldt lys.', slides: [base.slides[0], ...slides] },
      {
        changes: zones.map(({ slideId, nodeId }, index) => ({
          slideId,
          nodeId,
          subject: MOTIFS[index],
          composition: 'Vid scene.',
        })),
      },
    ),
  )
  return { deck, zones, ids: (deck.imagePlan ?? []).map((entry) => entry.id) }
}

function asset(id: string): AssetRef {
  return { id, name: `${id}.png`, mimeType: 'image/png', byteSize: 1, width: 16, height: 9, isVector: false }
}

function withImage(deck: Presentation, zone: { slideId: string; nodeId: string }, id: string): Presentation {
  return must(placeZoneImage(deck, { slideId: zone.slideId, nodeId: zone.nodeId, asset: asset(id) })).presentation
}

function change(deck: Presentation, ...changes: PlannedImageChange[]): Presentation {
  return must(updateImagePlan(deck, { changes }))
}

const statuses = (deck: Presentation) => resolveImagePlan(deck).map((image) => image.status)
const subjects = (deck: Presentation) => resolveImagePlan(deck).map((image) => image.plan.subject)

describe('en oppføring følger bildesonen sin', () => {
  it('når slides bytter rekkefølge: bare nummeret endres', () => {
    const { deck, zones, ids } = plannedDeck()
    const moved = must(moveSlide(deck, zones[2].slideId, 1))
    expect(resolveImagePlan(moved).map((image) => [image.number, image.plan.id, image.slideId])).toEqual([
      [1, ids[2], zones[2].slideId],
      [2, ids[0], zones[0].slideId],
      [3, ids[1], zones[1].slideId],
    ])
  })

  it('når innholdet flyttes til en annen sone og en annen slide', () => {
    const { deck, zones, ids } = plannedDeck()
    const moved = must(
      moveZoneContent(deck, {
        slideId: zones[0].slideId,
        fromNodeId: zones[0].nodeId,
        toSlideId: zones[1].slideId,
        toNodeId: zones[1].emptyId,
      }),
    ).presentation
    const image = resolveImagePlan(moved).find(({ plan }) => plan.id === ids[0])
    expect([image?.slideId, image?.nodeId]).toEqual([zones[1].slideId, zones[1].emptyId])
  })

  it('når sonen bytter bildetype, og når et nytt bilde erstatter det gamle innholdet', () => {
    const { deck, zones, ids } = plannedDeck()
    const [zone] = zones
    const card = must(setContentKind(deck, { slideId: zone.slideId, nodeId: zone.nodeId, kind: 'titled-image-card' }))
    expect(resolveImagePlan(card)[0].plan.id).toBe(ids[0])

    const filled = withImage(card, zone, 'a_1')
    const registered = must(registerAsset(filled, asset('a_2')))
    const replaced = must(
      setZoneContent(registered, { slideId: zone.slideId, nodeId: zone.nodeId, content: createImage('a_2'), replace: true }),
    ).presentation
    expect(resolveImagePlan(replaced)[0]).toMatchObject({ plan: { id: ids[0] }, assetId: 'a_2', status: 'placed' })
  })

  it('til sandkassen og tilbake, uten at planen regnes som ødelagt', () => {
    const { deck, zones, ids } = plannedDeck()
    const parkedSlide = must(moveSlideToSandbox(deck, zones[0].slideId))
    expect(detachedPlannedImages(parkedSlide)).toMatchObject([{ plan: { id: ids[0] }, inSandbox: true }])
    expect(checkImagePlan(parkedSlide).map((issue) => issue.code)).not.toContain('ZONE_GONE')
    const back = must(restoreSandboxSlide(parkedSlide, { slideId: zones[0].slideId }))
    expect(resolveImagePlan(back).map((image) => image.plan.id)).toEqual([ids[1], ids[2], ids[0]])

    const cleared = must(clearLayoutNode(deck, { slideId: zones[1].slideId, nodeId: zones[1].nodeId })).presentation
    expect(detachedPlannedImages(cleared)).toMatchObject([{ plan: { id: ids[1] }, inSandbox: true }])
    const placed = must(
      placeSandboxItem(cleared, {
        itemId: cleared.sandbox[0].id,
        slideId: zones[0].slideId,
        nodeId: zones[0].emptyId,
      }),
    ).presentation
    expect(subjects(placed)).toEqual([MOTIFS[0], MOTIFS[1], MOTIFS[2]])
  })
})

describe('en oppføring som mister bildesonen sin', () => {
  it('beholder beskrivelsen, meldes, og kan knyttes til en ny sone', () => {
    const { deck, zones, ids } = plannedDeck()
    const deleted = must(deleteSlide(deck, zones[1].slideId))
    expect(detachedPlannedImages(deleted)).toMatchObject([{ plan: { subject: MOTIFS[1] }, inSandbox: false }])
    expect(checkImagePlan(deleted)).toContainEqual(
      expect.objectContaining({ code: 'ZONE_GONE', imagePlanId: ids[1], message: expect.stringContaining(MOTIFS[1]) }),
    )

    const zone = { slideId: zones[0].slideId, nodeId: zones[0].emptyId }
    const withZone = must(setZoneContent(deleted, { ...zone, content: createImage() })).presentation
    const relinked = change(withZone, { id: ids[1], ...zone })
    expect(resolveImagePlan(relinked)[1]).toMatchObject({ ...zone, plan: { id: ids[1], subject: MOTIFS[1] } })
    expect(checkImagePlan(relinked)).toEqual([])
  })

  it('er løsnet når sonen blir tekst, og på plass igjen når den blir et bilde', () => {
    const { deck, zones, ids } = plannedDeck()
    const zone = { slideId: zones[0].slideId, nodeId: zones[0].nodeId }
    const text = must(setContentKind(deck, { ...zone, kind: 'untitled-card' }))
    expect(detachedPlannedImages(text).map(({ plan }) => plan.id)).toEqual([ids[0]])
    expect(resolveImagePlan(must(setContentKind(text, { ...zone, kind: 'image' })))[0].plan.id).toBe(ids[0])
  })
})

describe('kopier', () => {
  it('får sin egen oppføring når en slide dupliseres', () => {
    const { deck, zones, ids } = plannedDeck()
    const copied = must(duplicateSlide(withImage(deck, zones[0], 'a_1'), zones[0].slideId))
    expect(subjects(copied)).toEqual([MOTIFS[0], ...MOTIFS])
    expect(statuses(copied)).toEqual(['placed', 'placed', 'missing', 'missing'])
    const [original, copy] = resolveImagePlan(copied)
    expect(original.plan.id).toBe(ids[0])
    expect(ids).not.toContain(copy.plan.id)

    // De to er uavhengige: å merke kopien rører ikke originalen.
    const marked = change(copied, { id: copy.plan.id, replace: true, subject: 'Fjord om vinteren' })
    expect(statuses(marked)).toEqual(['placed', 'replace', 'missing', 'missing'])
    expect(subjects(marked)[0]).toBe(MOTIFS[0])
  })

  it('får sin egen oppføring når en sone dupliseres eller innholdet kopieres', () => {
    const { deck, zones } = plannedDeck()
    const [zone] = zones
    const duplicated = must(duplicateLayoutNode(deck, { slideId: zone.slideId, nodeId: zone.nodeId })).presentation
    expect(subjects(duplicated)).toEqual([MOTIFS[0], ...MOTIFS])
    const copied = must(
      copyZoneContent(deck, { slideId: zone.slideId, fromNodeId: zone.nodeId, toNodeId: zone.emptyId }),
    ).presentation
    expect(subjects(copied)).toEqual([MOTIFS[0], ...MOTIFS])
  })

  it('av hele presentasjonen har hele planen, også det parkerte', () => {
    const { deck, zones } = plannedDeck()
    const parked = must(moveSlideToSandbox(change(withImage(deck, zones[0], 'a_1'), { ...zoneOf(zones[0]), replace: true }), zones[2].slideId))
    const copy = duplicatePresentationDocument(parked).presentation
    expect(subjects(copy)).toEqual([MOTIFS[0], MOTIFS[1]])
    expect(statuses(copy)).toEqual(['replace', 'missing'])
    expect(detachedPlannedImages(copy)).toMatchObject([{ plan: { subject: MOTIFS[2] }, inSandbox: true }])
    expect(validatePresentation(copy).ok).toBe(true)
  })
})

function zoneOf({ slideId, nodeId }: { slideId: string; nodeId: string }) {
  return { slideId, nodeId }
}

describe('å endre planen', () => {
  it('rører bare oppføringen og feltene som er nevnt', () => {
    const { deck, ids } = plannedDeck()
    const changed = change(deck, { id: ids[1], subject: 'Rein i snødrev', series: ' Dyreliv ' })
    expect(changed.imagePlan).toEqual([
      deck.imagePlan?.[0],
      { ...deck.imagePlan?.[1], subject: 'Rein i snødrev', series: 'Dyreliv' },
      deck.imagePlan?.[2],
    ])
    expect(change(changed, { id: ids[1], series: null }).imagePlan?.[1]).not.toHaveProperty('series')
  })

  it('finner oppføringen av sonen når id-en ikke er oppgitt', () => {
    const { deck, zones, ids } = plannedDeck()
    const changed = change(deck, { ...zoneOf(zones[0]), avoid: 'Cruiseskip' })
    expect(changed.imagePlan?.[0]).toMatchObject({ id: ids[0], subject: MOTIFS[0], avoid: 'Cruiseskip' })
    expect(changed.imagePlan).toHaveLength(3)
  })

  it('lar bildet stå når oppføringen fjernes', () => {
    const { deck, zones, ids } = plannedDeck()
    const marked = change(withImage(deck, zones[0], 'a_1'), { id: ids[0], replace: true })
    const removed = must(updateImagePlan(marked, { removeIds: [ids[0]] }))
    expect(subjects(removed)).toEqual([MOTIFS[1], MOTIFS[2]])
    const slide = findContentSlide(removed, zones[0].slideId)
    const [panel] = collectContent(slide!.root).map(imagePanelOf)
    expect(panel?.assetId).toBe('a_1')
    expect(panel).not.toHaveProperty('replacementWanted')
  })

  it('avviser det som er tvetydig eller ufullstendig, uten å endre noe', () => {
    const { deck, zones, ids } = plannedDeck()
    const refused: PlannedImageChange[][] = [
      [{ id: 'pi_finnes_ikke', subject: 'x' }],
      [{ subject: 'Uten sone', composition: 'Vid' }],
      [{ slideId: zones[0].slideId, subject: 'Halv adresse' }],
      [{ id: ids[0], ...zoneOf(zones[1]) }],
      [{ id: ids[0], subject: ' ' }],
      [{ id: ids[0], avoid: 'a' }, { ...zoneOf(zones[0]), avoid: 'b' }],
      [{ id: ids[0], replace: true }],
      [{ slideId: zones[0].slideId, nodeId: zones[0].emptyId, subject: 'Tom sone', composition: 'Vid' }],
    ]
    for (const changes of refused) {
      expect(updateImagePlan(deck, { changes }).ok, JSON.stringify(changes)).toBe(false)
    }
  })

  it('uten endringer retter bare numrene etter at slides er flyttet', () => {
    const { deck, zones } = plannedDeck()
    expect(must(updateImagePlan(deck, {}))).toBe(deck)
    const moved = must(moveSlide(deck, zones[2].slideId, 1))
    expect(checkImagePlan(moved).map((issue) => issue.code)).toContain('PLACEHOLDER_STALE')
    const synced = must(updateImagePlan(moved, {}))
    expect(checkImagePlan(synced)).toEqual([])
    expect(synced.imagePlan).toEqual(moved.imagePlan)
  })
})

describe('et bilde som skal byttes ut', () => {
  it('bestilles på nytt med samme nummer, og er på plass når et annet er satt inn', () => {
    const { deck, zones, ids } = plannedDeck()
    const all = zones.reduce((next, zone, index) => withImage(next, zone, `a_${index}`), deck)
    expect(composeImageBrief(all)).toBeNull()

    const marked = change(all, { id: ids[1], replace: true })
    expect(statuses(marked)).toEqual(['placed', 'replace', 'placed'])
    expect(composeImageBrief(marked)).toMatch(/^Lag nøyaktig 1 bilde[^]*BILDE 2\n[^]*Reinflokk/)
    expect(depositSlots(marked)).toMatchObject([{ index: 2, filled: false }])

    // Samme fil på nytt er ikke et bytte. En mindre utgave av den er det heller ikke.
    const smaller = must(replaceAssetUses(marked, { fromId: 'a_1', to: asset('a_1_liten') }))
    expect(statuses(smaller)).toEqual(['placed', 'replace', 'placed'])

    expect(statuses(withImage(smaller, zones[1], 'a_ny'))).toEqual(['placed', 'placed', 'placed'])
    expect(statuses(change(marked, { id: ids[1], replace: false }))).toEqual(['placed', 'placed', 'placed'])
  })

  it('er bare et bilde som mangler når noen fjerner det', () => {
    const { deck, zones, ids } = plannedDeck()
    const marked = change(withImage(deck, zones[0], 'a_1'), { id: ids[0], replace: true })
    const removed = must(setImageAsset(marked, { ...zoneOf(zones[0]), assetId: null }))
    expect(statuses(removed)[0]).toBe('missing')
    expect(statuses(withImage(removed, zones[0], 'a_1'))[0]).toBe('placed')
  })

  it('viser ikke merket for publikum', () => {
    const { deck, zones, ids } = plannedDeck()
    const marked = change(withImage(deck, zones[0], 'a_1'), { id: ids[0], replace: true })
    expect(JSON.stringify(marked)).toContain('replacementWanted')
    const published = JSON.stringify(buildSharedSnapshot(marked))
    expect(published).not.toMatch(/replacementWanted|imagePlan|pi_|aiGenerated/)
  })
})

describe('deponeringen når bilder settes inn ett om gangen', () => {
  it('ber ikke om bilder som er på plass, og er ferdig når det siste er det', () => {
    const { deck, zones } = plannedDeck()
    const first = withImage(deck, zones[0], 'a_1')
    expect(depositSlots(first).map((slot) => slot.index)).toEqual([2, 3])
    expect(depositIsOpen(first)).toBe(true)
    const done = withImage(withImage(first, zones[1], 'a_2'), zones[2], 'a_3')
    expect(done.imageDeposit?.status).toBe('completed')
    expect(depositSlots(done)).toEqual([])
  })

  it('beholder plassen når den samme filen settes inn igjen', () => {
    const { deck, zones, ids } = plannedDeck()
    const all = zones.reduce((next, zone, index) => withImage(next, zone, `a_${index}`), deck)
    const marked = change(all, { id: ids[1], replace: true })
    const again = withImage(marked, zones[1], 'a_1')
    expect(depositSlots(again).map((slot) => slot.index)).toEqual([2])
    expect(depositIsOpen(again)).toBe(true)
    expect(withImage(again, zones[1], 'a_ny').imageDeposit?.status).toBe('completed')
  })
})
