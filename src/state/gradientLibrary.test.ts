import { beforeEach, describe, expect, it } from 'vitest'
import { BUILT_IN_GRADIENTS, type GradientChange, type LibraryGradient, type SavedGradient } from '../domain/gradientLibrary'
import { RepositoryNotFoundError, type GradientLibraryRepository } from '../persistence/repository'
import {
  deleteSavedGradient,
  ensureGradientLibrary,
  saveNewGradient,
  setGradientLibraryOwner,
  updateSavedGradient,
  useGradientLibrary,
} from './gradientLibrary'

const HAV = BUILT_IN_GRADIENTS[0].gradient
const SKOG = BUILT_IN_GRADIENTS[2].gradient

const row = (id: string, name: string, gradient = HAV): SavedGradient => ({
  id,
  name,
  gradient,
  createdAt: 'a',
  updatedAt: 'a',
})

/** Et lager i minnet som teller kallene. */
function memoryRepository(start: SavedGradient[] = []) {
  const rows = new Map(start.map((entry) => [entry.id, entry]))
  const calls = { list: 0, owners: [] as (string | null)[] }
  const repository: GradientLibraryRepository = {
    listGradients: async (owner) => {
      calls.list += 1
      calls.owners.push(owner)
      return [...rows.values()]
    },
    createGradient: async (owner, entry: LibraryGradient) => {
      calls.owners.push(owner)
      const now = new Date().toISOString()
      const saved = { ...entry, createdAt: now, updatedAt: now }
      rows.set(entry.id, saved)
      return saved
    },
    updateGradient: async (owner, id: string, change: GradientChange) => {
      calls.owners.push(owner)
      const existing = rows.get(id)
      if (!existing) throw new RepositoryNotFoundError('borte')
      const saved = { ...existing, ...change, updatedAt: new Date().toISOString() }
      rows.set(id, saved)
      return saved
    },
    deleteGradient: async (owner, id) => {
      calls.owners.push(owner)
      rows.delete(id)
    },
  }
  return { repository, rows, calls }
}

interface Pending {
  what: string
  resolve: () => void
  reject: (error: Error) => void
}

/**
 * Et lager der hvert kall venter til testen slipper det, så svar kan komme
 * sent og i en annen rekkefølge enn kallene. Under ligger lageret i minnet.
 */
