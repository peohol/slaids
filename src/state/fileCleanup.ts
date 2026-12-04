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
 *     pekte på en slettet fil, ville vært en slide med et hull. Det gjelder
 *     også når svaret fra serveren går tapt: da er det lagrede dokumentet
 *     fasiten for om noe ble slettet.
 */

import { pruneAssets } from '../domain/commands'
import type { Presentation } from '../domain/types'
import type { DeletedUnusedAssets } from '../agent/operations/assets'
import { repository as activeRepository, storageMode } from '../persistence/activeRepository'
import type { SlaidsRepository } from '../persistence/repository'
import { FILE_CLEANUP_PATH } from '../routing'
import { sessionAccessToken } from '../supabase/client'
import { forgetCachedAsset } from './assets'

export type { DeletedUnusedAssets }

/** Kjører opprydningen der lageret er: på serveren eller lokalt. */
export type CleanupRunner = (input: { presentationId: string; assetIds: string[] }) => Promise<DeletedUnusedAssets>

export interface CleanupOutcome extends DeletedUnusedAssets {
  /** Filer som ble tatt ut av dekket, men der bytene ikke kunne slettes. */
  orphaned: number
}

export class FileCleanupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FileCleanupError'
  }
}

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
    // Uten svar vet vi ikke om serveren rakk å lagre. Det lagrede dokumentet
    // avgjør: er filer borte der, tar editoren det inn, ellers er ingenting gjort.
    const removed = await reconcile(input, repository).catch(() => null)
    throw new FileCleanupError(unknownOutcomeMessage(error, removed))
  }
  for (const file of result.deleted) forgetCachedAsset(file.assetId)

  // `notFound` betyr at filene allerede er borte fra det lagrede dokumentet,
  // for eksempel etter et forsøk der svaret gikk tapt. Editoren må da også få
  // det lagrede dokumentet, ellers står den igjen med en utdatert versjon.
  if (result.deleted.length > 0 || result.notFound.length > 0) {
    try {
      await reconcile(input, repository)
    } catch {
      throw new FileCleanupError(
        'Filene er slettet, men presentasjonen kunne ikke lastes inn på nytt. Last inn siden på nytt før du fortsetter.',
      )
    }
  }
  return { ...result, orphaned: result.deleted.filter((file) => !file.fileRemoved).length }
}

/**
 * Leser det lagrede dokumentet og tar det inn i editoren hvis noen av de
 * forespurte filene er borte fra det. Svarer med hvor mange som er borte.
 */
async function reconcile(
  input: { presentationId: string; assetIds: readonly string[]; adopt: (presentation: Presentation) => void },
  repository: SlaidsRepository,
): Promise<number> {
  const stored = await repository.loadPresentation(input.presentationId)
  const kept = new Set(stored.assets.map((file) => file.id))
  const removed = input.assetIds.filter((id) => !kept.has(id))
  for (const id of removed) forgetCachedAsset(id)
  if (removed.length > 0) input.adopt(stored)
  return removed.length
}

function unknownOutcomeMessage(error: unknown, removed: number | null): string {
  const reason = error instanceof FileCleanupError ? error.message : 'Opprydningen ble avbrutt.'
  if (removed === null) return `${reason} Last inn siden på nytt før du fortsetter, så du ser hva som er lagret.`
  if (removed === 0) return `${reason} Ingen filer er slettet.`
  return `${reason} ${removed} ${removed === 1 ? 'fil' : 'filer'} ble likevel slettet, og oversikten viser nå det som er lagret.`
}

/** Serveren når presentasjonene ligger i Supabase, ellers lokalt. */
export function defaultCleanupRunner(): CleanupRunner {
  return storageMode() === 'supabase' ? serverCleanupRunner() : localCleanupRunner(activeRepository)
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
      throw new FileCleanupError('Fikk ikke svar fra serveren.')
    }
    const envelope = (await response.json().catch(() => null)) as
      | { ok: true; data: DeletedUnusedAssets }
      | { ok: false; error?: { message?: string } }
      | null
    if (!response.ok || !envelope || !envelope.ok) {
      const message = envelope && !envelope.ok ? envelope.error?.message : undefined
      throw new FileCleanupError(message ?? 'Serveren kunne ikke slette filene.')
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
    const { runOperation } = await import('../agent/registry')
    const result = await runOperation({ repository }, 'delete_unused_assets', { presentationId, assetIds })
    if (!result.ok) throw new FileCleanupError(result.error.message)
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
