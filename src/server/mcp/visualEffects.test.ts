// @vitest-environment node
/**
 * Gradienter, mesh-gradienter og gjennomsiktige og uskarpe kort slik en
 * MCP-klient møter dem (§ 14.1–14.3): `tools/list` publiserer feltene med
 * domenets grenser, og de samme verdiene går inn og kommer ut igjen gjennom
 * `tools/call`.
 *
 * Skjemaene kommer fra Agent Core (`tools.test.ts` holder at katalogen er
 * operasjonskatalogen); her kontrolleres at det er de nye feltene en klient
 * faktisk får se og bruke.
 */

import { afterAll, describe, expect, it } from 'vitest'
import { SLIDE_HEIGHT, SLIDE_WIDTH } from '../../domain/constants'
import {
  SURFACE_BLUR_RANGE,
  SURFACE_KINDS,
  SURFACE_OPACITY_RANGE,
  SURFACE_PROPERTIES,
  surfaceStepList,
  THEME_SURFACE_GROUPS,
} from '../../domain/surfaceEffect'
import {
  callOk,
  callProtocolError,
  closeHarnessDatabases,
  harness,
  mcp,
  newPresentation,
  resultOf,
} from './testHarness'

afterAll(closeHarnessDatabases)

type Schema = {
  type?: string
  description?: string
  properties?: Record<string, Schema>
  anyOf?: Schema[]
  oneOf?: Schema[]
  minimum?: number
  maximum?: number
  const?: unknown
  enum?: unknown[]
}

async function listedTools(): Promise<Map<string, { description: string; inputSchema: Schema }>> {
  const listed = resultOf(await mcp(harness(), 'tools/list')).tools as {
    name: string
    description: string
    inputSchema: Schema
  }[]
  return new Map(listed.map((tool) => [tool.name, tool]))
}

/** Tallgrenen i et felt som også kan være `null`. */
function numeric(schema: Schema): Schema {
  return schema.anyOf?.find((branch) => branch.type === 'number') ?? schema
}

/** Alle grenene et fyll kan ta, uansett hvor dypt `anyOf`/`oneOf` er nøstet. */
function branches(schema: Schema): Schema[] {
  const nested = [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]
  return nested.length ? nested.flatMap(branches) : [schema]
}

const twoByTwo = (animated: boolean) => ({
  type: 'mesh',
  mesh: {
    rows: 2,
    cols: 2,
    nodes: [
      { position: { x: 0, y: 0 }, color: { l: 0.35, c: 0.1, h: 260 } },
      { position: { x: 1, y: 0 }, color: { l: 0.4, c: 0.12, h: 300 } },
      { position: { x: 0, y: 1 }, color: { l: 0.3, c: 0.08, h: 220 } },
      { position: { x: 1, y: 1 }, color: { l: 0.38, c: 0.1, h: 280 } },
    ],
  },
  ...(animated ? { animation: { seed: 7, motion: {}, color: {} } } : {}),
})

