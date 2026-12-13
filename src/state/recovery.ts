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
import { deleteRecoveryCopy, readRecoveryCopy, type RecoveryCopy } from '../persistence/recoveryCopy'

export type RecoveryFinding =
  | { kind: 'restorable'; copy: RecoveryCopy }
  | { kind: 'conflict'; copy: RecoveryCopy }

export async function findRecoveryCopy(
  owner: string,
  stored: Presentation,
): Promise<RecoveryFinding | null> {
  const found = await readRecoveryCopy(owner, stored.id)
  if (!found) return null
  // Skrevet av en eldre versjon av appen, kanskje: i dagens format, som det
  // lagrede. En kopi i et nyere format enn denne appen kan lese, blir liggende
  // til en nyere app åpner den.
  const migrated = migratePresentation(found.document)
  if (!migrated.ok) return null
  const copy = { ...found, document: migrated.value }
  const storedRevision = presentationRevision(stored)
  if (presentationRevision(copy.document) === storedRevision) {
    await deleteRecoveryCopy(owner, stored.id)
    return null
  }
  return { kind: copy.baseRevision === storedRevision ? 'restorable' : 'conflict', copy }
}
