/**
 * `delete_unused_assets` mot et ekte lager.
 *
 * Opprydningen skal bare ta filer ingenting viser – vurdert på nytt i det
 * øyeblikket den kjøres – og la presentasjonen se nøyaktig lik ut etterpå.
 * Testene går gjennom de stedene en fil kan vises (sone, tekst, sandkasse,
 * logo), filer som brukes flere steder, en fil som tas i bruk etter at listen
 * ble vist, og en sletting av bytene som feiler halvveis.
 */

import { afterEach, describe, expect, it } from 'vitest'
import {
  assetStorageOverview,
  removeThemeLogo,
  setThemeLogo,
  setZoneContent,
  splitLeaf,
} from '../domain/commands'
import { createImage, createUntitledCard } from '../domain/content'
import { createPresentation } from '../domain/presentation'
import { imageNode } from '../domain/richdoc'
import { presentationRevision } from '../domain/revision'
import { contentAt } from '../domain/testDecks'
import type { Presentation, RichDoc, ZoneContent } from '../domain/types'
import { SlaidsDatabase } from '../persistence/db'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import { createSvgAsset, type DeletedUnusedAssets } from './operations/assets'
import { runOperation } from './registry'
import type { AgentContext, AgentResult } from './types'

let counter = 0
const databases: SlaidsDatabase[] = []

function freshContext(): AgentContext {
  counter += 1
  const database = new SlaidsDatabase(`slaids-unused-${counter}`)
  databases.push(database)
  return { repository: new DexieSlaidsRepository(database) }
}

afterEach(async () => {
  while (databases.length > 0) await databases.pop()?.delete()
})

function expectOk<T>(result: AgentResult<T>): T {
  if (!result.ok) throw new Error(`Forventet suksess, fikk ${result.error.code}: ${result.error.message}`)
  return result.value
}

/** Hver fil får sitt eget innhold, så ingen av dem dedupliseres bort ved lagring. */
function svg(fill: string, width = 120): string {
  return `<svg viewBox="0 0 ${width} 60"><rect width="${width}" height="60" fill="${fill}"/></svg>`
}

async function deck(context: AgentContext): Promise<Presentation> {
  const presentation = createPresentation({ title: 'Opprydding' })
  await context.repository.savePresentation(presentation)
  return presentation
}

async function store(context: AgentContext, presentationId: string, name: string, fill: string): Promise<string> {
  const stored = expectOk(await createSvgAsset.run(context, { presentationId, name, svgMarkup: svg(fill) }))
  return stored.assetId
}

/** Endre det lagrede dokumentet forbi agentflaten, slik editoren gjør. */
async function edit(
  context: AgentContext,
  presentationId: string,
  change: (presentation: Presentation) => Presentation,
): Promise<Presentation> {
  const next = change(await context.repository.loadPresentation(presentationId))
  await context.repository.savePresentation(next)
  return next
}

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) throw new Error(result.error.code)
  return result.value
}

function place(presentation: Presentation, nodeId: string, content: ZoneContent, slideIndex = 1): Presentation {
  return unwrap(
    setZoneContent(presentation, {
      slideId: presentation.slides[slideIndex].id,
      nodeId,
      content,
      replace: true,
      replacedDisposition: 'sandbox',
    }),
  ).presentation
}

function cardWithInlineImage(assetId: string): ZoneContent {
  const card = createUntitledCard()
  const doc: RichDoc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [imageNode(assetId, { alt: 'Figur' })] }],
  }
  return { ...card, body: { ...card.body, subfields: [{ ...card.body.subfields[0], doc }] } }
}

async function cleanup(
  context: AgentContext,
  input: { presentationId: string; assetIds?: string[]; expectedRevision?: string },
): Promise<AgentResult<DeletedUnusedAssets & { revision: string }>> {
  return (await runOperation(context, 'delete_unused_assets', input)) as AgentResult<
    DeletedUnusedAssets & { revision: string }
  >
}

/** Alt i dokumentet unntatt fillisten og tidsstempelet: det publikum og editoren ser. */
function appearance(presentation: Presentation): unknown {
  const { assets: _assets, updatedAt: _updatedAt, ...rest } = presentation
  return rest
}

