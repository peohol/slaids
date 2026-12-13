import { afterEach, describe, expect, it, vi } from 'vitest'
import { SlaidsDatabase } from '../persistence/db'
import { DexieSlaidsRepository } from '../persistence/dexieRepository'
import { parseWorkPosition, type WorkPosition } from '../domain/workPosition'
import { WORK_POSITION_TIMEOUT_MS, readWorkPosition, startWorkPositionWriter } from './workPosition'

const databases: SlaidsDatabase[] = []

afterEach(async () => {
  for (const database of databases.splice(0)) await database.delete()
})

function freshRepository(): DexieSlaidsRepository {
  const database = new SlaidsDatabase(`slaids-work-position-${databases.length}-${Date.now()}`)
  databases.push(database)
  return new DexieSlaidsRepository(database)
}

const at = (slideId: string): WorkPosition => ({ surface: 'presentation', presentationId: 'p1', slideId })

/** Et lager som holder hver skriving til testen slipper den. */
function heldStore() {
  const writes: WorkPosition[] = []
  const releases: (() => void)[] = []
  return {
    writes,
    release: async () => {
      releases.shift()?.()
      // La skriveløkken ta neste runde.
      await new Promise((resolve) => setTimeout(resolve, 0))
    },
    store: {
      loadWorkPosition: () => Promise.resolve(null),
      saveWorkPosition: (_owner: string | null, position: WorkPosition) => {
        writes.push(position)
        return new Promise<void>((resolve) => releases.push(resolve))
      },
    },
  }
}

describe('arbeidsposisjonen som lagret verdi', () => {
  it('godtar biblioteket og en presentasjon, og ingenting annet', () => {
    expect(parseWorkPosition({ surface: 'library', presentationId: 'p1' })).toEqual({ surface: 'library' })
    expect(parseWorkPosition({ surface: 'presentation', presentationId: 'p1', slideId: 's1' })).toEqual(at('s1'))
    expect(parseWorkPosition({ surface: 'presentation', presentationId: 'p1', slideId: '' })).toEqual({
      surface: 'presentation',
      presentationId: 'p1',
      slideId: null,
    })
    expect(parseWorkPosition({ surface: 'presentation', presentationId: '' })).toBeNull()
    expect(parseWorkPosition({ surface: 'editor' })).toBeNull()
    expect(parseWorkPosition('library')).toBeNull()
    expect(parseWorkPosition(null)).toBeNull()
  })
})

describe('readWorkPosition', () => {
  it('gir biblioteket når ingenting er lagret, og når lageret ikke svarer', async () => {
    expect(await readWorkPosition(freshRepository(), null)).toEqual({ surface: 'library' })
    const failing = {
      loadWorkPosition: () => Promise.reject(new Error('nede')),
      saveWorkPosition: () => Promise.resolve(),
    }
    expect(await readWorkPosition(failing, null)).toEqual({ surface: 'library' })
  })

  it('gir biblioteket når svaret ikke kommer i tide, og bruker ikke et svar som kommer for sent', async () => {
    vi.useFakeTimers()
    try {
      let answer: (position: WorkPosition) => void = () => {}
      const hanging = {
        loadWorkPosition: () => new Promise<WorkPosition | null>((resolve) => { answer = resolve }),
        saveWorkPosition: () => Promise.resolve(),
      }
      const read = readWorkPosition(hanging, null)
      await vi.advanceTimersByTimeAsync(WORK_POSITION_TIMEOUT_MS - 1)
      let settled = false
      void read.then(() => { settled = true })
      await Promise.resolve()
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await read).toEqual({ surface: 'library' })
      answer(at('s1'))
      expect(await read).toEqual({ surface: 'library' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('leser tilbake det som ble lagret i nettleseren', async () => {
    const repository = freshRepository()
    await repository.saveWorkPosition(null, at('s2'))
    expect(await readWorkPosition(repository, null)).toEqual(at('s2'))
    await repository.saveWorkPosition(null, { surface: 'library' })
    expect(await readWorkPosition(repository, null)).toEqual({ surface: 'library' })
  })
})

describe('startWorkPositionWriter', () => {
  it('skriver høyst én om gangen, og bare den nyeste av dem som kom i mellomtiden', async () => {
    const held = heldStore()
    const writer = startWorkPositionWriter(held.store, 'u1')
    writer.remember(at('s1'))
    writer.remember(at('s2'))
    writer.remember(at('s3'))
    writer.remember(at('s4'))
    expect(held.writes).toEqual([at('s1')])
    await held.release()
    expect(held.writes).toEqual([at('s1'), at('s4')])
    await held.release()
    expect(held.writes).toEqual([at('s1'), at('s4')])
  })

  it('skriver ikke samme posisjon to ganger, men en ny etter en annen', async () => {
    const held = heldStore()
    const writer = startWorkPositionWriter(held.store, 'u1')
    writer.remember(at('s1'))
    await held.release()
    writer.remember(at('s1'))
    expect(held.writes).toHaveLength(1)
    writer.remember({ surface: 'library' })
    await held.release()
    writer.remember(at('s1'))
    await held.release()
    expect(held.writes).toEqual([at('s1'), { surface: 'library' }, at('s1')])
  })

  it('lar det siste stå selv om en skriving feiler underveis', async () => {
    const writes: WorkPosition[] = []
    let fail = true
    const writer = startWorkPositionWriter(
      {
        loadWorkPosition: () => Promise.resolve(null),
        saveWorkPosition: async (_owner, position) => {
          writes.push(position)
          if (fail) {
            fail = false
            throw new Error('nettbrudd')
          }
        },
      },
      'u1',
    )
    writer.remember(at('s1'))
    writer.remember(at('s2'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(writes).toEqual([at('s1'), at('s2')])
  })

  it('glemmer det som venter når brukeren er borte', async () => {
    const held = heldStore()
    const writer = startWorkPositionWriter(held.store, 'u1')
    writer.remember(at('s1'))
    writer.remember(at('s2'))
    writer.cancel()
    await held.release()
    expect(held.writes).toEqual([at('s1')])
  })

  it('skriver for brukeren den ble startet for', async () => {
    const owners: (string | null)[] = []
    const writer = startWorkPositionWriter(
      {
        loadWorkPosition: () => Promise.resolve(null),
        saveWorkPosition: async (owner) => {
          owners.push(owner)
        },
      },
      'u1',
    )
    writer.remember(at('s1'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(owners).toEqual(['u1'])
  })
})