function delayedRepository(start: SavedGradient[] = []) {
  const memory = memoryRepository(start)
  const pending: Pending[] = []
  const sent: string[] = []
  /** Hvilken bruker hvert kall ble sendt for. */
  const owners: (string | null)[] = []
  const hold =
    <A extends unknown[], T>(what: (...args: A) => string, call: (...args: A) => Promise<T>, readNow = false) =>
    (...args: A): Promise<T> => {
      const label = what(...args)
      sent.push(label)
      owners.push(args[0] as string | null)
      // En lesing ser lageret slik det er når den kommer fram; en skriving
      // virker først når svaret slippes.
      const early = readNow ? call(...args) : null
      return new Promise<T>((resolve, reject) => {
        pending.push({
          what: label,
          resolve: () => void (early ?? call(...args)).then(resolve, reject),
          reject,
        })
      })
    }
  const repository: GradientLibraryRepository = {
    listGradients: hold((_owner) => 'list', memory.repository.listGradients, true),
    createGradient: hold((_owner, entry) => `create ${entry.name}`, memory.repository.createGradient),
    updateGradient: hold(
      (_owner, id, change) => `update ${id} ${change.name ?? ''}${change.gradient ? 'gradient' : ''}`.trim(),
      memory.repository.updateGradient,
    ),
    deleteGradient: hold((_owner, id) => `delete ${id}`, memory.repository.deleteGradient),
  }
  /** Slipp svaret på det første ventende kallet som passer. */
  const release = async (what: string, error?: Error) => {
    const index = pending.findIndex((entry) => entry.what === what)
    if (index < 0) throw new Error(`Ingen ventende «${what}». Venter: ${pending.map((entry) => entry.what).join(', ')}`)
    const [entry] = pending.splice(index, 1)
    if (error) entry.reject(error)
    else entry.resolve()
    await settled()
  }
  return { repository, rows: memory.rows, owners, sent, release }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
/** Et løfte testen sjekker senere: et avslag før det er ikke «ubehandlet». */
const later = <T,>(promise: Promise<T>): Promise<T> => {
  promise.catch(() => undefined)
  return promise
}
const names = () => useGradientLibrary.getState().saved.map((entry) => entry.name)

beforeEach(() => {
  setGradientLibraryOwner('nullstill')
  setGradientLibraryOwner('a')
})

describe('gradientbiblioteket i editoren', () => {
  it('henter brukerens egne én gang', async () => {
    const own = row('g1', 'Min')
    const { repository, calls } = memoryRepository([own])
    ensureGradientLibrary(repository)
    ensureGradientLibrary(repository)
    await settled()
    ensureGradientLibrary(repository)
    expect(calls.list).toBe(1)
    expect(useGradientLibrary.getState()).toMatchObject({ status: 'ready', saved: [own] })
  })

  it('prøver igjen neste gang når hentingen feilet', async () => {
    const { repository, calls } = memoryRepository()
    const failing = { ...repository, listGradients: async (_owner: string | null) => Promise.reject(new Error('nede')) }
    ensureGradientLibrary(failing)
    await settled()
    expect(useGradientLibrary.getState().status).toBe('failed')
    ensureGradientLibrary(repository)
    await settled()
    expect(calls.list).toBe(1)
    expect(useGradientLibrary.getState().status).toBe('ready')
  })

  it('lagrer, endrer bare feltet som endres, og sletter', async () => {
    const { repository, rows } = memoryRepository()
    const saved = await saveNewGradient('  Min   hav ', HAV, repository)
    expect(saved.name).toBe('Min hav')
    expect(useGradientLibrary.getState().saved).toEqual([saved])

    const renamed = await updateSavedGradient(saved, { name: 'Dyphav' }, repository)
    expect(renamed).toMatchObject({ id: saved.id, name: 'Dyphav', gradient: HAV })
    // Et gammelt objekt som utgangspunkt endrer likevel bare definisjonen: navnet står.
    const changed = await updateSavedGradient(saved, { gradient: SKOG }, repository)
    expect(changed).toMatchObject({ id: saved.id, name: 'Dyphav', gradient: SKOG })
    expect(useGradientLibrary.getState().saved).toEqual([changed])

    await deleteSavedGradient(changed, repository)
    expect(useGradientLibrary.getState().saved).toEqual([])
    expect(rows.size).toBe(0)
  })

  it('krever et navn', async () => {
    const { repository, rows } = memoryRepository()
    await expect(saveNewGradient('   ', HAV, repository)).rejects.toThrow('Gradienten må ha et navn.')
    expect(rows.size).toBe(0)
  })
})

describe('gradientbiblioteket og brukerbytte', () => {
  it('tømmes ved bytte, og en sen liste for den forrige brukeren kastes', async () => {
    const forA = delayedRepository([row('a1', 'As gradient')])
    ensureGradientLibrary(forA.repository)
    setGradientLibraryOwner('b')
    expect(useGradientLibrary.getState()).toMatchObject({ owner: 'b', status: 'idle', saved: [] })

    const forB = memoryRepository([row('b1', 'Bs gradient')])
    ensureGradientLibrary(forB.repository)
    await settled()
    await forA.release('list')
    expect(names()).toEqual(['Bs gradient'])
  })

  it('en sen lagring for den forrige brukeren havner ikke hos den neste', async () => {
    const delayed = delayedRepository()
    ensureGradientLibrary(memoryRepository().repository)
    await settled()
    const saving = later(saveNewGradient('Til A', HAV, delayed.repository))
    setGradientLibraryOwner('b')
    ensureGradientLibrary(memoryRepository().repository)
    await settled()
    await delayed.release('create Til A')
    await expect(saving).rejects.toThrow('Brukeren er byttet')
    expect(useGradientLibrary.getState().saved).toEqual([])
  })

  it('en endring som står i kø ved bytte, sendes aldri', async () => {
    const delayed = delayedRepository([row('g1', 'Første')])
    const entry = row('g1', 'Første')
    const first = later(updateSavedGradient(entry, { name: 'Andre' }, delayed.repository))
    const second = later(updateSavedGradient(entry, { name: 'Tredje' }, delayed.repository))
    setGradientLibraryOwner('b')
    await delayed.release('update g1 Andre')
    await expect(first).rejects.toThrow('Brukeren er byttet')
    await expect(second).rejects.toThrow('Brukeren er byttet')
    expect(delayed.sent).toEqual(['update g1 Andre'])
    expect(delayed.rows.get('g1')?.name).toBe('Andre')
  })
})

describe('gradientbiblioteket og eieren', () => {
  it('ber lageret om hver operasjon for brukeren som var logget inn da den ble bestilt', async () => {
    const delayed = delayedRepository([row('g1', 'Start')])
    ensureGradientLibrary(delayed.repository)
    const renaming = later(updateSavedGradient(row('g1', 'Start'), { name: 'A1' }, delayed.repository))
    // Står i kø bak navneendringen, bestilt mens A var logget inn.
    const deleting = later(deleteSavedGradient(row('g1', 'Start'), delayed.repository))
    const creating = later(saveNewGradient('Ny', HAV, delayed.repository))
    // Listen, navneendringen og den nye – slettingen venter i kø.
    expect(delayed.owners).toEqual(['a', 'a', 'a'])
    setGradientLibraryOwner('b')
    await delayed.release('update g1 A1')
    await delayed.release('create Ny')
    await expect(deleting).rejects.toThrow('Brukeren er byttet')
    await expect(renaming).rejects.toThrow('Brukeren er byttet')
    await expect(creating).rejects.toThrow('Brukeren er byttet')
    expect(useGradientLibrary.getState().saved).toEqual([])
    // Slettingen i kø ble aldri sendt – heller ikke for B.
    expect(delayed.owners).toEqual(['a', 'a', 'a'])
    expect(delayed.sent).not.toContain('delete g1')
  })
})

describe('gradientbiblioteket og sene svar', () => {
  it('en sen liste overskriver ikke det som er lagret og slettet i mellomtiden', async () => {
    const delayed = delayedRepository([row('g1', 'Gammelt navn'), row('g2', 'Skal slettes')])
    ensureGradientLibrary(delayed.repository)
    // Listen er bedt om, men ikke kommet. I mellomtiden: nytt navn, ny og slettet.
    const renaming = updateSavedGradient(row('g1', 'Gammelt navn'), { name: 'Nytt navn' }, delayed.repository)
    const creating = saveNewGradient('Ny', SKOG, delayed.repository)
    const deleting = deleteSavedGradient(row('g2', 'Skal slettes'), delayed.repository)
    await delayed.release('update g1 Nytt navn')
    await delayed.release('create Ny')
    await delayed.release('delete g2')
    await Promise.all([renaming, creating, deleting])
    // Listen ble lest av lageret før endringene: den gamle tilstanden.
    await delayed.release('list')
    expect(names()).toEqual(['Nytt navn', 'Ny'])
  })

  it('en endring som svarer etter listen, gjelder over listen', async () => {
    const delayed = delayedRepository([row('g1', 'Gammelt navn')])
    ensureGradientLibrary(delayed.repository)
    const renaming = updateSavedGradient(row('g1', 'Gammelt navn'), { name: 'Nytt navn' }, delayed.repository)
    await delayed.release('list')
    expect(names()).toEqual(['Gammelt navn'])
    await delayed.release('update g1 Nytt navn')
    await renaming
    expect(names()).toEqual(['Nytt navn'])
  })

  it('to navneendringer sendes i rekkefølge, så den siste gjelder', async () => {
    const delayed = delayedRepository([row('g1', 'Start')])
    ensureGradientLibrary(memoryRepository([row('g1', 'Start')]).repository)
    await settled()
    const entry = row('g1', 'Start')
    const first = updateSavedGradient(entry, { name: 'Første' }, delayed.repository)
    const second = updateSavedGradient(entry, { name: 'Andre' }, delayed.repository)
    await settled()
    // Den andre er ikke sendt før den første har svart.
    expect(delayed.sent).toEqual(['update g1 Første'])
    await delayed.release('update g1 Første')
    await delayed.release('update g1 Andre')
    await Promise.all([first, second])
    expect(delayed.rows.get('g1')?.name).toBe('Andre')
    expect(names()).toEqual(['Andre'])
  })

  it('sletting rett etter en navneendring gjenoppretter ikke gradienten', async () => {
    const delayed = delayedRepository([row('g1', 'Start')])
    ensureGradientLibrary(memoryRepository([row('g1', 'Start')]).repository)
    await settled()
    const entry = row('g1', 'Start')
    const renaming = updateSavedGradient(entry, { name: 'Nytt' }, delayed.repository)
    const deleting = deleteSavedGradient(entry, delayed.repository)
    const lateChange = later(updateSavedGradient(entry, { gradient: SKOG }, delayed.repository))
    // Borte fra listen med en gang.
    expect(names()).toEqual([])
    await settled()
    expect(delayed.sent).toEqual(['update g1 Nytt'])
    await delayed.release('update g1 Nytt')
    await renaming
    expect(names()).toEqual([])
    await delayed.release('delete g1')
    await deleting
    await expect(lateChange).rejects.toBeInstanceOf(RepositoryNotFoundError)
    expect(delayed.sent).toEqual(['update g1 Nytt', 'delete g1'])
    expect(delayed.rows.has('g1')).toBe(false)
    expect(names()).toEqual([])
  })

  it('en sletting som feiler etter en vellykket endring, gir tilbake den endrede', async () => {
    const delayed = delayedRepository([row('g1', 'Start')])
    ensureGradientLibrary(delayed.repository)
    const entry = row('g1', 'Start')
    const renaming = updateSavedGradient(entry, { name: 'Nytt' }, delayed.repository)
    const deleting = later(deleteSavedGradient(entry, delayed.repository))
    await delayed.release('update g1 Nytt')
    await renaming
    expect(names()).toEqual([])
    await delayed.release('delete g1', new Error('nede'))
    await expect(deleting).rejects.toThrow('nede')
    expect(names()).toEqual(['Nytt'])
    // Listen ble lest før alt dette, og kommer sist: den gamle utgaven overtar ikke.
    await delayed.release('list')
    expect(names()).toEqual(['Nytt'])
  })

  it('en sletting som feiler, gir gradienten tilbake', async () => {
    const delayed = delayedRepository([row('g1', 'Start')])
    ensureGradientLibrary(memoryRepository([row('g1', 'Start')]).repository)
    await settled()
    const deleting = later(deleteSavedGradient(row('g1', 'Start'), delayed.repository))
    expect(names()).toEqual([])
    await delayed.release('delete g1', new Error('nede'))
    await expect(deleting).rejects.toThrow('nede')
    expect(names()).toEqual(['Start'])
    // Og den kan endres igjen.
    await updateSavedGradient(row('g1', 'Start'), { name: 'Igjen' }, memoryRepository([row('g1', 'Start')]).repository)
    expect(names()).toEqual(['Igjen'])
  })
})
