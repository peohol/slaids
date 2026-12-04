import { create } from 'zustand'
import { DEFAULT_USER_SETTINGS, type UserSettings } from '../domain/userSettings'
import type { SlaidsRepository } from '../persistence/repository'

interface UserSettingsState extends UserSettings {
  ownerId: string | null
  status: 'loading' | 'ready' | 'error'
}

export const useUserSettings = create<UserSettingsState>(() => ({
  ...DEFAULT_USER_SETTINGS,
  ownerId: null,
  status: 'loading',
}))

let generation = 0

export async function loadUserSettings(
  repository: SlaidsRepository,
  ownerId: string | null,
): Promise<void> {
  const request = ++generation
  useUserSettings.setState({ ...DEFAULT_USER_SETTINGS, ownerId, status: 'loading' })
  try {
    const settings = await repository.getUserSettings(ownerId)
    if (request === generation) useUserSettings.setState({ ...settings, status: 'ready' })
  } catch {
    if (request === generation) useUserSettings.setState({ status: 'error' })
  }
}

/**
 * Brukerens innstillinger slik de står nå: fra storen når de er hentet, ellers
 * rett fra lageret – et valg som gjelder noe nytt, skal ikke falle tilbake til
 * standardverdien bare fordi innstillingene ikke var hentet ennå.
 */
export async function currentUserSettings(
  library: Pick<SlaidsRepository, 'getUserSettings'>,
): Promise<UserSettings> {
  const state = useUserSettings.getState()
  return state.status === 'ready' ? state : library.getUserSettings(state.ownerId)
}

export async function saveUserSettings(
  repository: SlaidsRepository,
  patch: Partial<UserSettings>,
): Promise<void> {
  const { ownerId, status } = useUserSettings.getState()
  if (status !== 'ready') throw new Error('Brukerinnstillingene er ikke hentet ennå.')
  const request = generation
  await repository.updateUserSettings(ownerId, patch)
  if (request === generation) useUserSettings.setState(patch)
}

let queued: Promise<unknown> = Promise.resolve()

/**
 * Endre innstillingene ut fra slik de er når endringen får sin tur, én endring
 * om gangen. To raske endringer av samme liste (to stjerner, to skriftvalg)
 * bygger da på hverandre i stedet for at den siste overskriver den første.
 * En endring som venter når brukeren byttes, forkastes.
 */
export function updateUserSettings(
  repository: SlaidsRepository,
  change: (current: UserSettings) => Partial<UserSettings>,
): Promise<void> {
  // En endring hører til brukerøkten den ble gjort i: er noen logget ut eller
  // inn før den får sin tur, lagres den ikke på den nye kontoen.
  const session = generation
  const next = queued.then(() => {
    if (session !== generation) throw new Error('Brukeren er byttet; endringen ble ikke lagret.')
    return saveUserSettings(repository, change(useUserSettings.getState()))
  })
  queued = next.catch(() => {})
  return next
}

export function resetUserSettings(): void {
  generation += 1
  useUserSettings.setState({ ...DEFAULT_USER_SETTINGS, ownerId: null, status: 'loading' })
}
