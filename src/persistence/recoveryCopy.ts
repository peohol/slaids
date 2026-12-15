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
  /**
   * Hvilken editor (autosave-kontroller) som skrev kopien. Hver editor har sin
   * egen kopi, så to faner med samme presentasjon åpen aldri skriver over eller
   * sletter hverandres ulagrede endringer.
   */
  writer: string
  /** Det ventende snapshotet slik det var da det skulle lagres. */
  document: Presentation
  /** Revisjonen (`presentationRevision`) til det lagrede dokumentet endringene bygger på. */
  baseRevision: string
  /** Når kopien ble skrevet, ISO 8601. */
  writtenAt: string
}

/** Det som identifiserer én kopi. */
export type RecoveryCopyKey = Pick<RecoveryCopy, 'owner' | 'presentationId' | 'writer'>

class RecoveryDatabase extends Dexie {
  copies!: Table<RecoveryCopy, [string, string, string]>

  constructor() {
    super('slaids-recovery')
    this.version(1).stores({
      copies: '[owner+presentationId+writer], owner, [owner+presentationId]',
    })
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

/**
 * Brukere som har logget ut i denne fanen. En skriving som fortsatt står i kø
 * hos en editor som er på vei ned, skal ikke legge en kopi tilbake etter at
 * utloggingen har slettet dem. Oppheves når brukeren logger inn igjen.
 */
const signedOut = new Set<string>()

/** Skriv (eller erstatt) denne editorens kopi. Svarer om den ble skrevet. */
export function writeRecoveryCopy(copy: RecoveryCopy): Promise<boolean> {
  if (signedOut.has(copy.owner)) return Promise.resolve(false)
  return attempt(async (db) => {
    // Rent JSON, som repositoryet skriver: ingen levende objekter eller `undefined`.
    const document = JSON.parse(JSON.stringify(copy.document)) as Presentation
    await db.copies.put({ ...copy, document })
    return true
  }, false)
}

/** Alle kopiene brukeren har av presentasjonen, fra alle editorer. */
export function readRecoveryCopies(owner: string, presentationId: string): Promise<RecoveryCopy[]> {
  return attempt(
    (db) => db.copies.where('[owner+presentationId]').equals([owner, presentationId]).toArray(),
    [],
  )
}

export function deleteRecoveryCopy(key: RecoveryCopyKey): Promise<void> {
  return attempt((db) => db.copies.delete([key.owner, key.presentationId, key.writer]), undefined)
}

/** Hvor lenge en kopi tas vare på. Arbeid som ikke er hentet på en måned, er glemt. */
export const RECOVERY_COPY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

/**
 * Rydd når `owner` begynner å bruke nettleseren: slett alle kopier som
 * tilhører andre (en annen persons ulagrede arbeid skal ikke bli liggende hos
 * den som nå bruker den), og alle som er eldre enn `RECOVERY_COPY_MAX_AGE_MS`
 * (for eksempel av en presentasjon som er slettet, og derfor aldri åpnes igjen).
 */
export function tidyRecoveryCopies(owner: string, now = Date.now()): Promise<void> {
  signedOut.delete(owner)
  const oldest = new Date(now - RECOVERY_COPY_MAX_AGE_MS).toISOString()
  return attempt(async (db) => {
    await db.copies.filter((copy) => copy.owner !== owner || copy.writtenAt < oldest).delete()
  }, undefined)
}

/**
 * Brukeren logger selv ut i denne fanen og forkaster det som ikke er lagret:
 * slett kopiene til brukeren, unntatt dem en editor i en annen fane fortsatt lever
 * med (de er den fanens ulagrede arbeid, og den lagrer dem selv).
 */
export function deleteRecoveryCopiesOnSignOut(owner: string): Promise<void> {
  signedOut.add(owner)
  // Fanens editorer nå, før de avmonteres og slipper låsene sine: låsene som
  // leses nedenfor, kan ennå vise dem som levende.
  const mine = new Set(tabWriters)
  return attempt(async (db) => {
    const live = await liveRecoveryWriters()
    await db.copies
      .where('owner')
      .equals(owner)
      .filter((copy) => mine.has(copy.writer) || !live.has(copy.writer))
      .delete()
  }, undefined)
}

/*
 * Hvilke editorer som lever.
 *
 * En kopi fra en editor som fortsatt er åpen (i en annen fane), er ikke
 * etterlatt: den editoren lagrer selv, og vil få konfliktvalget om noen kommer
 * før den. Hver editor holder derfor en Web Lock så lenge den lever. Nettleseren
 * slipper låsen når fanen lukkes eller krasjer, så en kopi uten lås er en kopi
 * ingen lenger tar vare på.
 */

const LOCK_PREFIX = 'slaids-recovery-writer:'

/** Editorene i denne fanen. Låsene deres ser ellers ut som andre fanes. */
const tabWriters = new Set<string>()

function locks(): LockManager | null {
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null
}

/** En ny, unik identitet for en editor. */
export function newRecoveryWriter(): string {
  return crypto.randomUUID()
}

/** Hold låsen for `writer` til funksjonen som returneres, kalles. */
export function holdRecoveryWriter(writer: string): () => void {
  tabWriters.add(writer)
  const manager = locks()
  if (!manager) return () => void tabWriters.delete(writer)
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  void manager.request(LOCK_PREFIX + writer, () => held).catch(() => undefined)
  return () => {
    tabWriters.delete(writer)
    release()
  }
}

/** Editorene som lever nå, i alle faner. Tomt der nettleseren ikke har låser. */
export async function liveRecoveryWriters(): Promise<Set<string>> {
  const manager = locks()
  if (!manager) return new Set()
  try {
    const { held = [] } = await manager.query()
    return new Set(
      held
        .map((lock) => lock.name ?? '')
        .filter((name) => name.startsWith(LOCK_PREFIX))
        .map((name) => name.slice(LOCK_PREFIX.length)),
    )
  } catch {
    return new Set()
  }
}

/** Test seam: begynn med en tom database. */
export async function resetRecoveryCopies(): Promise<void> {
  signedOut.clear()
  await attempt((db) => db.copies.clear(), undefined)
}
