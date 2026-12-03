/**
 * Gradienter for agentene (§ 14.1, etappe 4): fargefeltene tar en full
 * gradientdefinisjon ved siden av hex, det agenten leser kan sendes tilbake
 * som det er, og gradientbiblioteket kan leses og endres.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { isGradient, type Fill } from '../domain/fill'
import { BUILT_IN_GRADIENTS, GRADIENT_NAME_MAX, builtInGradients } from '../domain/gradientLibrary'
import type { SectionSlide, TitledCardContent } from '../domain/types'
import { findLeaf } from '../domain/layout'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import type { GradientView } from './operations/gradients'
import type { SectionView } from './operations/sections'
import { describeOperations } from './registry'
import { blocksToDoc, docToBlocks, textBlocksSchema } from './text'
import {
  agentOperation,
  agentRefusal,
  closeTestDatabases,
  newAgentDeck,
  storedPresentation,
  testAgentContext,
} from './testDeck'
import type { AgentContext } from './types'

afterEach(closeTestDatabases)

/** En løs gradient slik en agent skriver den: bare fargene og en vinkel. */
const loose = { type: 'linear', angle: 135, stops: [{ color: '#0B3C5D' }, { color: '#2f7aa6' }] }

/** En kontekst med gradientbiblioteket, i det samme lokale lageret som dekkene. */
function libraryContext(): AgentContext {
  const context = testAgentContext()
  return { ...context, gradientLibrary: { repository: new DexieSlaidsRepository(context.database), owner: null } }
}

describe('fargefeltene', () => {
  it('tar en løs gradient og lagrer den i sin ene form – og hex virker som før', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const section = await agentOperation<SectionView>(context, 'set_section_colors', {
      presentationId: deck.presentationId,
      slideId: deck.frontSlideId,
      backgroundColor: loose,
      accentColor: '#A64D79',
    })
    expect(section.accentColor).toBe('#a64d79')
    expect(section.backgroundColor).toEqual({
      type: 'linear',
      angle: 135,
      stops: [
        { color: '#0b3c5d', start: 0, end: 0 },
        { color: '#2f7aa6', start: 100, end: 100 },
      ],
      midpoints: [50],
      aspectRatio: null,
    })
    const stored = await storedPresentation(context, deck.presentationId)
    expect((stored.slides[0] as SectionSlide).backgroundColor).toEqual(section.backgroundColor)

    // Det som leses, kan sendes tilbake som det er.
    const again = await agentOperation<SectionView>(context, 'set_section_colors', {
      presentationId: deck.presentationId,
      slideId: deck.frontSlideId,
      accentColor: section.backgroundColor,
    })
    expect(again.accentColor).toEqual(section.backgroundColor)
  })

  it('avviser en ugyldig gradient med domenets forklaring, uten å lagre noe', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const before = await storedPresentation(context, deck.presentationId)
    const error = await agentRefusal(context, 'set_section_colors', {
      presentationId: deck.presentationId,
      slideId: deck.frontSlideId,
      backgroundColor: {
        type: 'linear',
        stops: [
          { color: '#000000', start: 0, end: 60 },
          { color: '#ffffff', start: 40, end: 100 },
        ],
      },
    })
    expect(error.code).toBe('INVALID_INPUT')
    expect(JSON.stringify(error)).toMatch(/overlapp/i)
    expect(await storedPresentation(context, deck.presentationId)).toEqual(before)

    // En ukjent nøkkel er en skrivefeil, ikke noe som stilltiende ses bort fra.
    const typo = await agentRefusal(context, 'set_section_colors', {
      presentationId: deck.presentationId,
      slideId: deck.frontSlideId,
      backgroundColor: { ...loose, angel: 90 },
    })
    expect(typo.code).toBe('INVALID_INPUT')
  })

  it('en ny presentasjon kan få gradienter på forsiden', async () => {
    const context = testAgentContext()
    const created = await agentOperation<{ presentationId: string }>(context, 'create_presentation', {
      title: 'Gradienter',
      backgroundColor: BUILT_IN_GRADIENTS[0].gradient,
      accentColor: '#abc',
    })
    const front = (await storedPresentation(context, created.presentationId)).slides[0] as SectionSlide
    expect(front.backgroundColor).toEqual(BUILT_IN_GRADIENTS[0].gradient)
    expect(front.accentColor).toBe('#aabbcc')
  })

  it('et kort med tittel kan få en gradient i tittellinjen, og null tar den bort', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const target = { presentationId: deck.presentationId, slideId: deck.slideId, nodeId: deck.rootNodeId }
    await agentOperation(context, 'set_zone_card', { ...target, kind: 'titled-card', color: loose })
    const header = async (): Promise<Fill | null> => {
      const slide = (await storedPresentation(context, deck.presentationId)).slides[1]
      const leaf = slide.kind === 'content' ? findLeaf(slide.root, deck.rootNodeId) : null
      return (leaf?.content as TitledCardContent).headerColor
    }
    expect(isGradient(await header())).toBe(true)
    await agentOperation(context, 'set_zone_card', { ...target, kind: 'titled-card', color: null })
    expect(await header()).toBeNull()
  })
})

