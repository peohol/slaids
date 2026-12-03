/**
 * Gjennomsiktige og uskarpe kort gjennom agentverktøyene (§ 14.3): temaets
 * fire innstillinger i set_theme og get_presentation, kortets egne valg i
 * set_zone_card og inspect_slide – med den samme arven og de samme grensene
 * som editoren.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { SURFACE_BLUR_RANGE } from '../domain/surfaceEffect'
import { SlaidsDatabase } from '../persistence/db'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import type { ContentSlideInspection, PresentationView } from './operations/deck'
import { runOperation } from './registry'
import type { AgentContext, AgentError, AgentResult } from './types'

let counter = 0
const databases: SlaidsDatabase[] = []

function freshContext(): AgentContext {
  counter += 1
  const database = new SlaidsDatabase(`slaids-surface-${counter}`)
  databases.push(database)
  return { repository: new DexieSlaidsRepository(database) }
}

afterEach(async () => {
  while (databases.length > 0) await databases.pop()?.delete()
})

async function call<T>(context: AgentContext, name: string, input: Record<string, unknown>): Promise<AgentResult<T>> {
  return (await runOperation(context, name, input)) as AgentResult<T>
}

async function ok<T>(context: AgentContext, name: string, input: Record<string, unknown>): Promise<T> {
  const result = await call<T>(context, name, input)
  if (!result.ok) throw new Error(`Forventet suksess, fikk ${result.error.code}: ${result.error.message}`)
  return result.value
}

async function fails(context: AgentContext, name: string, input: Record<string, unknown>): Promise<AgentError> {
  const result = await call(context, name, input)
  if (result.ok) throw new Error(`Forventet at «${name}» ble avvist.`)
  return result.error
}

async function newDeck(context: AgentContext): Promise<{ presentationId: string; slideId: string; nodeId: string }> {
  const created = await ok<PresentationView>(context, 'create_presentation', { title: 'Effekter', firstSlideHasTitle: false })
  const slideId = created.slides[1].slideId
  const inspected = await ok<{ rootNodeId: string }>(context, 'inspect_slide', { presentationId: created.presentationId, slideId })
  return { presentationId: created.presentationId, slideId, nodeId: inspected.rootNodeId }
}

async function zoneEffects(context: AgentContext, deck: { presentationId: string; slideId: string; nodeId: string }) {
  const slide = await ok<ContentSlideInspection>(context, 'inspect_slide', { presentationId: deck.presentationId, slideId: deck.slideId })
  return slide.zones.find((zone) => zone.nodeId === deck.nodeId)?.surfaceEffects
}

describe('kortenes effekter gjennom agentverktøyene', () => {
  it('setter, beholder og nullstiller et korts egne valg, egenskap for egenskap', async () => {
    const context = freshContext()
    const deck = await newDeck(context)
    await ok(context, 'set_zone_card', { ...deck, kind: 'titled-card', title: [{ text: 'Tittel' }] })
    // Uten egne valg mangler feltet: kortet følger temaet.
    expect(await zoneEffects(context, deck)).toBeUndefined()

    await ok(context, 'set_zone_card', {
      ...deck,
      kind: 'titled-card',
      surfaceEffects: { card: { opacity: 0.4, blur: 10 }, cardTitle: { opacity: 0 } },
    })
    expect(await zoneEffects(context, deck)).toEqual({ card: { opacity: 0.4, blur: 10 }, cardTitle: { opacity: 0 } })

    // Utelatt beholdes, null arver.
    await ok(context, 'set_zone_card', { ...deck, kind: 'titled-card', surfaceEffects: { card: { blur: null } } })
    expect(await zoneEffects(context, deck)).toEqual({ card: { opacity: 0.4 }, cardTitle: { opacity: 0 } })
    await ok(context, 'set_zone_card', {
      ...deck,
      kind: 'titled-card',
      surfaceEffects: { card: { opacity: null }, cardTitle: { opacity: null } },
    })
    expect(await zoneEffects(context, deck)).toBeUndefined()
  })

  it('tar med effektene for flatene begge typene har ved en konvertering', async () => {
    const context = freshContext()
    const deck = await newDeck(context)
    await ok(context, 'set_zone_card', {
      ...deck,
      kind: 'titled-card',
      title: [{ text: 'Tittel' }],
      surfaceEffects: { card: { opacity: 0.5 }, cardTitle: { blur: 6 } },
    })
    await ok(context, 'set_zone_card', { ...deck, kind: 'untitled-card' })
    expect(await zoneEffects(context, deck)).toEqual({ card: { opacity: 0.5 } })
  })

  it('avviser en flate innholdstypen ikke har, og tall utenfor grensene', async () => {
    const context = freshContext()
    const deck = await newDeck(context)
    await ok(context, 'set_zone_card', { ...deck, kind: 'untitled-card' })
    const noTitle = await fails(context, 'set_zone_card', {
      ...deck,
      kind: 'untitled-card',
      surfaceEffects: { cardTitle: { opacity: 0.5 } },
    })
    expect(noTitle.code).toBe('INVALID_CONTENT')
    const tooBlurry = await fails(context, 'set_zone_card', {
      ...deck,
      kind: 'untitled-card',
      surfaceEffects: { card: { blur: SURFACE_BLUR_RANGE.max + 1 } },
    })
    // Grensene står i verktøyets skjema, så tallet avvises før noe kjøres.
    expect(tooBlurry.code).toBe('INVALID_INPUT')
    const theme = await fails(context, 'set_theme', {
      presentationId: deck.presentationId,
      cardEffects: { cardTitle: { opacity: 1.5 } },
    })
    expect(theme.code).toBe('INVALID_INPUT')
    const air = await fails(context, 'set_zone_card', {
      ...deck,
      kind: 'negative-space',
      surfaceEffects: { card: { opacity: 0.5 } },
    })
    expect(air.code).toBe('INVALID_ARGUMENT')
  })

  it('lar temaet gjelde alle kort uten egne valg, også de som allerede finnes', async () => {
    const context = freshContext()
    const deck = await newDeck(context)
    await ok(context, 'set_zone_card', { ...deck, kind: 'untitled-card' })
    const themed = await ok<{ theme: { cardEffects: unknown } }>(context, 'set_theme', {
      presentationId: deck.presentationId,
      cardEffects: { card: { opacity: 0.3 } },
    })
    expect(themed.theme.cardEffects).toEqual({
      card: { opacity: 0.3, blur: 0, brightness: 1 },
      cardTitle: { opacity: 1, blur: 0, brightness: 1 },
      titlePill: { opacity: 1, blur: 0, brightness: 1 },
      accent: {},
    })
    // Arv er ikke en kopi: kortet har fortsatt ingen egne valg.
    expect(await zoneEffects(context, deck)).toBeUndefined()
    const view = await ok<PresentationView>(context, 'get_presentation', { presentationId: deck.presentationId })
    expect(view.theme.cardEffects.card).toEqual({ opacity: 0.3, blur: 0, brightness: 1 })
  })

  it('leser tilbake kortets farge med samme navn som set_zone_card tar', async () => {
    const context = freshContext()
    const deck = await newDeck(context)
    const colorOf = async () => {
      const slide = await ok<ContentSlideInspection>(context, 'inspect_slide', { presentationId: deck.presentationId, slideId: deck.slideId })
      return slide.zones.find((zone) => zone.nodeId === deck.nodeId)?.color
    }
    await ok(context, 'set_zone_card', { ...deck, kind: 'titled-card', title: [{ text: 'Tittel' }] })
    // Et kort med tittel uten egen farge følger inndelingens aksent.
    expect(await colorOf()).toBeNull()
    const gradient = { type: 'linear', stops: [{ color: '#203040' }, { color: '#405060' }] }
    await ok(context, 'set_zone_card', { ...deck, kind: 'titled-card', color: gradient })
    expect(await colorOf()).toMatchObject({ type: 'linear', stops: [{ color: '#203040' }, { color: '#405060' }] })
    await ok(context, 'set_zone_card', { ...deck, kind: 'untitled-card', color: '#abcdef' })
    expect(await colorOf()).toBe('#abcdef')
  })

  it('melder lav kontrast i valideringen når et gjennomsiktig kort står over en urolig bakgrunn', async () => {
    const context = freshContext()
    const deck = await newDeck(context)
    const view = await ok<PresentationView>(context, 'get_presentation', { presentationId: deck.presentationId })
    await ok(context, 'set_section_colors', {
      presentationId: deck.presentationId,
      slideId: view.slides[0].slideId,
      backgroundColor: { type: 'linear', stops: [{ color: '#000000' }, { color: '#ffffff' }] },
    })
    await ok(context, 'set_zone_card', { ...deck, kind: 'untitled-card', color: '#808080' })
    type Report = { valid: boolean; contrast: { slideId: string; surfaces: string[]; explanations: string[] }[] }
    const surfaces = async (name: 'validate_slide' | 'validate_presentation') => {
      const report = await ok<Report>(context, name, { presentationId: deck.presentationId, ...(name === 'validate_slide' ? { slideId: deck.slideId } : {}) })
      return report.contrast.find((entry) => entry.slideId === deck.slideId)?.surfaces ?? []
    }

    // Heldekkende: kortet leses mot sin egen farge.
    expect(await surfaces('validate_slide')).not.toContain('translucentCard')

    await ok(context, 'set_zone_card', { ...deck, kind: 'untitled-card', surfaceEffects: { card: { opacity: 0.05 } } })
    for (const name of ['validate_slide', 'validate_presentation'] as const) {
      expect(await surfaces(name)).toContain('translucentCard')
    }
    const report = await ok<Report>(context, 'validate_slide', { presentationId: deck.presentationId, slideId: deck.slideId })
    // Et lesbarhetsfunn, ikke en ugyldig slide – og med forklaringen editoren gir.
    expect(report.valid).toBe(true)
    expect(report.contrast[0].explanations.join(' ')).toMatch(/opasitet/)
  })
})
