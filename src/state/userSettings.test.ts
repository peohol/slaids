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
  const answerNext = async () => {
    while (waiting.length === 0) await Promise.resolve()
    waiting.shift()?.()
  }
  return { repository, saved, answerNext }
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
