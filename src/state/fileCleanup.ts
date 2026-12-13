/**
 * «Slett ubrukte filer» fra editoren.
 *
 * Det er ikke editoren som avgjør hva som slettes. Den sender filene brukeren
 * har sett og bekreftet, og agentoperasjonen `delete_unused_assets` leser det
 * lagrede dokumentet på nytt, tar bare ut filer ingenting viser *nå* og lagrer
 * med vakt før en eneste byte slettes. Med Supabase kjøres den på serveren
 * (`src/server/files/cleanup.ts`); i lokal modus finnes det ingen server, og
 * den samme operasjonen kjøres her mot det lokale lageret.
 *
 * Rekkefølgen her:
 *
 *  1. det editoren har i minnet, lagres først, så serveren vurderer det
 *     brukeren faktisk ser – også et bilde som akkurat ble satt inn igjen;
 *  2. opprydningen kjøres;
 *  3. det lagrede dokumentet leses inn igjen og erstatter editorens. Det
 *     tømmer angrehistorikken, som optimaliseringen gjør: et angresteg som
 *     pekte på en slettet fil, ville vært en slide med et hull. Går svaret
 *     tapt, leses ingenting (se `CleanupFailure`).
 */

import { pruneAssets } from '../domain/commands'
import type { Presentation } from '../domain/types'
import type { DeletedUnusedAssets } from '../agent/operations/assets'
import { repository as activeRepository, detachedRepository, storageMode } from '../persistence/activeRepository'
import type { SlaidsRepository } from '../persistence/repository'
import { FILE_CLEANUP_PATH } from '../routing'
import { sessionAccessToken } from '../supabase/client'
import { loadAppModule } from './appVersion'
import { forgetCachedAsset } from './assets'

export type { DeletedUnusedAssets }

/** Kjører opprydningen der lageret er: på serveren eller lokalt. */
export type CleanupRunner = (input: { presentationId: string; assetIds: string[] }) => Promise<DeletedUnusedAssets>

export interface CleanupOutcome extends DeletedUnusedAssets {
  /** Filer som ble tatt ut av dekket, men der bytene ikke kunne slettes. */
  orphaned: number
}

/**
 * Hvordan et kall uten resultat endte.
 *
 *  - `rejected`: operasjonen svarte og sa nei (innlogging, konflikt, ugyldig
 *    liste). Ingenting er lagret, så editoren kan fortsette som før.
 *  - `unknown`: svaret kom aldri (nettfeil, tidsavbrudd, en serverfeil uten
 *    avslag). Serveren kan ha lagret, kan gjøre det om et øyeblikk, eller
 *    aldri. Én lesning nå beviser ingenting, så editoren leser ikke – den
 *    beholder lagringsversjonen den har, og den vakten gjør at neste lagring
 *    blir avvist i stedet for å skrive over et resultat som kommer senere.
 */
export type CleanupFailure = 'rejected' | 'unknown'

export class FileCleanupError extends Error {
  constructor(
    message: string,
    readonly outcome: CleanupFailure = 'rejected',
  ) {
    super(message)
    this.name = 'FileCleanupError'
  }
}

const UNKNOWN_OUTCOME_MESSAGE =
  'Fikk ikke svar på slettingen, så det er uklart om filene ble slettet. Last inn siden på nytt før du redigerer videre; da ser du det som faktisk er lagret.'

/** Lengre enn et vanlig kall; en sletting av mange filer er mange kall mot lageret. */
const CLEANUP_TIMEOUT_MS = 120_000

