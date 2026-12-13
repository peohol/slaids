// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { leaveWhenSaved, startAutosave } from './autosave'
import { useEditorStore } from './store'
import { useToasts } from './toast'
import { createPresentation } from '../domain/presentation'
import { addSlide, setPresentationTitle } from '../domain/commands'
import type { Presentation } from '../domain/types'
import { RepositoryConflictError, type SlaidsRepository } from '../persistence/repository'
import { SlaidsDatabase } from '../persistence/db'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import { duplicatePresentation } from '../persistence/library'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function fakeRepository() {
  const saved: Presentation[] = []
  const gates: Array<{ promise: Promise<void>; resolve: (value: void) => void; reject: (error: unknown) => void }> = []
  let manual = false
  let failure: string | null = null

  const repository = {
    savePresentation: vi.fn(async (presentation: Presentation) => {
      if (failure) throw new Error(failure)
      saved.push(presentation)
      if (!manual) return
      const gate = deferred<void>()
      gates.push(gate)
      await gate.promise
    }),
  } as unknown as SlaidsRepository

  return {
    repository,
    saved,
    gates,
    setManual: (value: boolean) => {
      manual = value
    },
    /** Make every write reject, as an unreachable Supabase would. */
    setFailure: (message: string | null) => {
      failure = message
    },
  }
}

beforeEach(() => {
  useEditorStore.setState({
    presentation: null,
    past: [],
    future: [],
    saveStatus: 'saved',
    lastLabel: null,
    lastChangeAt: 0,
  })
  useToasts.setState({ toasts: [] })
})

