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
  deleteRecoveryCopiesOnSignOut,
  holdRecoveryWriter,
  readRecoveryCopies,
  resetRecoveryCopies,
  writeRecoveryCopy,
  type RecoveryCopy,
} from '../persistence/recoveryCopy'

const OWNER = 'user-1'

/**
 * Web Locks slik nettleseren har dem, i minnet. Svarer med låsene som holdes nå;
 * `query` ser dem i det øyeblikket den kalles, som i nettleseren.
 */
function installFakeLocks(): Set<string> {
  const held = new Set<string>()
  const locks = {
    request: (name: string, callback: () => Promise<void>) => {
      held.add(name)
      return callback().finally(() => held.delete(name))
    },
    query: async () => ({ held: [...held].map((name) => ({ name })) }),
  }
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  return held
}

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

/** Den ene kopien brukeren har av presentasjonen, eller `null`. */
async function readRecoveryCopy(owner: string, presentationId: string): Promise<RecoveryCopy | null> {
  const copies = await readRecoveryCopies(owner, presentationId)
  expect(copies.length).toBeLessThanOrEqual(1)
  return copies[0] ?? null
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

  it('tar med endringer gjort mens et lagringsforsøk pågår, når forsøket feiler', async () => {
    let failNext: ((error: unknown) => void) | null = null
    const repository = {
      savePresentation: vi.fn(
        () =>
          new Promise<void>((_, reject) => {
            failNext = reject
          }),
      ),
    } as unknown as SlaidsRepository
    const controller = startAutosave(repository, 1, OWNER)
    const opened = createPresentation({ title: 'A' })
    useEditorStore.getState().setPresentation(opened)

    rename('B')
    await vi.waitFor(() => expect(failNext).not.toBeNull())
    // Nettet henger; brukeren skriver videre mens forsøket venter.
    rename('C')
    await eventually(
      () => readRecoveryCopy(OWNER, opened.id),
      (copy) => expect(copy?.document.title).toBe('C'),
    )
    failNext!(new Error('Nettverket er nede'))
    await vi.waitFor(() => expect(useEditorStore.getState().saveStatus).toBe('error'))
    expect((await readRecoveryCopy(OWNER, opened.id))?.document.title).toBe('C')
    controller.stop()
  })

  it('lar to faner med samme presentasjon ha hver sin kopi', async () => {
    // Fane A får ikke lagret; fane B lagrer sin egen endring av samme dekk.
    const failing = memoryRepository()
    failing.setFailure('Nettverket er nede')
    const working = memoryRepository()
    const opened = createPresentation({ title: 'Felles' })

    const tabA = startAutosave(failing.repository, 1, OWNER)
    useEditorStore.getState().setPresentation(opened)
    rename('Fra A')
    await tabA.flush()
    await eventually(() => readRecoveryCopies(OWNER, opened.id), (copies) => expect(copies).toHaveLength(1))
    tabA.stop()

    const tabB = startAutosave(working.repository, 1, OWNER)
    useEditorStore.getState().setPresentation(opened)
    rename('Fra B')
    expect(await tabB.flush()).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 20))

    // B har slettet sin egen kopi etter lagringen, ikke A sin.
    const left = await readRecoveryCopies(OWNER, opened.id)
    expect(left.map((copy) => copy.document.title)).toEqual(['Fra A'])
    tabB.stop()
  })

  it('sletter overtatte kopier først når endringene er lagret', async () => {
    const memory = memoryRepository()
    const opened = createPresentation({ title: 'A' })
    const abandoned: RecoveryCopy = {
      owner: OWNER,
      presentationId: opened.id,
      writer: 'lukket-fane',
      document: retitled(opened, 'Gjenopprettet'),
      baseRevision: presentationRevision(opened),
      writtenAt: new Date().toISOString(),
    }
    await writeRecoveryCopy(abandoned)
    const controller = startAutosave(memory.repository, 1, OWNER)
    useEditorStore.getState().setPresentation(opened)

    memory.setFailure('Nettverket er nede')
    controller.inheritRecoveryCopies([abandoned])
    useEditorStore.getState().replaceDocument(abandoned.document)
    await controller.flush()
    // Ikke lagret ennå: den gamle kopien finnes fortsatt, ved siden av editorens egen.
    await eventually(() => readRecoveryCopies(OWNER, opened.id), (copies) => expect(copies).toHaveLength(2))

    memory.setFailure(null)
    expect(await controller.flush()).toBe(true)
    await eventually(() => readRecoveryCopies(OWNER, opened.id), (copies) => expect(copies).toEqual([]))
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
    writer: 'etterlatt',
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
    expect(await readRecoveryCopies(OWNER, stored.id)).toEqual([])
  })

  it('finner bare kopier som tilhører den som er logget inn', async () => {
    const changed = retitled(stored, 'Endret')
    await writeRecoveryCopy({ ...copyOf(changed, stored), owner: 'en-annen' })

    expect(await findRecoveryCopy(OWNER, stored)).toBeNull()
  })

  it('tilbyr den nyeste av flere etterlatte kopier, og regner med alle', async () => {
    await writeRecoveryCopy({ ...copyOf(retitled(stored, 'Eldre'), stored), writer: 'a', writtenAt: '2026-12-13T10:00:00.000Z' })
    await writeRecoveryCopy({ ...copyOf(retitled(stored, 'Nyere'), stored), writer: 'b', writtenAt: '2026-12-13T11:00:00.000Z' })

    const finding = await findRecoveryCopy(OWNER, stored)

    expect(finding?.copy.document.title).toBe('Nyere')
    expect(finding?.copies.map((copy) => copy.writer).sort()).toEqual(['a', 'b'])
  })

  it('tilbyr ikke en kopi fra en editor som fortsatt er åpen i en annen fane', async () => {
    const held = installFakeLocks()
    try {
      const memory = memoryRepository()
      memory.setFailure('Nettverket er nede')
      const otherTab = startAutosave(memory.repository, 1, OWNER)
      useEditorStore.getState().setPresentation(stored)
      rename('Fra den andre fanen')
      await otherTab.flush()
      await eventually(() => readRecoveryCopies(OWNER, stored.id), (copies) => expect(copies).toHaveLength(1))

      expect(await findRecoveryCopy(OWNER, stored)).toBeNull()

      // Lukkes den fanen uten at endringene ble lagret, er kopien etterlatt.
      otherTab.stop()
      await vi.waitFor(() => expect(held.size).toBe(0))
      expect((await findRecoveryCopy(OWNER, stored))?.copy.document.title).toBe('Fra den andre fanen')
    } finally {
      Reflect.deleteProperty(navigator, 'locks')
    }
  })

  it('lar en kopi i et nyere format ligge urørt', async () => {
    const newer = { ...retitled(stored, 'Nyere'), schemaVersion: CURRENT_SCHEMA_VERSION + 1 }
    await writeRecoveryCopy(copyOf(newer, stored))

    expect(await findRecoveryCopy(OWNER, stored)).toBeNull()
    expect(await readRecoveryCopies(OWNER, stored.id)).toHaveLength(1)
  })
})

