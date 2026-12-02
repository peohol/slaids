import { beforeEach, describe, expect, it } from 'vitest'
import { BUILT_IN_GRADIENTS, type LibraryGradient, type SavedGradient } from '../domain/gradientLibrary'
import type { GradientLibraryRepository } from '../persistence/repository'
import {
  availableGradients,
  deleteSavedGradient,
  ensureGradientLibrary,
  saveNewGradient,
  updateSavedGradient,
  useGradientLibrary,
} from './gradientLibrary'

const HAV = BUILT_IN_GRADIENTS[0].gradient
const SKOG = BUILT_IN_GRADIENTS[2].gradient

/** Et lager i minnet som teller kallene. */
function memoryRepository(start: SavedGradient[] = []) {
  const rows = new Map(start.map((row) => [row.id, row]))
  const calls = { list: 0 }
  const repository: GradientLibraryRepository = {
    listGradients: async () => {
      calls.list += 1
      return [...rows.values()]
    },
    saveGradient: async (entry: LibraryGradient) => {
      const now = new Date().toISOString()
      const saved = { ...entry, createdAt: rows.get(entry.id)?.createdAt ?? now, updatedAt: now }
      rows.set(entry.id, saved)
      return saved
    },
    deleteGradient: async (id) => {
      rows.delete(id)
    },
  }
  return { repository, rows, calls }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  useGradientLibrary.setState({ owner: null, status: 'idle', saved: [] })
})

describe('gradientbiblioteket i editoren', () => {
  it('henter brukerens egne én gang, og viser dem etter de innebygde', async () => {
    const own: SavedGradient = { id: 'g1', name: 'Min', gradient: HAV, createdAt: 'a', updatedAt: 'a' }
    const { repository, calls } = memoryRepository([own])
    ensureGradientLibrary(repository)
    ensureGradientLibrary(repository)
    await settled()
    ensureGradientLibrary(repository)
    expect(calls.list).toBe(1)
    expect(useGradientLibrary.getState()).toMatchObject({ status: 'ready', saved: [own] })
    expect(availableGradients().map((entry) => entry.id)).toEqual([...BUILT_IN_GRADIENTS.map((entry) => entry.id), 'g1'])
  })

  it('prøver igjen neste gang når hentingen feilet', async () => {
    const { repository, calls } = memoryRepository()
    const failing = { ...repository, listGradients: async () => Promise.reject(new Error('nede')) }
    ensureGradientLibrary(failing)
    await settled()
    expect(useGradientLibrary.getState().status).toBe('failed')
    ensureGradientLibrary(repository)
    await settled()
    expect(calls.list).toBe(1)
    expect(useGradientLibrary.getState().status).toBe('ready')
  })

  it('lagrer, endrer navn og definisjon, og sletter', async () => {
    const { repository, rows } = memoryRepository()
    const saved = await saveNewGradient('  Min   hav ', HAV, repository)
    expect(saved.name).toBe('Min hav')
    expect(useGradientLibrary.getState().saved).toEqual([saved])

    const renamed = await updateSavedGradient(saved, { name: 'Dyphav' }, repository)
    expect(renamed).toMatchObject({ id: saved.id, name: 'Dyphav', gradient: HAV })
    const changed = await updateSavedGradient(renamed, { gradient: SKOG }, repository)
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
