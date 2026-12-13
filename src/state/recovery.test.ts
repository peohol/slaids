// @vitest-environment jsdom
/**
 * Nødkopien: autosave skriver den, og den betyr det riktige når dekket åpnes.
 *
 * Fasiten er det brukeren skal kunne stole på, ikke hvordan koden er skrevet:
 * så lenge en endring ikke er lagret, finnes den også i nettleseren; når den er
 * lagret, er kopien borte; og en kopi som bygger på noe annet enn det som er
 * lagret, legges aldri over i stillhet.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { startAutosave } from './autosave'
import { findRecoveryCopy } from './recovery'
import { useEditorStore } from './store'
import { useToasts } from './toast'
import { createPresentation } from '../domain/presentation'
import { setPresentationTitle } from '../domain/commands'
import { presentationRevision } from '../domain/revision'
import { CURRENT_SCHEMA_VERSION } from '../domain/schema'
import type { Presentation } from '../domain/types'
import { RepositoryConflictError, type SlaidsRepository } from '../persistence/repository'
import {
  readRecoveryCopy,
  resetRecoveryCopies,
  writeRecoveryCopy,
  type RecoveryCopy,
} from '../persistence/recoveryCopy'

const OWNER = 'user-1'

/** Et repository som lagrer i minnet, eller feiler slik et nettbrudd gjør. */
function memoryRepository() {
  const stored = new Map<string, Presentation>()
  let failure: string | null = null
  let conflict = false
  const repository = {
    savePresentation: vi.fn(async (presentation: Presentation) => {
      if (conflict) throw new RepositoryConflictError('Endret et annet sted')
      if (failure) throw new Error(failure)
      stored.set(presentation.id, JSON.parse(JSON.stringify(presentation)) as Presentation)
    }),
  } as unknown as SlaidsRepository
  return {
    repository,
    stored,
    setFailure: (message: string | null) => {
      failure = message
    },
    setConflict: (value: boolean) => {
      conflict = value
    },
  }
}

/** Samme dokument med ny tittel, som en vanlig redigering gir. */
function retitled(presentation: Presentation, title: string): Presentation {
  const result = setPresentationTitle(presentation, title)
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

function rename(title: string): void {
  useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, title))
}

/** Kopiene skrives i kø etter lagringen; vent til køen har tatt igjen. */
function eventually<T>(read: () => Promise<T>, check: (value: T) => void): Promise<void> {
  return vi.waitFor(async () => check(await read()))
}

beforeEach(async () => {
  await resetRecoveryCopies()
  useEditorStore.setState({ presentation: null, past: [], future: [], saveStatus: 'saved' })
  useToasts.setState({ toasts: [] })
})