describe('autosave', () => {
  it('writes after the debounce and reports Saved', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 5)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))

    await controller.flush()
    expect(fake.saved.at(-1)?.title).toBe('B')
    expect(useEditorStore.getState().saveStatus).toBe('saved')
    controller.stop()
  })

  it('stores an undo that is still waiting to show its page', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 5)
    const deck = createPresentation({ title: 'A' })
    useEditorStore.getState().setPresentation(deck)
    const [, other] = deck.slides
    useEditorStore.getState().run('add', (current) => addSlide(current, { index: 1 }))
    useEditorStore.getState().selectSlide(other.id)
    await controller.flush()

    // The added page is not the one on screen, so the undo waits for it.
    useEditorStore.getState().undo()
    expect(useEditorStore.getState().presentation?.slides).toHaveLength(deck.slides.length + 1)
    expect(await controller.flush()).toBe(true)
    expect(fake.saved.at(-1)?.slides.map((slide) => slide.id)).toEqual(deck.slides.map((slide) => slide.id))
    controller.stop()
  })

  it('does not write when nothing is dirty', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 5)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    await controller.flush()
    expect(fake.saved).toHaveLength(0)
    controller.stop()
  })

  it('persists a change made while a write is already in flight', async () => {
    const fake = fakeRepository()
    fake.setManual(true)
    const controller = startAutosave(fake.repository, 1)

    useEditorStore.getState().setPresentation(createPresentation({ title: 'Start' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'Første'))

    const flushed = controller.flush()
    await vi.waitFor(() => expect(fake.saved).toHaveLength(1))

    // A second edit lands while the first write is still open.
    useEditorStore.getState().run('rename2', (current) => setPresentationTitle(current, 'Andre'))
    fake.gates[0].resolve()
    await vi.waitFor(() => expect(fake.saved).toHaveLength(2))
    fake.gates[1].resolve()
    await flushed

    expect(fake.saved.at(-1)?.title).toBe('Andre')
    expect(useEditorStore.getState().saveStatus).toBe('saved')
    controller.stop()
  })

  it('never reports Saved while a newer change is unsaved', async () => {
    const fake = fakeRepository()
    fake.setManual(true)
    const controller = startAutosave(fake.repository, 1)

    useEditorStore.getState().setPresentation(createPresentation({ title: 'Start' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'Første'))
    void controller.flush()
    await vi.waitFor(() => expect(fake.saved).toHaveLength(1))

    useEditorStore.getState().run('rename2', (current) => setPresentationTitle(current, 'Andre'))
    fake.gates[0].resolve()
    await vi.waitFor(() => expect(fake.saved).toHaveLength(2))
    expect(useEditorStore.getState().saveStatus).not.toBe('saved')

    fake.gates[1].resolve()
    await vi.waitFor(() => expect(useEditorStore.getState().saveStatus).toBe('saved'))
    controller.stop()
  })

  it('reports a failed write and keeps the change queued for a retry', async () => {
    const failing = {
      savePresentation: vi
        .fn<(presentation: Presentation) => Promise<void>>()
        .mockRejectedValueOnce(new Error('disk full'))
        .mockResolvedValue(undefined),
    } as unknown as SlaidsRepository
    const controller = startAutosave(failing, 1)

    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))
    await controller.flush()

    expect(useEditorStore.getState().saveStatus).toBe('error')
    expect(useToasts.getState().toasts[0]?.message).toContain('disk full')

    await controller.flush()
    expect(useEditorStore.getState().saveStatus).toBe('saved')
    controller.stop()
  })

  it('reports whether the flush actually landed', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))

    expect(await controller.flush()).toBe(true)

    fake.setFailure('Supabase svarer ikke')
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))
    expect(await controller.flush()).toBe(false)

    fake.setFailure(null)
    expect(await controller.flush()).toBe(true)
    controller.stop()
  })

  it('runs work registered for after the save on the write that finally lands', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    await controller.flush()

    const done: string[] = []
    fake.setFailure('Supabase svarer ikke')
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))
    controller.afterSave(async () => {
      done.push('cleanup')
    })

    // The write that the work belongs to has not landed, so neither has it.
    expect(await controller.flush()).toBe(false)
    expect(done).toEqual([])

    fake.setFailure(null)
    expect(await controller.flush()).toBe(true)
    expect(done).toEqual(['cleanup'])

    // Once only: it belongs to that write, not to every write after it.
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'C'))
    await controller.flush()
    expect(done).toEqual(['cleanup'])
    controller.stop()
  })

  it('drops work registered for after a save that never happens', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    await controller.flush()

    const done: string[] = []
    fake.setFailure('Supabase svarer ikke')
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))
    controller.afterSave(async () => {
      done.push('cleanup')
    })
    expect(await controller.flush()).toBe(false)

    // Leaving with the write still pending: the stored document is the old one,
    // and work that assumed the new one must not run.
    controller.stop()
    fake.setFailure(null)
    await controller.flush()
    expect(done).toEqual([])
  })

  it('lets the write stand when the work registered after it throws', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    await controller.flush()

    const done: string[] = []
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))
    controller.afterSave(async () => {
      throw new Error('Filen ville ikke slettes.')
    })
    controller.afterSave(async () => {
      done.push('andre')
    })

    expect(await controller.flush()).toBe(true)
    // The write landed and says so; the rest of the queue ran anyway.
    expect(useEditorStore.getState().saveStatus).toBe('saved')
    expect(done).toEqual(['andre'])
    controller.stop()
  })
})