describe('tools/list publiserer de nye designfeltene', () => {
  it('har cardEffects i set_theme med fellesverdien, alle fire gruppene og domenets grenser', async () => {
    const tool = (await listedTools()).get('slaids_set_theme')!
    const effects = tool.inputSchema.properties!.cardEffects
    expect(effects.description).toMatch(/opacity/)
    expect(Object.keys(effects.properties!)).toEqual(['shared', ...THEME_SURFACE_GROUPS])
    // Gruppene følger fellesverdien: null kobler en egenskap til den igjen.
    for (const group of THEME_SURFACE_GROUPS) {
      for (const property of ['opacity', 'blur', 'brightness'] as const) {
        const field = effects.properties![group].properties![property]
        expect(field.anyOf?.some((branch) => branch.type === 'null')).toBe(true)
        expect(field.description).toMatch(/null går tilbake til fellesverdien/)
      }
    }
    const { opacity, blur } = effects.properties!.shared.properties!
    expect([opacity.minimum, opacity.maximum]).toEqual([SURFACE_OPACITY_RANGE.min, SURFACE_OPACITY_RANGE.max])
    expect([blur.minimum, blur.maximum]).toEqual([SURFACE_BLUR_RANGE.min, SURFACE_BLUR_RANGE.max])
    expect(blur.description).toContain(`${SLIDE_WIDTH} × ${SLIDE_HEIGHT}`)
  })

  it('har surfaceEffects i set_zone_card, der null betyr temaets verdi', async () => {
    const tool = (await listedTools()).get('slaids_set_zone_card')!
    const effects = tool.inputSchema.properties!.surfaceEffects
    expect(effects.description).toMatch(/null går tilbake til temaets/)
    expect(effects.description).toMatch(/utelatt/)
    expect(effects.description).toMatch(/Tekst, bilder/)
    for (const surface of SURFACE_KINDS) {
      for (const property of ['opacity', 'blur'] as const) {
        const field = effects.properties![surface].properties![property]
        expect(field.anyOf?.some((branch) => branch.type === 'null')).toBe(true)
        expect(field.description).toMatch(/null går tilbake/)
      }
      const blur = numeric(effects.properties![surface].properties!.blur)
      expect([blur.minimum, blur.maximum]).toEqual([SURFACE_BLUR_RANGE.min, SURFACE_BLUR_RANGE.max])
    }
  })

  it('beskriver de aktive trinnene og unntaket for verdien flaten har, i begge verktøyene', async () => {
    // Skjemaets grenser er lagringsområdet; trinnene et nytt valg må treffe står i beskrivelsen.
    const tools = await listedTools()
    const fields: [string, Schema][] = [
      ...THEME_SURFACE_GROUPS.map((group): [string, Schema] => [
        `set_theme.cardEffects.${group}`,
        tools.get('slaids_set_theme')!.inputSchema.properties!.cardEffects.properties![group],
      ]),
      ...SURFACE_KINDS.map((surface): [string, Schema] => [
        `set_zone_card.surfaceEffects.${surface}`,
        tools.get('slaids_set_zone_card')!.inputSchema.properties!.surfaceEffects.properties![surface],
      ]),
    ]
    for (const [where, schema] of fields) {
      for (const property of SURFACE_PROPERTIES) {
        const field = schema.properties![property]
        if (!field) continue
        expect(field.description, `${where}.${property}`).toContain(surfaceStepList(property))
        expect(field.description, `${where}.${property}`).toMatch(/allerede viser/)
        expect(field.description, `${where}.${property}`).toMatch(/INVALID_ARGUMENT/)
      }
    }
  })

  it('lar hvert fargefelt ta hex, lineær, radiær og mesh – med beskrivelsen ytterst', async () => {
    const tools = await listedTools()
    const fields: [string, string][] = [
      ['slaids_create_presentation', 'backgroundColor'],
      ['slaids_add_section', 'accentColor'],
      ['slaids_set_section_colors', 'backgroundColor'],
      ['slaids_set_zone_card', 'color'],
      ['slaids_set_image_caption', 'color'],
    ]
    for (const [name, field] of fields) {
      const schema = tools.get(name)!.inputSchema.properties![field]
      expect(schema.description, `${name}.${field}`).toMatch(/gradient/)
      const kinds = branches(schema).flatMap((branch) =>
        branch.type === 'string' ? ['hex'] : branch.type === 'null' ? ['null'] : [
          ...((branch.properties?.type?.enum as string[] | undefined) ?? []),
          ...(branch.properties?.type?.const ? [branch.properties.type.const as string] : []),
        ],
      )
      expect(kinds, `${name}.${field}`).toEqual(expect.arrayContaining(['hex', 'linear', 'radial', 'mesh']))
    }
  })

  it('har gradientbiblioteket som egne verktøy', async () => {
    const tools = await listedTools()
    for (const name of ['list_gradients', 'save_gradient', 'update_gradient', 'delete_gradient']) {
      expect(tools.has(`slaids_${name}`), name).toBe(true)
    }
  })
})

