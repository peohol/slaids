/**
 * Mesh-gradienter for agentene (§ 14.2, etappe 4): hvert fargefelt tar en hel
 * definisjon – statisk eller animert – med den samme kontrollen som editoren,
 * det agenten leser kan sendes tilbake som det er, og biblioteket tar dem uten
 * nye verktøy.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { isMeshFill, type Fill } from '../domain/fill'
import { builtInMeshGradients } from '../domain/gradientLibrary'
import { createMesh, type MeshGradient } from '../domain/mesh/model'
import { normalizeMeshFill, type MeshFill } from '../domain/meshFill'
import type { SectionSlide } from '../domain/types'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import type { GradientView } from './operations/gradients'
import type { SectionView } from './operations/sections'
import { describeOperations } from './registry'
import { blocksToDoc, docToBlocks, textBlocksSchema } from './text'
import { agentOperation, agentRefusal, closeTestDatabases, newAgentDeck, storedPresentation, testAgentContext } from './testDeck'
import type { AgentContext } from './types'

afterEach(closeTestDatabases)

/** Et rutenett slik en agent kan skrive det: posisjoner og farger, uten håndtak eller blandingsmåte. */
function looseMesh(rows = 2, cols = 2): { rows: number; cols: number; nodes: { position: { x: number; y: number }; color: { l: number; c: number; h: number } }[] } {
  const mesh = createMesh(rows, cols, (r, c) => ({ l: 0.3 + 0.05 * r, c: 0.08, h: 200 + 30 * c }))
  return { rows, cols, nodes: mesh.nodes.map(({ position, color }) => ({ position, color })) }
}

const staticMesh = { type: 'mesh', mesh: looseMesh() }

/** Et animert fyll med bare det påkrevde: frø, bevegelse og farger tomme. */
const animatedMesh = { type: 'mesh', mesh: looseMesh(3, 3), animation: { seed: 7, motion: {}, color: {} } }

function libraryContext(): AgentContext {
  const context = testAgentContext()
  return { ...context, gradientLibrary: { repository: new DexieSlaidsRepository(context.database), owner: null } }
}

describe('fargefeltene tar mesh-gradienter', () => {
  it('en løs statisk definisjon lagres i sin ene form, og kan sendes tilbake som den er', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const section = await agentOperation<SectionView>(context, 'set_section_colors', {
      presentationId: deck.presentationId,
      slideId: deck.frontSlideId,
      backgroundColor: staticMesh,
    })
    const expected = normalizeMeshFill(staticMesh)
    expect(expected.ok).toBe(true)
    expect(section.backgroundColor).toEqual(expected.ok && expected.value)
    const fill = section.backgroundColor as MeshFill
    expect(fill).toMatchObject({ type: 'mesh', animation: null, aspectRatio: null, mesh: { interpolation: 'smooth' } })
    expect(fill.mesh.nodes.every((node) => node.handles.u === null && node.handles.v === null)).toBe(true)
    const stored = await storedPresentation(context, deck.presentationId)
    expect((stored.slides[0] as SectionSlide).backgroundColor).toEqual(fill)

    const again = await agentOperation<SectionView>(context, 'set_section_colors', {
      presentationId: deck.presentationId,
      slideId: deck.frontSlideId,
      accentColor: fill,
    })
    expect(again.accentColor).toEqual(fill)
  })

  it('en animert definisjon får rolige standardverdier for det som er utelatt', async () => {
    const context = testAgentContext()
    const created = await agentOperation<{ presentationId: string }>(context, 'create_presentation', {
      title: 'Bevegelse',
      backgroundColor: animatedMesh,
    })
    const front = (await storedPresentation(context, created.presentationId)).slides[0] as SectionSlide
    const fill = front.backgroundColor as MeshFill
    expect(isMeshFill(fill)).toBe(true)
    expect(fill.animation).toMatchObject({ seed: 7, motion: { speed: 1 }, color: { speed: 1 }, loop: { enabled: false }, overrides: {} })
  })

  it('avviser det editoren avviser, med en forklaring, uten å lagre noe', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const before = await storedPresentation(context, deck.presentationId)
    const target = { presentationId: deck.presentationId, slideId: deck.frontSlideId }
    const refused = async (backgroundColor: unknown): Promise<string> => {
      const error = await agentRefusal(context, 'set_section_colors', { ...target, backgroundColor })
      expect(error.code).toBe('INVALID_INPUT')
      return JSON.stringify(error)
    }

    // Vrengt geometri: midtpunktet presset inn i et hjørne.
    const folded = looseMesh(3, 3)
    folded.nodes[4].position = { x: 0.01, y: 0.01 }
    expect(await refused({ type: 'mesh', mesh: folded })).toMatch(/vrengte eller kryssende/)
    // Et animert rutenett er høyst 3 × 3.
    expect(await refused({ type: 'mesh', mesh: looseMesh(4, 4), animation: { seed: 1, motion: {}, color: {} } })).toMatch(/høyst 3 × 3/)
    // Feil antall punkter.
    expect(await refused({ type: 'mesh', mesh: { ...looseMesh(), nodes: looseMesh().nodes.slice(1) } })).toMatch(/rader × kolonner/)
    // En ukjent nøkkel øverst er en skrivefeil.
    expect(await refused({ ...staticMesh, animated: true })).toMatch(/animated/)
    // Også dypere nede: en feilstavet innstilling gir ikke stilltiende standardverdien.
    expect(await refused({ ...animatedMesh, animation: { seed: 7, motion: { sped: 3 }, color: {} } })).toContain(
      '"path":"backgroundColor.animation.motion"',
    )
    const misspelt = looseMesh()
    expect(
      await refused({ type: 'mesh', mesh: { ...misspelt, interpolaton: 'linear' } }),
    ).toMatch(/interpolaton/)
    const typoNode = looseMesh()
    expect(
      await refused({ type: 'mesh', mesh: { ...typoNode, nodes: typoNode.nodes.map((node, i) => (i === 0 ? { ...node, handels: null } : node)) } }),
    ).toMatch(/handels/)
    // En feil i formen pekes ut der den er, ikke bare som «ingen form passer».
    const colorless = looseMesh()
    const nodes = colorless.nodes.map((node, index) => (index === 0 ? { position: node.position } : node))
    expect(await refused({ type: 'mesh', mesh: { ...colorless, nodes } })).toContain('"path":"backgroundColor.mesh.nodes.0.color"')
    expect(await refused({ type: 'konisk' })).toContain('"path":"backgroundColor.type"')
    expect(await storedPresentation(context, deck.presentationId)).toEqual(before)
  })

  it('aksentpillen i tekstformatet kan ha en mesh-gradient', () => {
    const blocks = textBlocksSchema.parse([{ type: 'accent', spans: [{ text: 'Poeng' }], color: staticMesh }])
    const roundTrip = docToBlocks(blocksToDoc(blocks))
    expect(isMeshFill(roundTrip[0].type === 'accent' ? ((roundTrip[0].color ?? null) as Fill | null) : null)).toBe(true)
  })
})