describe('å forlate editoren', () => {
  it('går tilbake når endringen ble lagret', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))

    const onLeave = vi.fn()
    expect(await leaveWhenSaved(controller, onLeave)).toBe(true)

    expect(onLeave).toHaveBeenCalledTimes(1)
    expect(fake.saved.at(-1)?.title).toBe('B')
    controller.stop()
  })

  it('blir stående når lagringen feilet', async () => {
    const fake = fakeRepository()
    fake.setFailure('Supabase svarer ikke')
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))

    const onLeave = vi.fn()
    // Leaving here would take the only copy of the change with it: the pending
    // snapshot lives in the controller, and the controller dies with the view.
    expect(await leaveWhenSaved(controller, onLeave)).toBe(false)
    expect(onLeave).not.toHaveBeenCalled()
    expect(useEditorStore.getState().saveStatus).toBe('error')
    controller.stop()
  })

  it('slipper oss ut når neste forsøk lykkes', async () => {
    const fake = fakeRepository()
    fake.setFailure('Supabase svarer ikke')
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))

    const onLeave = vi.fn()
    expect(await leaveWhenSaved(controller, onLeave)).toBe(false)

    // Pressing Back again is the retry.
    fake.setFailure(null)
    expect(await leaveWhenSaved(controller, onLeave)).toBe(true)
    expect(onLeave).toHaveBeenCalledTimes(1)
    expect(fake.saved.at(-1)?.title).toBe('B')
    controller.stop()
  })

  it('skriver ikke snapshotet en gang til når kontrolleren stoppes etterpå', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))

    const onLeave = vi.fn()
    expect(await leaveWhenSaved(controller, onLeave)).toBe(true)

    // What unmount does now: stop, and nothing else. One change, one write.
    controller.stop()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fake.saved).toHaveLength(1)
  })

  it('går tilbake uten videre når det ikke finnes noen autosave', async () => {
    const onLeave = vi.fn()
    expect(await leaveWhenSaved(null, onLeave)).toBe(true)
    expect(onLeave).toHaveBeenCalledTimes(1)
  })
})

/** Det nettleseren sender når fanen lukkes eller siden lastes på nytt. */
function closeTab(): boolean {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('å lukke fanen', () => {

  it('spør først så lenge en endring ikke er lagret, også etter en feilet lagring', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 50)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    expect(closeTab()).toBe(false)

    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))
    expect(closeTab()).toBe(true)

    fake.setFailure('nettverket er nede')
    expect(await controller.flush()).toBe(false)
    expect(closeTab()).toBe(true)

    fake.setFailure(null)
    expect(await controller.flush()).toBe(true)
    expect(closeTab()).toBe(false)
    controller.stop()
  })

  it('spør ikke når editoren er lukket', async () => {
    const fake = fakeRepository()
    fake.setFailure('nettverket er nede')
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))
    await controller.flush()
    controller.stop()
    expect(closeTab()).toBe(false)
  })
})

describe('autosave, forts.', () => {
  it('stops writing after stop()', async () => {
    const fake = fakeRepository()
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    controller.stop()
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fake.saved).toHaveLength(0)
  })
})

describe('autosave ved konflikt', () => {
  /** Et repository der presentasjonen er endret et annet sted: hver lagring avvises. */
  function conflictingRepository() {
    const savePresentation = vi.fn(async (presentation: Presentation) => {
      throw new RepositoryConflictError(`«${presentation.title}» er endret et annet sted.`)
    })
    return { repository: { savePresentation } as unknown as SlaidsRepository, savePresentation }
  }

  it('slutter å prøve, viser konflikt og slipper ikke ut før brukeren har valgt', async () => {
    const fake = conflictingRepository()
    const controller = startAutosave(fake.repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))

    expect(await controller.flush()).toBe(false)
    expect(useEditorStore.getState().saveStatus).toBe('conflict')
    expect(fake.savePresentation).toHaveBeenCalledTimes(1)
    // Ingen feilmelding om at lagringen feilet: konfliktvalget sier hva som skjer.
    expect(useToasts.getState().toasts).toEqual([])

    // En ny endring, et nytt forsøk på å lagre og et forsøk på å gå tilbake:
    // ingen av dem skriver, og statusen sier fortsatt at det er en konflikt.
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'C'))
    expect(useEditorStore.getState().saveStatus).toBe('conflict')
    await new Promise((resolve) => setTimeout(resolve, 20))
    const onLeave = vi.fn()
    expect(await leaveWhenSaved(controller, onLeave)).toBe(false)
    expect(onLeave).not.toHaveBeenCalled()
    expect(fake.savePresentation).toHaveBeenCalledTimes(1)
    // Endringene er ikke borte: editoren har dem fortsatt, og fanen spør før den lukkes.
    expect(useEditorStore.getState().presentation?.title).toBe('C')
    expect(closeTab()).toBe(true)
    controller.stop()
  })

  it('glemmer det ventende ved discard og lagrer som vanlig etterpå', async () => {
    let conflict = true
    const saved: Presentation[] = []
    const repository = {
      savePresentation: vi.fn(async (presentation: Presentation) => {
        if (conflict) throw new RepositoryConflictError('endret et annet sted')
        saved.push(presentation)
      }),
    } as unknown as SlaidsRepository
    const controller = startAutosave(repository, 1)
    useEditorStore.getState().setPresentation(createPresentation({ title: 'A' }))
    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'B'))
    const removeOldFiles = vi.fn(async () => {})
    controller.afterSave(removeOldFiles)
    expect(await controller.flush()).toBe(false)

    // Brukeren åpner den nyeste versjonen.
    conflict = false
    controller.discard()
    useEditorStore.getState().setPresentation(createPresentation({ title: 'Nyeste' }))
    expect(closeTab()).toBe(false)
    expect(await controller.flush()).toBe(true)
    expect(saved).toEqual([])

    useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'Videre'))
    expect(await controller.flush()).toBe(true)
    expect(saved.map((presentation) => presentation.title)).toEqual(['Videre'])
    expect(useEditorStore.getState().saveStatus).toBe('saved')
    // Oppgaven hørte til lagringen som aldri skjedde, og den lagrede versjonen
    // er nå en annen skrivers: den skal ikke kjøres.
    expect(removeOldFiles).not.toHaveBeenCalled()
    controller.stop()
  })
})