describe('tools/call leser og skriver de samme verdiene', () => {
  it('setter temaets effekter, overstyrer og nullstiller dem per kort, og leser dem tilbake', async () => {
    const deployment = harness()
    const deck = await newPresentation(deployment)
    const zone = { presentationId: deck.presentationId, slideId: deck.slideId, nodeId: deck.rootNodeId }

    const themed = await callOk(deployment, 'slaids_set_theme', {
      presentationId: deck.presentationId,
      cardEffects: { card: { opacity: 0.8, blur: 16, brightness: 1.8 } },
    })
    expect((themed.theme as { cardEffects: unknown }).cardEffects).toMatchObject({
      shared: { opacity: 1, blur: 0, brightness: 1 },
      card: { opacity: 0.8, blur: 16, brightness: 1.8 },
      cardTitle: {},
      titlePill: {},
      accent: {},
      effective: { card: { opacity: 0.8, blur: 16, brightness: 1.8 }, cardTitle: { opacity: 1, blur: 0, brightness: 1 } },
    })

    await callOk(deployment, 'slaids_set_zone_card', {
      ...zone,
      kind: 'titled-card',
      title: [{ text: 'Funn' }],
      color: { type: 'radial', stops: [{ color: '#1d3557' }, { color: '#264b73' }] },
      surfaceEffects: { cardTitle: { opacity: 0.6, blur: 4, brightness: 1.5 } },
    })
    const zoneView = async () => {
      const slide = await callOk(deployment, 'slaids_inspect_slide', { presentationId: deck.presentationId, slideId: deck.slideId })
      return (slide.zones as { nodeId: string; color?: unknown; surfaceEffects?: unknown }[]).find(
        (entry) => entry.nodeId === deck.rootNodeId,
      )!
    }
    expect((await zoneView()).surfaceEffects).toEqual({ cardTitle: { opacity: 0.6, blur: 4, brightness: 1.5 } })
    expect((await zoneView()).color).toMatchObject({ type: 'radial' })

    // Utelatt beholdes, null går tilbake til temaet.
    await callOk(deployment, 'slaids_set_zone_card', { ...zone, kind: 'titled-card', surfaceEffects: { cardTitle: { blur: null, brightness: null } } })
    expect((await zoneView()).surfaceEffects).toEqual({ cardTitle: { opacity: 0.6 } })

    const read = await callOk(deployment, 'slaids_get_presentation', { presentationId: deck.presentationId })
    expect((read.theme as { cardEffects: { card: unknown } }).cardEffects.card).toEqual({ opacity: 0.8, blur: 16, brightness: 1.8 })

    // Utenfor grensene er ikke et gyldig kall: en protokollfeil med stien til feltet.
    const refused = await callProtocolError(deployment, 'slaids_set_theme', {
      presentationId: deck.presentationId,
      cardEffects: { card: { blur: SURFACE_BLUR_RANGE.max + 1 } },
    })
    expect(refused.error).toMatchObject({ code: 'INVALID_INPUT', details: { issues: [{ path: 'cardEffects.card.blur' }] } })
  })

  it('tar statiske og animerte mesh-gradienter og gir kontrastfunn i valideringen', async () => {
    const deployment = harness()
    const deck = await newPresentation(deployment)
    const front = await callOk(deployment, 'slaids_set_section_colors', {
      presentationId: deck.presentationId,
      slideId: deck.frontSlideId,
      backgroundColor: twoByTwo(true),
      accentColor: twoByTwo(false),
    })
    expect(front.backgroundColor).toMatchObject({ type: 'mesh', animation: { seed: 7 } })
    expect(front.accentColor).toMatchObject({ type: 'mesh' })
    expect((front.accentColor as { animation?: unknown }).animation ?? null).toBeNull()

    const read = await callOk(deployment, 'slaids_get_presentation', { presentationId: deck.presentationId })
    const slides = read.slides as { kind: string; backgroundColor?: { type?: string } }[]
    expect(slides[0].backgroundColor?.type).toBe('mesh')

    const report = await callOk(deployment, 'slaids_validate_presentation', { presentationId: deck.presentationId })
    expect(Array.isArray(report.contrast)).toBe(true)
  })

  it('lagrer, endrer og sletter i gradientbiblioteket', async () => {
    const deployment = harness({ gradientLibrary: true })
    const listed = await callOk(deployment, 'slaids_list_gradients')
    const builtIn = listed.gradients as { builtIn: boolean; gradient: { type: string } }[]
    expect(builtIn.some((entry) => entry.builtIn && entry.gradient.type === 'mesh')).toBe(true)
    expect(builtIn.some((entry) => entry.builtIn && entry.gradient.type !== 'mesh')).toBe(true)

    const saved = (await callOk(deployment, 'slaids_save_gradient', { name: 'Kveld', gradient: twoByTwo(true) }))
      .gradient as { id: string; gradient: { type: string } }
    expect(saved.gradient.type).toBe('mesh')
    const renamed = (await callOk(deployment, 'slaids_update_gradient', { gradientId: saved.id, name: 'Natt' }))
      .gradient as { name: string }
    expect(renamed.name).toBe('Natt')
    expect(await callOk(deployment, 'slaids_delete_gradient', { gradientId: saved.id })).toMatchObject({ deleted: true })
  })
})