describe('tekstformatet', () => {
  it('en aksentpille med gradient går inn og kommer ut i den lagrede formen', () => {
    const parsed = textBlocksSchema.parse([{ type: 'accent', spans: [{ text: 'Funn' }], color: loose }])
    const [block] = docToBlocks(blocksToDoc(parsed))
    expect(block).toMatchObject({ type: 'accent', color: { type: 'linear', midpoints: [50], aspectRatio: null } })
    // Og den formen godtas igjen.
    expect(textBlocksSchema.safeParse([block]).success).toBe(true)
  })

  it('avviser en ugyldig farge før noe annet skjer', () => {
    for (const color of ['blå', { type: 'linear', stops: [{ color: '#000000' }] }]) {
      expect(textBlocksSchema.safeParse([{ type: 'accent', spans: [{ text: 'x' }], color }]).success).toBe(false)
    }
  })
})

describe('gradientbiblioteket', () => {
  it('viser de innebygde og de egne, og en egen kan lagres, endres og slettes', async () => {
    const context = libraryContext()
    const listed = async () =>
      (await agentOperation<{ gradients: GradientView[] }>(context, 'list_gradients', {})).gradients

    const builtIn = await listed()
    expect(builtIn.map((entry) => entry.id)).toEqual(builtInGradients().map((entry) => entry.id))
    expect(builtIn.every((entry) => entry.builtIn)).toBe(true)

    const { gradient: saved } = await agentOperation<{ gradient: GradientView }>(context, 'save_gradient', {
      name: '  Mitt   hav ',
      gradient: loose,
    })
    expect(saved).toMatchObject({ name: 'Mitt hav', builtIn: false, gradient: { type: 'linear', midpoints: [50] } })
    expect((await listed()).at(-1)).toEqual(saved)

    const { gradient: renamed } = await agentOperation<{ gradient: GradientView }>(context, 'update_gradient', {
      gradientId: saved.id,
      name: 'Fjorden',
      gradient: { type: 'radial', stops: [{ color: '#ffffff' }, { color: '#000000' }] },
    })
    expect(renamed).toMatchObject({ id: saved.id, name: 'Fjorden', gradient: { type: 'radial', center: { x: 50, y: 50 } } })

    await agentOperation(context, 'delete_gradient', { gradientId: saved.id })
    expect((await listed()).some((entry) => entry.id === saved.id)).toBe(false)
    expect((await agentRefusal(context, 'delete_gradient', { gradientId: saved.id })).code).toBe('GRADIENT_NOT_FOUND')
    expect(
      (await agentRefusal(context, 'update_gradient', { gradientId: saved.id, name: 'Igjen' })).code,
    ).toBe('GRADIENT_NOT_FOUND')
  })

  it('de innebygde kan ikke endres eller slettes, og et navn eller en gradient som ikke holder, avvises', async () => {
    const context = libraryContext()
    const builtIn = BUILT_IN_GRADIENTS[0].id
    for (const [name, input] of [
      ['update_gradient', { gradientId: builtIn, name: 'Mitt' }],
      ['delete_gradient', { gradientId: builtIn }],
    ] as const) {
      const error = await agentRefusal(context, name, input)
      expect(error.code).toBe('GRADIENT_NOT_FOUND')
      expect(error.message).toMatch(/innebygde/)
    }
    expect((await agentRefusal(context, 'save_gradient', { name: '   ', gradient: loose })).code).toBe('INVALID_INPUT')
    expect(
      (await agentRefusal(context, 'save_gradient', { name: 'x'.repeat(GRADIENT_NAME_MAX + 1), gradient: loose })).code,
    ).toBe('INVALID_INPUT')
    // Grensen gjelder navnet slik det lagres: mellomrom rundt teller ikke.
    const padded = await agentOperation<{ gradient: GradientView }>(context, 'save_gradient', {
      name: `  ${'x'.repeat(GRADIENT_NAME_MAX)}  `,
      gradient: loose,
    })
    expect(padded.gradient.name).toBe('x'.repeat(GRADIENT_NAME_MAX))
    await agentOperation(context, 'delete_gradient', { gradientId: padded.gradient.id })
    expect(
      (await agentRefusal(context, 'save_gradient', { name: 'Én farge', gradient: { type: 'linear', stops: [{ color: '#000' }] } }))
        .code,
    ).toBe('INVALID_INPUT')
    const own = (await agentOperation<{ gradients: GradientView[] }>(context, 'list_gradients', {})).gradients
    expect(own.filter((entry) => !entry.builtIn)).toEqual([])
  })

  it('sier fra når installasjonen ikke har noe bibliotek', async () => {
    const context = testAgentContext()
    expect((await agentRefusal(context, 'list_gradients', {})).code).toBe('GRADIENT_LIBRARY_UNAVAILABLE')
  })
})

describe('verktøybeskrivelsene', () => {
  it('beskriver gradienten i hvert fargefelt, med domenets standardverdier', () => {
    const schemas = JSON.stringify(
      describeOperations()
        .filter((operation) => ['set_section_colors', 'set_zone_card', 'save_gradient'].includes(operation.name))
        .map((operation) => operation.inputSchema),
    )
    expect(schemas).toContain('linear')
    expect(schemas).toContain('radial')
    expect(schemas).toContain('midpoints')
    expect(schemas).toContain('En fargegradient')
  })
})