describe('to lesinger av samme presentasjon', () => {
  it('gir den andre lagringen et valg, og ingen av versjonene går tapt', async () => {
    // To repositoryer på samme database, slik to faner (eller editoren og en
    // agent) er.
    const database = new SlaidsDatabase(`slaids-autosave-conflict-${Date.now()}`)
    const tabA = new DexieSlaidsRepository(database)
    const tabB = new DexieSlaidsRepository(database)
    try {
      const original = createPresentation({ title: 'Original' })
      await tabA.savePresentation(original)
      const readByA = await tabA.loadPresentation(original.id)
      const readByB = await tabB.loadPresentation(original.id)

      // A lagrer først.
      const fromA = setPresentationTitle(readByA, 'Endret i fane A')
      if (!fromA.ok) throw new Error('forventet nytt navn')
      await tabA.savePresentation(fromA.value)

      // B har editoren åpen og gjør sin egen endring.
      const controller = startAutosave(tabB, 1)
      useEditorStore.getState().setPresentation(readByB)
      useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'Endret i fane B'))
      expect(await controller.flush()).toBe(false)
      expect(useEditorStore.getState().saveStatus).toBe('conflict')
      // Ingen stille overskriving: A sin versjon står.
      expect((await tabB.loadPresentation(original.id)).title).toBe('Endret i fane A')

      // «Behold mine endringer som kopi»: B sin versjon blir en ny presentasjon.
      const mine = useEditorStore.getState().presentation
      if (!mine) throw new Error('forventet et dokument')
      const copy = await duplicatePresentation(tabB, mine)
      controller.discard()
      const titles = (await tabA.listPresentations()).map((summary) => summary.title).sort()
      expect(titles).toEqual(['Endret i fane A', 'Endret i fane B (kopi)'])
      expect(copy.id).not.toBe(original.id)

      // «Åpne nyeste versjon» gir A sin, og B kan lagre videre på den.
      const latest = await tabB.loadPresentation(original.id)
      useEditorStore.getState().setPresentation(latest)
      useEditorStore.getState().run('rename', (current) => setPresentationTitle(current, 'Videre i fane B'))
      expect(await controller.flush()).toBe(true)
      expect((await tabA.loadPresentation(original.id)).title).toBe('Videre i fane B')
      controller.stop()
    } finally {
      await database.delete()
    }
  })
})