describe('autosave og nødkopien', () => {
  it('tar vare på en endring som ikke kom fram, bygd på det som var lagret', async () => {
    const memory = memoryRepository()
    const controller = startAutosave(memory.repository, 1, OWNER)
    const opened = createPresentation({ title: 'Lagret' })
    useEditorStore.getState().setPresentation(opened)

    memory.setFailure('Nettverket er nede')
    rename('Ulagret')
    expect(await controller.flush()).toBe(false)

    await eventually(
      () => readRecoveryCopy(OWNER, opened.id),
      (copy) => {
        expect(copy?.document.title).toBe('Ulagret')
        expect(copy?.baseRevision).toBe(presentationRevision(opened))
      },
    )
    // Også når editoren er borte: da er kopien det eneste som er igjen.
    controller.stop()
    expect((await readRecoveryCopy(OWNER, opened.id))?.document.title).toBe('Ulagret')
  })

  it('sletter kopien når lagringen har gått gjennom', async () => {
    const memory = memoryRepository()
    const controller = startAutosave(memory.repository, 1, OWNER)
    const opened = createPresentation({ title: 'A' })
    useEditorStore.getState().setPresentation(opened)

    memory.setFailure('Nettverket er nede')
    rename('B')
    await controller.flush()
    await eventually(() => readRecoveryCopy(OWNER, opened.id), (copy) => expect(copy).not.toBeNull())

    memory.setFailure(null)
    expect(await controller.flush()).toBe(true)
    await eventually(() => readRecoveryCopy(OWNER, opened.id), (copy) => expect(copy).toBeNull())
    expect(memory.stored.get(opened.id)?.title).toBe('B')
    controller.stop()
  })

  it('bygger neste kopi på det som sist ble lagret, ikke på det som ble åpnet', async () => {
    const memory = memoryRepository()
    const controller = startAutosave(memory.repository, 1, OWNER)
    const opened = createPresentation({ title: 'A' })
    useEditorStore.getState().setPresentation(opened)
    rename('B')
    await controller.flush()
    const saved = memory.stored.get(opened.id)!

    memory.setFailure('Nettverket er nede')
    rename('C')
    await controller.flush()

    await eventually(
      () => readRecoveryCopy(OWNER, opened.id),
      (copy) => {
        expect(copy?.document.title).toBe('C')
        expect(copy?.baseRevision).toBe(presentationRevision(saved))
        expect(copy?.baseRevision).not.toBe(presentationRevision(opened))
      },
    )
    controller.stop()
  })

  it('holder kopien oppdatert under en konflikt, og sletter den når brukeren har valgt', async () => {
    const memory = memoryRepository()
    const controller = startAutosave(memory.repository, 1, OWNER)
    const opened = createPresentation({ title: 'A' })
    useEditorStore.getState().setPresentation(opened)

    memory.setConflict(true)
    rename('B')
    expect(await controller.flush()).toBe(false)
    expect(useEditorStore.getState().saveStatus).toBe('conflict')
    // Det lagres ikke mer, men det nyeste skal finnes om fanen lukkes nå.
    rename('C')
    await eventually(
      () => readRecoveryCopy(OWNER, opened.id),
      (copy) => expect(copy?.document.title).toBe('C'),
    )
    expect(memory.repository.savePresentation).toHaveBeenCalledTimes(1)

    // Valget er tatt (kopi eller nyeste versjon): endringene er ikke lenger ventende.
    controller.discard()
    await eventually(() => readRecoveryCopy(OWNER, opened.id), (copy) => expect(copy).toBeNull())
    controller.stop()
  })

  it('skriver ingen kopi uten eier', async () => {
    const memory = memoryRepository()
    const controller = startAutosave(memory.repository, 1)
    const opened = createPresentation({ title: 'A' })
    useEditorStore.getState().setPresentation(opened)
    memory.setFailure('Nettverket er nede')
    rename('B')
    await controller.flush()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(await readRecoveryCopy(OWNER, opened.id)).toBeNull()
    controller.stop()
  })
})

describe('nødkopien når dekket åpnes', () => {
  const stored = createPresentation({ title: 'Lagret' })
  const copyOf = (document: Presentation, base: Presentation): RecoveryCopy => ({
    owner: OWNER,
    presentationId: document.id,
    document,
    baseRevision: presentationRevision(base),
    writtenAt: '2026-12-13T12:00:00.000Z',
  })

  it('finner ingenting når det ikke finnes noen kopi', async () => {
    expect(await findRecoveryCopy(OWNER, stored)).toBeNull()
  })

  it('tilbyr en kopi som bygger på det som er lagret', async () => {
    const changed = retitled(stored, 'Endret')
    await writeRecoveryCopy(copyOf(changed, stored))

    const finding = await findRecoveryCopy(OWNER, stored)

    expect(finding?.kind).toBe('restorable')
    expect(finding?.copy.document.title).toBe('Endret')
  })

  it('kaller det en konflikt når noen har lagret noe annet siden', async () => {
    const before = retitled(stored, 'Før')
    const changed = retitled(before, 'Mine endringer')
    // Kopien bygger på «Før», men det som er lagret nå, er noe annet.
    await writeRecoveryCopy(copyOf(changed, before))

    expect((await findRecoveryCopy(OWNER, stored))?.kind).toBe('conflict')
  })

  it('sletter stille en kopi som allerede er lagret', async () => {
    await writeRecoveryCopy(copyOf(stored, stored))

    expect(await findRecoveryCopy(OWNER, stored)).toBeNull()
    expect(await readRecoveryCopy(OWNER, stored.id)).toBeNull()
  })

  it('finner bare kopier som tilhører den som er logget inn', async () => {
    const changed = retitled(stored, 'Endret')
    await writeRecoveryCopy({ ...copyOf(changed, stored), owner: 'en-annen' })

    expect(await findRecoveryCopy(OWNER, stored)).toBeNull()
  })

  it('lar en kopi i et nyere format ligge urørt', async () => {
    const newer = { ...retitled(stored, 'Nyere'), schemaVersion: CURRENT_SCHEMA_VERSION + 1 }
    await writeRecoveryCopy(copyOf(newer, stored))

    expect(await findRecoveryCopy(OWNER, stored)).toBeNull()
    expect(await readRecoveryCopy(OWNER, stored.id)).not.toBeNull()
  })
})