export async function deleteUnusedFiles(input: {
  presentationId: string
  /** Filene brukeren bekreftet. Serveren sjekker hver av dem på nytt. */
  assetIds: readonly string[]
  /** Lagre det editoren har. `true` når alt er lagret. */
  save: () => Promise<boolean>
  /** Ta det lagrede dokumentet inn i editoren (`replaceDocument`). */
  adopt: (presentation: Presentation) => void
  run?: CleanupRunner
  repository?: SlaidsRepository
}): Promise<CleanupOutcome> {
  const repository = input.repository ?? activeRepository
  const empty: CleanupOutcome = {
    presentationId: input.presentationId,
    deleted: [],
    keptInUse: [],
    notFound: [],
    freedBytes: 0,
    orphaned: 0,
  }
  if (input.assetIds.length === 0) return empty

  if (!(await input.save())) {
    throw new FileCleanupError('Presentasjonen er ikke lagret ennå. Ingen filer er slettet; prøv igjen om litt.')
  }

  const run = input.run ?? defaultCleanupRunner()
  let result: DeletedUnusedAssets
  try {
    result = await run({ presentationId: input.presentationId, assetIds: [...input.assetIds] })
  } catch (error) {
    if (error instanceof FileCleanupError && error.outcome === 'rejected') {
      throw new FileCleanupError(`${error.message} Ingen filer er slettet.`, 'rejected')
    }
    // Ingen lesning her: se `CleanupFailure`.
    throw new FileCleanupError(UNKNOWN_OUTCOME_MESSAGE, 'unknown')
  }
  for (const file of result.deleted) forgetCachedAsset(file.assetId)

  // Er noe tatt ut av det lagrede dokumentet – nå, eller av et tidligere forsøk
  // der svaret gikk tapt (`notFound`) – leses det inn og tas inn i editoren.
  // Lesningen flytter lagerets versjon, så den tas *alltid* inn: en ny versjon
  // under et gammelt editordokument ville latt neste lagring skrive over det
  // som er lagret. Ble ingenting endret, leses ingenting, og versjonen står.
  if (result.deleted.length > 0 || result.notFound.length > 0) {
    let stored: Presentation
    try {
      stored = await repository.loadPresentation(input.presentationId)
    } catch {
      throw new FileCleanupError(
        'Filene er slettet, men presentasjonen kunne ikke lastes inn på nytt. Last inn siden på nytt før du fortsetter.',
        'unknown',
      )
    }
    for (const id of result.notFound) forgetCachedAsset(id)
    input.adopt(stored)
  }
  return { ...result, orphaned: result.deleted.filter((file) => !file.fileRemoved).length }
}

/**
 * Serveren når presentasjonene ligger i Supabase, ellers lokalt – lokalt mot en
 * egen leser av den samme databasen (`detachedRepository`). Operasjonen leser og
 * lagrer selv, og gjorde den det gjennom editorens lager, ville lagerets minne om
 * hvilken versjon editoren bygger på, flyttet seg uten at editorens dokument
 * fulgte med. Slik er det også på serveren, som har sitt eget lager.
 */
export function defaultCleanupRunner(): CleanupRunner {
  return storageMode() === 'supabase' ? serverCleanupRunner() : localCleanupRunner(detachedRepository())
}

export function serverCleanupRunner(
  options: { accessToken?: () => Promise<string | null>; fetch?: typeof globalThis.fetch } = {},
): CleanupRunner {
  return async ({ presentationId, assetIds }) => {
    const token = await (options.accessToken ?? sessionAccessToken)()
    if (!token) throw new FileCleanupError('Du er ikke logget inn.')
    const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis)
    let response: Response
    try {
      response = await fetchImpl(FILE_CLEANUP_PATH, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ presentationId, assetIds }),
        signal: AbortSignal.timeout(CLEANUP_TIMEOUT_MS),
      })
    } catch {
      throw new FileCleanupError('Fikk ikke svar fra serveren.', 'unknown')
    }
    const envelope = (await response.json().catch(() => null)) as
      | { ok: true; data: DeletedUnusedAssets }
      | { ok: false; error?: { message?: string } }
      | null
    if (envelope && !envelope.ok && response.status >= 400 && response.status < 500) {
      // Et avslag: operasjonen sa nei før den lagret noe.
      throw new FileCleanupError(envelope.error?.message ?? 'Serveren kunne ikke slette filene.', 'rejected')
    }
    if (!response.ok || !envelope || !envelope.ok) {
      // En serverfeil eller et svar vi ikke kan lese, kan ha kommet etter lagringen.
      throw new FileCleanupError('Serveren svarte ikke som ventet.', 'unknown')
    }
    return envelope.data
  }
}

/**
 * Den samme operasjonen, kjørt i nettleseren mot det lokale lageret. Lastes
 * først når den trengs, så Agent Core ikke blir en del av editorens første
 * nedlasting.
 */
export function localCleanupRunner(repository: SlaidsRepository): CleanupRunner {
  return async ({ presentationId, assetIds }) => {
    // Kan ikke operasjonen hentes (typisk etter en ny utrulling, sak #261), er
    // ingenting gjort: det er et avslag, ikke et ukjent utfall.
    const { runOperation } = await loadAppModule(() => import('../agent/registry')).catch((error: unknown) => {
      throw new FileCleanupError(error instanceof Error ? error.message : String(error), 'rejected')
    })
    const result = await runOperation({ repository }, 'delete_unused_assets', { presentationId, assetIds })
    if (!result.ok) throw new FileCleanupError(result.error.message, 'rejected')
    return result.value as DeletedUnusedAssets
  }
}

/**
 * Hvor stor presentasjonen blir når disse filene er borte – regnet med samme
 * regel som biblioteket viser (`presentationByteSize`), på dokumentet slik
 * opprydningen ville etterlatt det.
 */
export function withoutFiles(presentation: Presentation, assetIds: readonly string[]): Presentation {
  return pruneAssets(presentation, assetIds).presentation
}