describe('gradientbiblioteket med mesh-gradienter', () => {
  it('viser de innebygde mesh-gradientene, og lagrer og endrer egne', async () => {
    const context = libraryContext()
    const listed = async () => (await agentOperation<{ gradients: GradientView[] }>(context, 'list_gradients', {})).gradients
    const builtIn = (await listed()).filter((entry) => entry.gradient.type === 'mesh')
    expect(builtIn.map((entry) => entry.id)).toEqual(builtInMeshGradients().map((entry) => entry.id))
    expect(builtIn.every((entry) => entry.builtIn)).toBe(true)

    // En innebygd kan brukes som den er.
    const deck = await newAgentDeck(context)
    const section = await agentOperation<SectionView>(context, 'set_section_colors', {
      presentationId: deck.presentationId,
      slideId: deck.frontSlideId,
      backgroundColor: builtIn[0].gradient,
    })
    expect(section.backgroundColor).toEqual(builtIn[0].gradient)

    const { gradient: saved } = await agentOperation<{ gradient: GradientView }>(context, 'save_gradient', {
      name: 'Min mesh',
      gradient: animatedMesh,
    })
    expect(saved).toMatchObject({ name: 'Min mesh', builtIn: false, gradient: { type: 'mesh', animation: { seed: 7 } } })
    expect((await listed()).at(-1)).toEqual(saved)

    const { gradient: frozen } = await agentOperation<{ gradient: GradientView }>(context, 'update_gradient', {
      gradientId: saved.id,
      gradient: { ...(saved.gradient as MeshFill), animation: null },
    })
    expect(frozen.gradient).toMatchObject({ type: 'mesh', animation: null })

    for (const name of ['update_gradient', 'delete_gradient'] as const) {
      expect((await agentRefusal(context, name, { gradientId: builtIn[0].id, ...(name === 'update_gradient' ? { name: 'x' } : {}) })).code).toBe(
        'GRADIENT_NOT_FOUND',
      )
    }
  })

  it('den største definisjonen biblioteket kan få, holder seg under lagerets grense', () => {
    // Tabellen tar høyst 16 384 byte JSON (`slaids_gradients`): et 6 × 6-rutenett
    // med håndtak i hvert punkt og alle tall med seks desimaler.
    const mesh: MeshGradient = createMesh(6, 6, (r, c) => ({ l: 0.123456, c: 0.123456, h: 123.456789 + r + c }))
    const full = { ...mesh, nodes: mesh.nodes.map((node) => ({ ...node, handles: { u: { x: 0.0123456, y: -0.0123456 }, v: { x: -0.0123456, y: 0.0123456 } } })) }
    const result = normalizeMeshFill({ type: 'mesh', mesh: full, aspectRatio: 1.234567 })
    expect(result.ok).toBe(true)
    // Postgres skriver jsonb med mellomrom etter kolon og komma.
    const stored = JSON.stringify(result.ok && result.value).replace(/([:,])/g, '$1 ')
    expect(new TextEncoder().encode(stored).length).toBeLessThan(16_384)
  })
})

describe('verktøybeskrivelsene', () => {
  it('beskriver mesh-gradienten i fargefeltene og biblioteket', () => {
    const schemas = describeOperations().filter((operation) =>
      ['set_section_colors', 'create_presentation', 'save_gradient', 'update_gradient'].includes(operation.name),
    )
    expect(schemas).toHaveLength(4)
    for (const operation of schemas) {
      const text = JSON.stringify(operation.inputSchema)
      expect(text, operation.name).toContain('"mesh"')
      expect(text, operation.name).toContain('En mesh-gradient')
      expect(text, operation.name).toContain('Knutepunktene radvis')
    }
  })
})
