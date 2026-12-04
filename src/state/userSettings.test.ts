import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_USER_SETTINGS, toggledFavoriteFont, type UserSettings } from '../domain/userSettings'
import type { SlaidsRepository } from '../persistence/repository'
import { resetUserSettings, updateUserSettings, useUserSettings } from './userSettings'

/** Et lager som svarer først når testen sier fra, og husker hva det fikk. */
function slowRepository() {
  const saved: Partial<UserSettings>[] = []
  const waiting: (() => void)[] = []
  const repository = {
    updateUserSettings: (_owner: string | null, patch: Partial<UserSettings>) =>
      new Promise<void>((resolve) => {
        waiting.push(() => {
          saved.push(patch)
          resolve()
        })
      }),
  } as unknown as SlaidsRepository
  /** Vent til lageret har fått en lagring – høyst noen mikrooppgaver, så en feil ikke henger. */
  const started = async () => {
    for (let turn = 0; turn < 50 && waiting.length === 0; turn += 1) await Promise.resolve()
    if (waiting.length === 0) throw new Error('ingen lagring startet')
  }
  const answerNext = async () => {
    await started()
    waiting.shift()?.()
  }
  return { repository, saved, started, answerNext }
}

describe('updateUserSettings', () => {
  afterEach(() => resetUserSettings())

  it('bygger to raske endringer av samme liste på hverandre', async () => {
    useUserSettings.setState({ ...DEFAULT_USER_SETTINGS, ownerId: null, status: 'ready', favoriteFonts: [] })
    const { repository, saved, answerNext } = slowRepository()
    const toggle = (id: string) =>
      updateUserSettings(repository, (current) => ({ favoriteFonts: toggledFavoriteFont(current.favoriteFonts, id) }))

    const first = toggle('inter')
    const second = toggle('lora')
    await answerNext()
    await first
    await answerNext()
    await second

    expect(saved.map((patch) => patch.favoriteFonts)).toEqual([['inter'], ['inter', 'lora']])
    expect(useUserSettings.getState().favoriteFonts).toEqual(['inter', 'lora'])
  })

  it('lagrer ikke en ventende endring på kontoen til en ny bruker', async () => {
    useUserSettings.setState({ ...DEFAULT_USER_SETTINGS, ownerId: 'a', status: 'ready', favoriteFonts: [] })
    const { repository, saved, started, answerNext } = slowRepository()
    const first = updateUserSettings(repository, () => ({ favoriteFonts: ['inter'] }))
    const pending = updateUserSettings(repository, () => ({ favoriteFonts: ['lora'] }))
    await started()

    // Brukeren logger ut og en annen inn mens den første lagringen pågår.
    resetUserSettings()
    useUserSettings.setState({ ownerId: 'b', status: 'ready' })
    await answerNext()
    await first

    await expect(pending).rejects.toThrow('byttet')
    expect(saved).toEqual([{ favoriteFonts: ['inter'] }])
    expect(useUserSettings.getState().favoriteFonts).toEqual([])
  })

  it('lar en feilet endring ikke stoppe den neste', async () => {
    useUserSettings.setState({ ...DEFAULT_USER_SETTINGS, ownerId: null, status: 'ready', favoriteFonts: [] })
    let calls = 0
    const repository = {
      updateUserSettings: () => (++calls === 1 ? Promise.reject(new Error('nede')) : Promise.resolve()),
    } as unknown as SlaidsRepository

    await expect(updateUserSettings(repository, () => ({ favoriteFonts: ['inter'] }))).rejects.toThrow('nede')
    await updateUserSettings(repository, () => ({ favoriteFonts: ['lora'] }))
    expect(useUserSettings.getState().favoriteFonts).toEqual(['lora'])
  })
})