describe('delete_unused_assets', () => {
  it('finner en fjernet logo som ubrukt og sletter den, referanse og bytes', async () => {
    const context = freshContext()
    const presentation = await deck(context)
    const logo = await store(context, presentation.id, 'logo', '#123456')
    await edit(context, presentation.id, (current) => unwrap(setThemeLogo(current, logo)))

    // Mens den er logo, er den i bruk og blir stående.
    const kept = expectOk(await cleanup(context, { presentationId: presentation.id }))
    expect(kept.deleted).toEqual([])
    expect(await context.repository.getAsset(logo)).not.toBeNull()

    await edit(context, presentation.id, (current) => unwrap(removeThemeLogo(current)))
    const removed = expectOk(await cleanup(context, { presentationId: presentation.id }))
    expect(removed.deleted.map((file) => file.assetId)).toEqual([logo])
    expect(removed.deleted[0].fileRemoved).toBe(true)
    expect((await context.repository.loadPresentation(presentation.id)).assets).toEqual([])
    expect(await context.repository.getAsset(logo)).toBeNull()
  })

  it('finner et erstattet bilde som ubrukt, og lar erstatningen stå', async () => {
    const context = freshContext()
    const presentation = await deck(context)
    const nodeId = contentAt(presentation, 1).root.id
    const first = await store(context, presentation.id, 'først', '#aa0000')
    const second = await store(context, presentation.id, 'så', '#00aa00')
    await edit(context, presentation.id, (current) => place(current, nodeId, createImage(first)))
    // Erstattet: sonen viser nå den andre filen. Den første forkastes helt.
    await edit(context, presentation.id, (current) =>
      unwrap(
        setZoneContent(current, {
          slideId: current.slides[1].id,
          nodeId,
          content: createImage(second),
          replace: true,
          replacedDisposition: 'delete',
        }),
      ).presentation,
    )

    const stored = await context.repository.loadPresentation(presentation.id)
    expect(assetStorageOverview(stored).unused.map((file) => file.id)).toEqual([first])

    const result = expectOk(await cleanup(context, { presentationId: presentation.id }))
    expect(result.deleted.map((file) => file.assetId)).toEqual([first])
    expect(await context.repository.getAsset(first)).toBeNull()
    expect(await context.repository.getAsset(second)).not.toBeNull()
  })

  it('sletter aldri filer i sandkassen, verken som sone eller i teksten', async () => {
    const context = freshContext()
    const presentation = await deck(context)
    const nodeId = contentAt(presentation, 1).root.id
    const panel = await store(context, presentation.id, 'panel', '#0000aa')
    const inline = await store(context, presentation.id, 'inline', '#00aaaa')
    await edit(context, presentation.id, (current) => place(current, nodeId, createImage(panel)))
    // Neste innhold fortrenger bildet til sandkassen; så fortrenges kortet med
    // innlinjebildet dit også.
    await edit(context, presentation.id, (current) => place(current, nodeId, cardWithInlineImage(inline)))
    await edit(context, presentation.id, (current) => place(current, nodeId, createUntitledCard()))

    const stored = await context.repository.loadPresentation(presentation.id)
    expect(stored.sandbox).toHaveLength(2)

    const result = expectOk(
      await cleanup(context, { presentationId: presentation.id, assetIds: [panel, inline] }),
    )
    expect(result.deleted).toEqual([])
    expect(result.keptInUse.sort()).toEqual([inline, panel].sort())
    expect(await context.repository.getAsset(panel)).not.toBeNull()
    expect(await context.repository.getAsset(inline)).not.toBeNull()
  })

  it('lar en fil som brukes flere steder stå, og sletter bare den ubrukte', async () => {
    const context = freshContext()
    const presentation = await deck(context)
    const shared = await store(context, presentation.id, 'delt', '#aa00aa')
    const unused = await store(context, presentation.id, 'ubrukt', '#aaaa00')
    const rootId = contentAt(presentation, 1).root.id
    await edit(context, presentation.id, (current) => {
      const split = unwrap(
        splitLeaf(current, { slideId: current.slides[1].id, nodeId: rootId, axis: 'x', weights: [1, 1] }),
      ).presentation
      const slide = contentAt(split, 1)
      if (slide.root.kind !== 'split') throw new Error('forventet en deling')
      const [left, right] = slide.root.children
      const withPanel = place(split, left.id, createImage(shared))
      return place(withPanel, right.id, cardWithInlineImage(shared))
    })

    const result = expectOk(await cleanup(context, { presentationId: presentation.id }))
    expect(result.deleted.map((file) => file.assetId)).toEqual([unused])
    expect(await context.repository.getAsset(shared)).not.toBeNull()
    expect((await context.repository.loadPresentation(presentation.id)).assets.map((file) => file.id)).toEqual([
      shared,
    ])
  })

  it('lar en fil som er tatt i bruk etter at listen ble vist, stå', async () => {
    const context = freshContext()
    const presentation = await deck(context)
    const nodeId = contentAt(presentation, 1).root.id
    const a = await store(context, presentation.id, 'a', '#111111')
    const b = await store(context, presentation.id, 'b', '#222222')

    // Bekreftelsen viste begge som ubrukte …
    const shown = assetStorageOverview(await context.repository.loadPresentation(presentation.id)).unused
    expect(shown.map((file) => file.id).sort()).toEqual([a, b].sort())
    // … og så ble den ene satt inn før brukeren trykket «Slett».
    await edit(context, presentation.id, (current) => place(current, nodeId, createImage(a)))

    const result = expectOk(
      await cleanup(context, { presentationId: presentation.id, assetIds: shown.map((file) => file.id) }),
    )
    expect(result.deleted.map((file) => file.assetId)).toEqual([b])
    expect(result.keptInUse).toEqual([a])
    expect(await context.repository.getAsset(a)).not.toBeNull()
    expect(await context.repository.getAsset(b)).toBeNull()
  })

  it('avviser en utdatert revisjon uten å røre noe', async () => {
    const context = freshContext()
    const presentation = await deck(context)
    const file = await store(context, presentation.id, 'fil', '#333333')
    const stale = presentationRevision(await context.repository.loadPresentation(presentation.id))
    await edit(context, presentation.id, (current) => ({ ...current, title: 'Endret' }))

    const result = await cleanup(context, { presentationId: presentation.id, expectedRevision: stale })
    expect(result).toMatchObject({ ok: false, error: { code: 'CONFLICT' } })
    expect(await context.repository.getAsset(file)).not.toBeNull()
    expect((await context.repository.loadPresentation(presentation.id)).assets).toHaveLength(1)
  })

  it('oppgir frigjort plass lik de slettede bytene, og presentasjonen ser lik ut', async () => {
    const context = freshContext()
    const presentation = await deck(context)
    const nodeId = contentAt(presentation, 1).root.id
    const used = await store(context, presentation.id, 'brukt', '#444444')
    const ids = [
      await store(context, presentation.id, 'x', '#555555'),
      await store(context, presentation.id, 'y', '#666666'),
    ]
    await edit(context, presentation.id, (current) => place(current, nodeId, createImage(used)))

    let storedBytes = 0
    for (const id of ids) {
      const asset = await context.repository.getAsset(id)
      storedBytes += asset?.blob.size ?? 0
    }
    const before = await context.repository.loadPresentation(presentation.id)

    const result = expectOk(await cleanup(context, { presentationId: presentation.id }))
    expect(result.freedBytes).toBe(storedBytes)
    expect(result.freedBytes).toBe(assetStorageOverview(before).unusedBytes)

    const after = await context.repository.loadPresentation(presentation.id)
    expect(appearance(after)).toEqual(appearance(before))
    expect(after.assets.map((file) => file.id)).toEqual([used])
    expect(result.revision).toBe(presentationRevision(after))
  })

  it('svarer uten å lagre noe når ingenting er ubrukt', async () => {
    const context = freshContext()
    const presentation = await deck(context)
    const revision = presentationRevision(presentation)
    const result = expectOk(await cleanup(context, { presentationId: presentation.id }))
    expect(result).toMatchObject({ deleted: [], keptInUse: [], notFound: [], freedBytes: 0, revision })
  })

  it('melder ukjente id-er tilbake i stedet for å feile', async () => {
    const context = freshContext()
    const presentation = await deck(context)
    const file = await store(context, presentation.id, 'fil', '#777777')
    const result = expectOk(
      await cleanup(context, { presentationId: presentation.id, assetIds: [file, 'a_finnesikke'] }),
    )
    expect(result.deleted.map((entry) => entry.assetId)).toEqual([file])
    expect(result.notFound).toEqual(['a_finnesikke'])
  })

  it('tåler at sletting av bytene feiler: dokumentet er riktig, og plassen telles ikke', async () => {
    const context = freshContext()
    const presentation = await deck(context)
    const ok = await store(context, presentation.id, 'ok', '#888888')
    const stuck = await store(context, presentation.id, 'fast', '#999999')
    const repository = context.repository
    const failing: AgentContext = {
      repository: new Proxy(repository, {
        get(target, property, receiver) {
          if (property === 'deleteAsset') {
            return async (id: string) => {
              if (id === stuck) throw new Error('lagringen svarer ikke')
              return target.deleteAsset(id)
            }
          }
          const value: unknown = Reflect.get(target, property, receiver)
          return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
        },
      }),
    }

    const okSize = (await repository.getAsset(ok))?.blob.size ?? 0
    const result = expectOk(await cleanup(failing, { presentationId: presentation.id }))
    expect(result.deleted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ assetId: ok, fileRemoved: true }),
        expect.objectContaining({ assetId: stuck, fileRemoved: false }),
      ]),
    )
    expect(result.freedBytes).toBe(okSize)
    // Dokumentet nevner ingen av dem: en fil ingen peker på, aldri en referanse uten fil.
    expect((await repository.loadPresentation(presentation.id)).assets).toEqual([])
  })
})
