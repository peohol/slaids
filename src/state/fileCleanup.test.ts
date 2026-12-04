/**
 * Editorens halvdel av «Slett ubrukte filer»: lagre først, la operasjonen
 * avgjøre, og ta det lagrede dokumentet inn igjen.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { createImage } from '../domain/content'
import { setZoneContent } from '../domain/commands'
import { createPresentation } from '../domain/presentation'
import { contentAt } from '../domain/testDecks'
import { newAssetId } from '../domain/ids'
import type { AssetRef, Presentation } from '../domain/types'
import { createSvgAsset } from '../agent/operations/assets'
import { SlaidsDatabase } from '../persistence/db'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import { RepositoryConflictError } from '../persistence/repository'
import { PRESENTATIONS_TABLE, SupabaseSlaidsRepository } from '../persistence/supabaseRepository'
import {
  TEST_OWNER_ID,
  createFakeDatabase,
  createFakeSupabase,
  type FakeRow,
  type QueryResolver,
} from '../persistence/supabaseTestClient'
import { FILE_CLEANUP_PATH } from '../routing'
import {
  FileCleanupError,
  deleteUnusedFiles,
  localCleanupRunner,
  serverCleanupRunner,
  type CleanupRunner,
} from './fileCleanup'

let counter = 0
const databases: SlaidsDatabase[] = []

afterEach(async () => {
  while (databases.length > 0) await databases.pop()?.delete()
})

async function setup() {
  counter += 1
  const database = new SlaidsDatabase(`slaids-file-cleanup-${counter}`)
  databases.push(database)
  const repository = new DexieSlaidsRepository(database)
  const presentation = createPresentation({ title: 'Editor' })
  await repository.savePresentation(presentation)
  const ids: string[] = []
  for (const fill of ['#101010', '#202020']) {
    const stored = await createSvgAsset.run(
      { repository },
      {
        presentationId: presentation.id,
        name: fill,
        svgMarkup: `<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="${fill}"/></svg>`,
      },
    )
    if (!stored.ok) throw new Error(stored.error.code)
    ids.push(stored.value.assetId)
  }
  return { repository, database, presentationId: presentation.id, ids }
}

describe('deleteUnusedFiles', () => {
  it('lagrer først, så slettes det operasjonen finner ubrukt, og editoren får det lagrede dokumentet', async () => {
    const { repository, database, presentationId, ids } = await setup()
    const [used, unused] = ids
    const steps: string[] = []
    // Det editoren har i minnet: det ene bildet er nettopp satt inn, men ikke lagret.
    const loaded = await repository.loadPresentation(presentationId)
    const placed = setZoneContent(loaded, {
      slideId: loaded.slides[1].id,
      nodeId: contentAt(loaded, 1).root.id,
      content: createImage(used),
      replace: true,
      replacedDisposition: 'delete',
    })
    if (!placed.ok) throw new Error(placed.error.code)

    let adopted: Presentation | null = null
    const outcome = await deleteUnusedFiles({
      presentationId,
      assetIds: [used, unused],
      save: async () => {
        steps.push('lagre')
        await repository.savePresentation(placed.value.presentation)
        return true
      },
      adopt: (stored) => {
        steps.push('ta inn')
        adopted = stored
      },
      run: async (input) => {
        steps.push('slett')
        return localCleanupRunner(new DexieSlaidsRepository(database))(input)
      },
      repository,
    })

    expect(steps).toEqual(['lagre', 'slett', 'ta inn'])
    expect(outcome.deleted.map((file) => file.assetId)).toEqual([unused])
    expect(outcome.keptInUse).toEqual([used])
    expect(outcome.orphaned).toBe(0)
    expect(adopted!.assets.map((file) => file.id)).toEqual([used])
    expect(await repository.getAsset(unused)).toBeNull()
  })

  it('sletter ingenting når lagringen ikke går gjennom', async () => {
    const { repository, presentationId, ids } = await setup()
    let ran = false
    await expect(
      deleteUnusedFiles({
        presentationId,
        assetIds: ids,
        save: async () => false,
        adopt: () => undefined,
        run: async () => {
          ran = true
          throw new Error('skal ikke kjøres')
        },
        repository,
      }),
    ).rejects.toBeInstanceOf(FileCleanupError)
    expect(ran).toBe(false)
    expect(await repository.getAsset(ids[0])).not.toBeNull()
  })
  it('et tapt svar gir ukjent utfall uten lesning, og et nytt forsøk tar inn det lagrede dokumentet', async () => {
    const { repository, database, presentationId, ids } = await setup()
    // Operasjonen kjører mot sin egen leser, som på serveren.
    const server = localCleanupRunner(new DexieSlaidsRepository(database))
    const adopted: Presentation[] = []
    const failure = deleteUnusedFiles({
      presentationId,
      assetIds: ids,
      save: async () => true,
      adopt: (stored) => adopted.push(stored),
      run: async (input) => {
        await server(input)
        throw new FileCleanupError('Fikk ikke svar fra serveren.', 'unknown')
      },
      repository,
    })
    await expect(failure).rejects.toMatchObject({ outcome: 'unknown', message: expect.stringContaining('uklart') })
    expect(adopted).toEqual([])

    const outcome = await deleteUnusedFiles({
      presentationId,
      assetIds: ids,
      save: async () => true,
      adopt: (stored) => adopted.push(stored),
      run: server,
      repository,
    })
    expect(outcome.deleted).toEqual([])
    expect([...outcome.notFound].sort()).toEqual([...ids].sort())
    expect(adopted).toHaveLength(1)
    expect(adopted[0].assets).toEqual([])
    // Det som ble tatt inn, kan lagres videre.
    await repository.savePresentation({ ...adopted[0], title: 'Videre' })
  })

  it('et avslag sier at ingenting er slettet, og leser ingenting', async () => {
    const { repository, presentationId, ids } = await setup()
    const adopted: Presentation[] = []
    await expect(
      deleteUnusedFiles({
        presentationId,
        assetIds: ids,
        save: async () => true,
        adopt: (stored) => adopted.push(stored),
        run: async () => {
          throw new FileCleanupError('Endret i mellomtiden.', 'rejected')
        },
        repository,
      }),
    ).rejects.toMatchObject({ outcome: 'rejected', message: 'Endret i mellomtiden. Ingen filer er slettet.' })
    expect(adopted).toEqual([])
    expect(await repository.getAsset(ids[0])).not.toBeNull()
  })
})

/**
 * Samtidig redigering, med Supabase-lagerets egne versjonsregler: en rad med
 * `version`, oppdatering bare når versjonen stemmer, og databasen som teller
 * versjonen opp (her gjort av den falske databasen, som triggeren gjør det).
 */
