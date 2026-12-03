/**
 * Gradientbiblioteket i editoren (§ 14.1): de innebygde og brukerens egne,
 * hentet én gang per bruker og holdt her, så fargevelgerne og kontekstmenyene
 * viser den samme listen uten å spørre lageret hver gang de åpnes.
 *
 * Hentes først når noe trenger det – en fargevelger med gradienter, eller en
 * meny – og bare når gradientene er slått på.
 *
 * Listen tilhører én innlogget bruker. Innloggingen (`state/session.ts`) sier
 * fra hver gang brukeren byttes (`setGradientLibraryOwner`): da tømmes listen,
 * og alt som var på vei for den forrige – en henting, en lagring, en sletting –
 * kastes når det kommer, og det som ennå ikke var sendt, sendes aldri.
 *
 * Endringer av én og samme gradient går til lageret én om gangen, i den
 * rekkefølgen de ble gjort, så et sent svar aldri overtar for et nyere. En
 * slettet gradient endres ikke mer: det som var i kø for den, avvises.
 */

import { create } from 'zustand'
import { normalizeGradientName, type GradientChange, type SavedGradient } from '../domain/gradientLibrary'
import type { GradientFill } from '../domain/fill'
import { newSavedGradientId } from '../domain/ids'
import { gradientLibrary } from '../persistence/activeRepository'
import { RepositoryError, RepositoryNotFoundError, type GradientLibraryRepository } from '../persistence/repository'

type Status = 'idle' | 'loading' | 'ready' | 'failed'

interface GradientLibraryState {
  /** Den innloggede brukeren listen tilhører; `null` uten innlogging (lokal lagring). */
  owner: string | null
  status: Status
  saved: SavedGradient[]
}

export const useGradientLibrary = create<GradientLibraryState>(() => ({
  owner: null,
  status: 'idle',
  saved: [],
}))

/** Øker ved hvert brukerbytte: svar fra en tidligere økt kjennes igjen og kastes. */
let session = 0
/** Øker ved hver henting: bare den siste hentingen får skrive listen. */
let listing = 0
/** Hva som er lagret eller slettet mens en henting var på vei, og som den ikke kan vite om. */
let newerThanListing = new Map<string, SavedGradient | null>()
/** Den nyeste bekreftede utgaven av hver gradient – også en som er skjult fordi den er bedt slettet. */
let confirmed = new Map<string, SavedGradient>()
/** Den siste endringen som er satt i kø for hver gradient. */
let rowQueues = new Map<string, Promise<unknown>>()
/** Gradienter som er bedt slettet i denne økten: skjult, og de endres ikke mer. */
let deleted = new Set<string>()

const SESSION_ENDED = 'Brukeren er byttet; endringen ble ikke lagret.'

/** Innloggingen sier hvem som er logget inn. Ved bytte begynner biblioteket på nytt. */
export function setGradientLibraryOwner(owner: string | null): void {
  if (useGradientLibrary.getState().owner === owner) return
  session += 1
  listing += 1
  newerThanListing = new Map()
  confirmed = new Map()
  rowQueues = new Map()
  deleted = new Set()
  useGradientLibrary.setState({ owner, status: 'idle', saved: [] })
}

/** Gjør endringer i listen bare så lenge økten som ba om dem, fortsatt er den gjeldende. */
function applyInSession(from: number, change: (saved: SavedGradient[]) => SavedGradient[]): void {
  if (from !== session) return
  useGradientLibrary.setState((state) => ({ saved: change(state.saved) }))
}

function replaced(saved: SavedGradient[], id: string, entry: SavedGradient | null): SavedGradient[] {
  const index = saved.findIndex((candidate) => candidate.id === id)
  if (entry === null) return index < 0 ? saved : saved.filter((candidate) => candidate.id !== id)
  if (index < 0) return [...saved, entry]
  const next = [...saved]
  next[index] = entry
  return next
}

/**
 * Et bekreftet svar fra lageret: den nyeste utgaven av raden (`null`: borte).
 * Huskes for en henting som er på vei, og vises – med mindre gradienten er
 * bedt slettet, da den bare huskes til slettingen er avgjort.
 */
function settle(from: number, id: string, entry: SavedGradient | null): void {
  if (from !== session) return
  if (entry === null) confirmed.delete(id)
  else confirmed.set(id, entry)
  if (useGradientLibrary.getState().status === 'loading') newerThanListing.set(id, entry)
  if (entry === null || !deleted.has(id)) applyInSession(from, (saved) => replaced(saved, id, entry))
}

/**
 * Hent brukerens egne gradienter, med mindre de alt er hentet for denne
 * brukeren eller er på vei. Feiler hentingen, prøves det igjen neste gang.
 */
