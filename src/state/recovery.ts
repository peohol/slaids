/**
 * Hva en nødkopi (`persistence/recoveryCopy.ts`) betyr når presentasjonen åpnes.
 *
 * Kopien sammenlignes med det som faktisk er lagret, ikke med noe som er
 * husket: revisjonen er et sammendrag av selve dokumentet
 * (`domain/revision.ts`), den samme i Supabase og lokalt.
 *
 *  - **Allerede lagret:** kopien er det lagrede dokumentet. Lagringen gikk
 *    gjennom, men slettingen etterpå gjorde det ikke. Den slettes stille.
 *  - **Kan gjenopprettes:** kopien bygger på det som er lagret, og ingen har
 *    lagret noe siden. Den tilbys, og en gjenoppretting er en vanlig endring
 *    som autosave lagrer gjennom repositoryet, med versjonsvakten.
 *  - **Konflikt:** noen har lagret noe annet siden kopien ble tatt. Å legge den
 *    over ville overskrevet det i stillhet, så den behandles som en
 *    lagringskonflikt.
 */

import { migratePresentation } from '../domain/migrations'
import { presentationRevision } from '../domain/revision'
import type { Presentation } from '../domain/types'
import {
  deleteRecoveryCopy,
  liveRecoveryWriters,
  readRecoveryCopies,
  type RecoveryCopy,
} from '../persistence/recoveryCopy'

export interface RecoveryFinding {
  kind: 'restorable' | 'conflict'
  /** Den nyeste etterlatte kopien: den som tilbys. */
  copy: RecoveryCopy
  /**
   * Alle etterlatte kopier av presentasjonen, også `copy`. Valget brukeren tar,
   * gjelder dem alle: de eldre er erstattet av den nyeste.
   */
  copies: RecoveryCopy[]
}

/**
 * Kopier fra editorer som fortsatt er åpne i en annen fane, tas ikke med: den
 * editoren lagrer dem selv.
 */
export async function findRecoveryCopy(
  owner: string,
  stored: Presentation,
): Promise<RecoveryFinding | null> {
  const [found, live] = await Promise.all([readRecoveryCopies(owner, stored.id), liveRecoveryWriters()])
  const storedRevision = presentationRevision(stored)
  const copies: RecoveryCopy[] = []
  for (const each of found) {
    if (live.has(each.writer)) continue
    // Skrevet av en eldre versjon av appen, kanskje: i dagens format, som det
    // lagrede. En kopi i et nyere format enn denne appen kan lese, blir liggende
    // til en nyere app åpner den.
    const migrated = migratePresentation(each.document)
    if (!migrated.ok) continue
    const copy = { ...each, document: migrated.value }
    if (presentationRevision(copy.document) === storedRevision) {
      await deleteRecoveryCopy(copy)
      continue
    }
    copies.push(copy)
  }
  if (copies.length === 0) return null
  copies.sort((a, b) => b.writtenAt.localeCompare(a.writtenAt))
  const [copy] = copies
  return { kind: copy.baseRevision === storedRevision ? 'restorable' : 'conflict', copy, copies }
}
