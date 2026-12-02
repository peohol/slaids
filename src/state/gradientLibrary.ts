/**
 * Gradientbiblioteket i editoren (§ 14.1): de innebygde og brukerens egne,
 * hentet én gang per bruker og holdt her, så fargevelgerne og kontekstmenyene
 * viser den samme listen uten å spørre lageret hver gang de åpnes.
 *
 * Hentes først når noe trenger det – en fargevelger med gradienter, eller en
 * meny – og bare når gradientene er slått på.
 */

import { create } from 'zustand'
import {
  BUILT_IN_GRADIENTS,
  normalizeGradientName,
  type LibraryGradient,
  type SavedGradient,
} from '../domain/gradientLibrary'
import type { Gradient } from '../domain/gradient'
import { newSavedGradientId } from '../domain/ids'
import { gradientLibrary } from '../persistence/activeRepository'
import { RepositoryError, type GradientLibraryRepository } from '../persistence/repository'
import { useUserSettings } from './userSettings'

type Status = 'idle' | 'loading' | 'ready' | 'failed'

interface GradientLibraryState {
  /** Hvem listen er hentet for, så en annen bruker aldri ser den. */
  owner: string | null
  status: Status
  saved: SavedGradient[]
}

export const useGradientLibrary = create<GradientLibraryState>(() => ({
  owner: null,
  status: 'idle',
  saved: [],
}))

let generation = 0

const currentOwner = (): string | null => useUserSettings.getState().ownerId

/**
 * Hent brukerens egne gradienter, med mindre de alt er hentet for denne
 * brukeren eller er på vei. Feiler hentingen, prøves det igjen neste gang.
 */
export function ensureGradientLibrary(repository: GradientLibraryRepository = gradientLibrary): void {
  const owner = currentOwner()
  const state = useGradientLibrary.getState()
  if (state.owner === owner && (state.status === 'ready' || state.status === 'loading')) return
  const request = ++generation
  useGradientLibrary.setState({ owner, status: 'loading', saved: state.owner === owner ? state.saved : [] })
  repository.listGradients().then(
    (saved) => {
      if (request === generation) useGradientLibrary.setState({ status: 'ready', saved })
    },
    () => {
      if (request === generation) useGradientLibrary.setState({ status: 'failed' })
    },
  )
}

/**
 * Alle gradientene som kan velges nå: de innebygde først, så brukerens egne –
 * og de egne hentes, om de ikke er det alt, til neste gang.
 */
export function availableGradients(): LibraryGradient[] {
  ensureGradientLibrary()
  return [...BUILT_IN_GRADIENTS, ...useGradientLibrary.getState().saved]
}

function requiredName(name: string): string {
  const normalized = normalizeGradientName(name)
  if (!normalized) throw new RepositoryError('Gradienten må ha et navn.')
  return normalized
}

function put(saved: SavedGradient): SavedGradient {
  useGradientLibrary.setState((state) => {
    const index = state.saved.findIndex((entry) => entry.id === saved.id)
    const next = [...state.saved]
    if (index < 0) next.push(saved)
    else next[index] = saved
    return { saved: next }
  })
  return saved
}

/** Lagre en gradient som ny i biblioteket, med et navn. */
export async function saveNewGradient(
  name: string,
  gradient: Gradient,
  repository: GradientLibraryRepository = gradientLibrary,
): Promise<SavedGradient> {
  return put(await repository.saveGradient({ id: newSavedGradientId(), name: requiredName(name), gradient }))
}

/**
 * Endre en egen gradient: navnet, definisjonen eller begge. Presentasjoner som
 * alt har brukt den, endres ikke – de har sin egen kopi.
 */
export async function updateSavedGradient(
  entry: SavedGradient,
  change: { name?: string; gradient?: Gradient },
  repository: GradientLibraryRepository = gradientLibrary,
): Promise<SavedGradient> {
  return put(
    await repository.saveGradient({
      id: entry.id,
      name: change.name === undefined ? entry.name : requiredName(change.name),
      gradient: change.gradient ?? entry.gradient,
    }),
  )
}

/** Slett en egen gradient fra biblioteket. */
export async function deleteSavedGradient(
  entry: SavedGradient,
  repository: GradientLibraryRepository = gradientLibrary,
): Promise<void> {
  await repository.deleteGradient(entry.id)
  useGradientLibrary.setState((state) => ({ saved: state.saved.filter((saved) => saved.id !== entry.id) }))
}
