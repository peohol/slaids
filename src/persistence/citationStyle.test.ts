/**
 * Overgangen til henvisningsstil per presentasjon i lokal modus og ved import.
 *
 * Dexie-databasen fra før (versjon 4) har presentasjoner uten stilen og
 * brukerens valg i `settings`. Versjon 5 skal skrive valget inn i hver
 * presentasjon, også i papirkurven, før noe leses; deretter endrer et nytt
 * standardvalg ingen av dem. En gammel sikkerhetskopi importeres med valget til
 * den som importerer.
 */

import Dexie from 'dexie'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPresentation } from '../domain/presentation'
import { exportSlaidsArchive, importSlaidsArchive } from './backup'
import { SlaidsDatabase } from './db'
import { DexieSlaidsRepository } from './dexieRepository'

let counter = 0
const opened: Dexie[] = []

function nameOf(): string {
  counter += 1
  return `slaids-henvisningsstil-${counter}`
}

afterEach(async () => {
  for (const database of opened.splice(0)) {
    database.close()
    await Dexie.delete(database.name)
  }
})

/** Et dokument slik en Slaids fra før v30 lagret det. */
function storedBeforeV30(title: string): Record<string, unknown> {
  const { citationStyle: _style, ...stored } = JSON.parse(JSON.stringify(createPresentation({ title })))
  return { ...stored, schemaVersion: 29 }
}

describe('lokal overgang til henvisningsstil per presentasjon', () => {
  it('fryser brukerens valg i hver lagrede presentasjon, og et nytt standardvalg endrer dem ikke', async () => {
    const name = nameOf()
    const before = new Dexie(name)
    // Versjonene 1–4 slik `SlaidsDatabase` hadde dem.
    before.version(1).stores({
      presentations: 'id, folderId, updatedAt, title',
      assets: 'id, presentationId',
      templates: 'id, name, createdAt',
      folders: 'id, name, createdAt',
    })
    before.version(2).stores({ settings: 'key' })
    before.version(3).stores({ themeTemplates: 'id, createdAt', themeTemplateLogos: 'templateId' })
    before.version(4).stores({ gradients: 'id, createdAt' })
    await before.open()
    const record = (data: Record<string, unknown>, deletedAt: string | null = null) => ({
      id: data.id,
      title: data.title,
      folderId: null,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      deletedAt,
      data,
    })
    const library = storedBeforeV30('I biblioteket')
    const trashed = storedBeforeV30('I papirkurven')
    await before.table('presentations').bulkPut([record(library), record(trashed, new Date().toISOString())])
    await before.table('settings').put({ key: 'citationStyle', value: 'author-year' })
    before.close()

    const database = new SlaidsDatabase(name)
    opened.push(database)
    const repository = new DexieSlaidsRepository(database)
    expect((await repository.loadPresentation(library.id as string)).citationStyle).toBe('author-year')
    const stored = await database.presentations.get(trashed.id as string)
    expect(stored?.data.citationStyle).toBe('author-year')

    // Standardvalget skiftes: de gamle presentasjonene står.
    await repository.updateUserSettings(null, { citationStyle: 'numbered' })
    expect((await repository.loadPresentation(library.id as string)).citationStyle).toBe('author-year')
    // En ny presentasjon får det nye valget.
    const fresh = createPresentation({ title: 'Ny', citationStyle: (await repository.getUserSettings(null)).citationStyle })
    await repository.savePresentation(fresh)
    expect((await repository.loadPresentation(fresh.id)).citationStyle).toBe('numbered')
  })
})

describe('import av en sikkerhetskopi fra før', () => {
  async function oldArchive(): Promise<{ archive: Blob; id: string }> {
    const sourceDatabase = new SlaidsDatabase(nameOf())
    opened.push(sourceDatabase)
    const source = new DexieSlaidsRepository(sourceDatabase)
    const deck = createPresentation({ title: 'Fra før' })
    await source.savePresentation(deck)
    const archive = await exportSlaidsArchive(source, { presentationIds: [deck.id] })
    const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()))
    const path = `presentations/${deck.id}.json`
    const { citationStyle: _style, ...old } = JSON.parse(strFromU8(entries[path]))
    entries[path] = strToU8(JSON.stringify({ ...old, schemaVersion: 29 }))
    return { archive: new Blob([zipSync(entries) as unknown as BlobPart]), id: deck.id }
  }

  it('gir presentasjonen valget til den som importerer', async () => {
    const { archive, id } = await oldArchive()
    const database = new SlaidsDatabase(nameOf())
    opened.push(database)
    const target = new DexieSlaidsRepository(database)
    await target.updateUserSettings(null, { citationStyle: 'author-year' })
    const report = await importSlaidsArchive(target, archive)
    expect(report.errors).toEqual([])
    expect((await target.loadPresentation(id)).citationStyle).toBe('author-year')
  })

  it('importerer ikke med feil stil når valget ikke kan hentes', async () => {
    const { archive, id } = await oldArchive()
    const database = new SlaidsDatabase(nameOf())
    opened.push(database)
    const target = new DexieSlaidsRepository(database)
    vi.spyOn(target, 'getUserSettings').mockRejectedValue(new Error('utilgjengelig'))
    const report = await importSlaidsArchive(target, archive)
    expect(report.importedPresentations).toEqual([])
    expect(report.errors.join(' ')).toContain('henvisningsstilen din kunne ikke hentes')
    await expect(target.loadPresentation(id)).rejects.toThrow()
  })
})