export function ensureGradientLibrary(repository: GradientLibraryRepository = gradientLibrary): void {
  const { status, owner } = useGradientLibrary.getState()
  if (status === 'ready' || status === 'loading') return
  const from = session
  const request = ++listing
  newerThanListing = new Map()
  useGradientLibrary.setState({ status: 'loading' })
  repository.listGradients(owner).then(
    (listed) => {
      if (from !== session || request !== listing) return
      let saved = listed
      for (const [id, entry] of newerThanListing) saved = replaced(saved, id, entry)
      newerThanListing = new Map()
      for (const entry of saved) if (!confirmed.has(entry.id)) confirmed.set(entry.id, entry)
      for (const id of deleted) saved = replaced(saved, id, null)
      useGradientLibrary.setState({ status: 'ready', saved })
    },
    () => {
      if (from === session && request === listing) useGradientLibrary.setState({ status: 'failed' })
    },
  )
}

/**
 * Kjør en endring av én gradient etter alle tidligere endringer av den, i
 * økten den ble bedt om i og for brukeren den ble bedt om for. Er økten over,
 * eller gradienten slettet, når den står for tur, sendes den aldri.
 */
function inRowOrder<T>(
  id: string,
  run: (owner: string | null) => Promise<T>,
  allowDeleted = false,
): Promise<T> {
  const from = session
  const owner = useGradientLibrary.getState().owner
  const start = async (): Promise<T> => {
    if (from !== session) throw new RepositoryError(SESSION_ENDED)
    if (!allowDeleted && deleted.has(id)) throw new RepositoryNotFoundError('Gradienten er slettet fra biblioteket.')
    return run(owner)
  }
  const previous = rowQueues.get(id)
  // Står ingenting foran i køen, sendes endringen med en gang.
  const next = previous ? previous.catch(() => undefined).then(start) : start()
  rowQueues.set(id, next)
  // Køen ryddes når den er tom, så den ikke vokser med hver gradient som er endret.
  const forget = () => {
    if (rowQueues.get(id) === next) rowQueues.delete(id)
  }
  next.then(forget, forget)
  return next
}

function requiredName(name: string): string {
  const normalized = normalizeGradientName(name)
  if (!normalized) throw new RepositoryError('Gradienten må ha et navn.')
  return normalized
}

/** Lagre en gradient som ny i biblioteket, med et navn. */
export async function saveNewGradient(
  name: string,
  gradient: GradientFill,
  repository: GradientLibraryRepository = gradientLibrary,
): Promise<SavedGradient> {
  const from = session
  const entry = { id: newSavedGradientId(), name: requiredName(name), gradient }
  const saved = await inRowOrder(entry.id, (owner) => repository.createGradient(owner, entry))
  if (from !== session) throw new RepositoryError(SESSION_ENDED)
  settle(from, saved.id, saved)
  return saved
}

/**
 * Endre en egen gradient: navnet, definisjonen eller begge – bare det som er
 * med. Presentasjoner som alt har brukt den, endres ikke: de har sin egen kopi.
 */
export async function updateSavedGradient(
  entry: SavedGradient,
  change: GradientChange,
  repository: GradientLibraryRepository = gradientLibrary,
): Promise<SavedGradient> {
  const from = session
  const valid: GradientChange = {
    ...(change.name === undefined ? {} : { name: requiredName(change.name) }),
    ...(change.gradient === undefined ? {} : { gradient: change.gradient }),
  }
  const saved = await inRowOrder(entry.id, (owner) => repository.updateGradient(owner, entry.id, valid))
  if (from !== session) throw new RepositoryError(SESSION_ENDED)
  settle(from, saved.id, saved)
  return saved
}

/**
 * Slett en egen gradient fra biblioteket. Den er borte fra listen med en gang,
 * og endringer av den som ennå står i kø, sendes ikke. Feiler slettingen,
 * kommer den tilbake – i den nyeste utgaven lageret har bekreftet.
 */
export async function deleteSavedGradient(
  entry: SavedGradient,
  repository: GradientLibraryRepository = gradientLibrary,
): Promise<void> {
  const from = session
  deleted.add(entry.id)
  applyInSession(from, (saved) => replaced(saved, entry.id, null))
  try {
    await inRowOrder(entry.id, (owner) => repository.deleteGradient(owner, entry.id), true)
  } catch (error) {
    if (from === session) {
      deleted.delete(entry.id)
      settle(from, entry.id, confirmed.get(entry.id) ?? entry)
    }
    throw error
  }
  settle(from, entry.id, null)
}
