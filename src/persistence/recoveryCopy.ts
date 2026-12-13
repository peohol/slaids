/**
 * Nødkopien av endringer som ennå ikke er lagret.
 *
 * Autosave holder det ventende snapshotet i minnet til lagringen har gått
 * gjennom. Krasjer fanen, lukkes den under et nettbrudd, eller avmonteres
 * editoren av en annen grunn før det skjer, ville endringene vært borte. Derfor
 * skriver autosave-kontrolleren (`state/autosave.ts`) – og bare den – en kopi
 * av snapshotet hit før hvert lagringsforsøk, og sletter den når lagringen har
 * gått gjennom.
 *
 * Dette er ingen ny lagringsvei. Presentasjoner lagres fortsatt bare gjennom
 * repositoryet, med versjonsvakten. Kopien leses bare når en presentasjon
 * åpnes: Bygger den på det som er lagret (`baseRevision` er revisjonen til det
 * lagrede dokumentet), tilbys den gjenopprettet, og gjenopprettingen er en
 * vanlig endring som autosave lagrer. Bygger den på noe annet, har noen lagret
 * i mellomtiden, og kopien behandles som en konflikt.
 *
 * IndexedDB, aldri `localStorage` (AGENTS.md), og en egen database: den finnes
 * også i Supabase-modus, der den lokale Dexie-basen ellers ikke brukes, og
 * kopien skal ikke kunne forveksles med en lagret presentasjon.
 *
 * Alt her er beste innsats. Mangler IndexedDB (privat modus i enkelte
 * nettlesere, Node), eller feiler en skriving, går lagringen videre som før:
 * nødkopien er et sikkerhetsnett, ikke en forutsetning.
 */

import Dexie, { type Table } from 'dexie'
import type { Presentation } from '../domain/types'

/** Eieren i lokal modus, der det ikke finnes brukere. */
export const LOCAL_RECOVERY_OWNER = 'local'

/** Hvem en nødkopi tilhører: innlogget bruker, eller lokal modus. */
export function recoveryOwner(userId: string | null): string {
  return userId ?? LOCAL_RECOVERY_OWNER
}

export interface RecoveryCopy {
  owner: string
  presentationId: string
  /** Det ventende snapshotet slik det var da det skulle lagres. */
  document: Presentation
  /** Revisjonen (`presentationRevision`) til det lagrede dokumentet endringene bygger på. */
  baseRevision: string
  /** Når kopien ble skrevet, ISO 8601. */
  writtenAt: string
}

class RecoveryDatabase extends Dexie {
  copies!: Table<RecoveryCopy, [string, string]>

  constructor() {
    super('slaids-recovery')
    this.version(1).stores({ copies: '[owner+presentationId], owner' })
  }
}

let database: RecoveryDatabase | null | undefined

/** Opprettes først når den trengs, og bare der IndexedDB finnes. */
function recoveryDb(): RecoveryDatabase | null {
  if (database === undefined) {
    database = typeof indexedDB === 'undefined' ? null : new RecoveryDatabase()
  }
  return database
}

async function attempt<T>(work: (db: RecoveryDatabase) => Promise<T>, fallback: T): Promise<T> {
  const db = recoveryDb()
  if (!db) return fallback
  try {
    return await work(db)
  } catch {
    return fallback
  }
}

/** Skriv (eller erstatt) kopien for presentasjonen. Svarer om den ble skrevet. */
export function writeRecoveryCopy(copy: RecoveryCopy): Promise<boolean> {
  return attempt(async (db) => {
    // Rent JSON, som repositoryet skriver: ingen levende objekter eller `undefined`.
    const document = JSON.parse(JSON.stringify(copy.document)) as Presentation
    await db.copies.put({ ...copy, document })
    return true
  }, false)
}

export function readRecoveryCopy(owner: string, presentationId: string): Promise<RecoveryCopy | null> {
  return attempt(async (db) => (await db.copies.get([owner, presentationId])) ?? null, null)
}

export function deleteRecoveryCopy(owner: string, presentationId: string): Promise<void> {
  return attempt((db) => db.copies.delete([owner, presentationId]), undefined)
}

/**
 * Slett alle kopier som tilhører andre enn `owner`.
 *
 * Kalles når en bruker logger inn: en annen persons ulagrede arbeid skal ikke
 * bli liggende i nettleseren til den som nå bruker den.
 */
export function deleteRecoveryCopiesNotOwnedBy(owner: string): Promise<void> {
  return attempt(async (db) => {
    await db.copies.where('owner').notEqual(owner).delete()
  }, undefined)
}

/** Test seam: begynn med en tom database. */
export async function resetRecoveryCopies(): Promise<void> {
  await attempt((db) => db.copies.clear(), undefined)
}