describe('deleteUnusedFiles med samtidig redigering i Supabase', () => {
  function supabaseDeck() {
    const presentation = createPresentation({ title: 'Delt' })
    const files: AssetRef[] = ['a', 'b'].map((name) => ({
      id: newAssetId(),
      name: `${name}.png`,
      mimeType: 'image/png',
      byteSize: 10,
      width: 10,
      height: 10,
      isVector: false,
    }))
    const document: Presentation = { ...presentation, assets: files }
    const database = createFakeDatabase({
      [PRESENTATIONS_TABLE]: [
        {
          id: document.id,
          owner_id: TEST_OWNER_ID,
          title: document.title,
          folder_id: null,
          document,
          version: 1,
          is_published: false,
          deleted_at: null,
        },
      ],
    })
    const resolve: QueryResolver = (record) => {
      const outcome = database.resolve(record)
      if (record.table === PRESENTATIONS_TABLE && record.op === 'update') {
        for (const row of (outcome.data ?? []) as FakeRow[]) row.version = Number(row.version) + 1
      }
      return outcome
    }
    const client = () => new SupabaseSlaidsRepository(() => createFakeSupabase({ resolve }).client)
    return { presentationId: document.id, ids: files.map((file) => file.id), editor: client(), other: client(), database }
  }

  const failures: [string, CleanupRunner][] = [
    [
      'avslag',
      async () => {
        throw new FileCleanupError('Endret i mellomtiden.', 'rejected')
      },
    ],
    [
      'tapt svar',
      async () => {
        throw new FileCleanupError('Fikk ikke svar fra serveren.', 'unknown')
      },
    ],
    [
      'ingenting å slette',
      async ({ presentationId, assetIds }) => ({
        presentationId,
        deleted: [],
        keptInUse: assetIds,
        notFound: [],
        freedBytes: 0,
      }),
    ],
  ]

  it.each(failures)('%s: en endring et annet sted blir ikke skrevet over av editorens neste lagring', async (_, run) => {
    const { presentationId, ids, editor, other, database } = supabaseDeck()
    const opened = await editor.loadPresentation(presentationId)
    // En annen klient endrer tittelen mens slettingen pågår.
    const elsewhere = await other.loadPresentation(presentationId)
    await other.savePresentation({ ...elsewhere, title: 'Endret et annet sted' })

    const adopted: Presentation[] = []
    await deleteUnusedFiles({
      presentationId,
      assetIds: ids,
      save: async () => true,
      adopt: (stored) => adopted.push(stored),
      run,
      repository: editor,
    }).catch(() => undefined)
    expect(adopted).toEqual([])

    await expect(editor.savePresentation({ ...opened, title: 'Fra editoren' })).rejects.toBeInstanceOf(
      RepositoryConflictError,
    )
    expect((database.tables[PRESENTATIONS_TABLE][0].document as Presentation).title).toBe('Endret et annet sted')
  })

  it('tapt svar og en lagring på serveren etterpå: editorens gamle dokument skriver ikke over den', async () => {
    const { presentationId, ids, editor, other, database } = supabaseDeck()
    const opened = await editor.loadPresentation(presentationId)

    const adopted: Presentation[] = []
    await expect(
      deleteUnusedFiles({
        presentationId,
        assetIds: ids,
        save: async () => true,
        adopt: (stored) => adopted.push(stored),
        run: async () => {
          throw new FileCleanupError('Fikk ikke svar fra serveren.', 'unknown')
        },
        repository: editor,
      }),
    ).rejects.toMatchObject({ outcome: 'unknown' })
    expect(adopted).toEqual([])

    // Serveren blir ferdig først nå og tar filene ut av dokumentet.
    const late = await other.loadPresentation(presentationId)
    await other.savePresentation({ ...late, assets: [] })

    await expect(editor.savePresentation({ ...opened, title: 'Fra editoren' })).rejects.toBeInstanceOf(
      RepositoryConflictError,
    )
    expect((database.tables[PRESENTATIONS_TABLE][0].document as Presentation).assets).toEqual([])
  })
})


describe('serverCleanupRunner', () => {
  it('sender innloggingen og listen, og leser svaret', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const run = serverCleanupRunner({
      accessToken: async () => 'h.p.s',
      fetch: async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} })
        return new Response(
          JSON.stringify({
            ok: true,
            data: { presentationId: 'p', deleted: [], keptInUse: ['a'], notFound: [], freedBytes: 0 },
          }),
          { status: 200 },
        )
      },
    })
    const result = await run({ presentationId: 'p', assetIds: ['a'] })
    expect(result.keptInUse).toEqual(['a'])
    expect(calls[0].url).toBe(FILE_CLEANUP_PATH)
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer h.p.s')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ presentationId: 'p', assetIds: ['a'] })
  })

  it('gir serverens egen feilmelding videre', async () => {
    const run = serverCleanupRunner({
      accessToken: async () => 'h.p.s',
      fetch: async () =>
        new Response(JSON.stringify({ ok: false, error: { code: 'CONFLICT', message: 'Endret i mellomtiden.' } }), {
          status: 409,
        }),
    })
    await expect(run({ presentationId: 'p', assetIds: ['a'] })).rejects.toThrow('Endret i mellomtiden.')
  })
})