describe('nødkopiene når brukeren logger ut', () => {
  const copy = (writer: string): RecoveryCopy => ({
    owner: OWNER,
    presentationId: 'p1',
    writer,
    document: createPresentation({ title: writer }),
    baseRevision: 'r',
    writtenAt: '2026-12-14T12:00:00.000Z',
  })

  it('sletter fanens egne og etterlatte kopier, men ikke en annen fanes levende', async () => {
    const held = installFakeLocks()
    try {
      const release = holdRecoveryWriter('egen')
      held.add('slaids-recovery-writer:annen-fane')
      await writeRecoveryCopy(copy('egen'))
      await writeRecoveryCopy(copy('annen-fane'))
      await writeRecoveryCopy(copy('etterlatt'))

      const deleting = deleteRecoveryCopiesOnSignOut(OWNER)
      // Editoren avmonteres straks utloggingen er kjent, mens låsene ennå leses.
      release()
      await deleting

      const left = await readRecoveryCopies(OWNER, 'p1')
      expect(left.map((kept) => kept.writer)).toEqual(['annen-fane'])
      // En skriving som står i kø hos editoren på vei ned, legger ingenting tilbake.
      expect(await writeRecoveryCopy(copy('egen'))).toBe(false)
    } finally {
      Reflect.deleteProperty(navigator, 'locks')
    }
  })
})
