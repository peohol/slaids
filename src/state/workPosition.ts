/**
 * Arbeidsposisjonen (`domain/workPosition.ts`) mellom editoren og lageret.
 *
 * Appen leser den én gang når den starter, og skriver den når brukeren åpner
 * eller lukker en presentasjon eller bytter slide (`IMPLEMENTATION_PLAN.md`
 * § 21, «Arbeidsposisjon»). Begge veier er beste innsats: en posisjon som ikke
 * kunne leses, gir biblioteket, og en som ikke kunne lagres, koster bare at
 * neste start begynner et annet sted. Ingen av dem skal stå i veien for arbeidet
 * eller gi feilmeldinger.
 */

import {
  LIBRARY_POSITION,
  sameWorkPosition,
  type WorkPosition,
} from '../domain/workPosition'
import type { SlaidsRepository } from '../persistence/repository'

type PositionStore = Pick<SlaidsRepository, 'loadWorkPosition' | 'saveWorkPosition'>

/**
 * Hvor lenge oppstarten venter på posisjonen. Et svar som ikke er kommet da,
 * gir biblioteket: en hengende forbindelse skal ikke holde appen på «Laster …».
 */
export const WORK_POSITION_TIMEOUT_MS = 2500

/** Hvor appen skal starte for denne brukeren. Biblioteket når ingenting kan leses i tide. */
export async function readWorkPosition(
  store: PositionStore,
  owner: string | null,
  timeoutMs = WORK_POSITION_TIMEOUT_MS,
): Promise<WorkPosition> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs)
  })
  try {
    return (await Promise.race([store.loadWorkPosition(owner), timedOut])) ?? LIBRARY_POSITION
  } catch {
    return LIBRARY_POSITION
  } finally {
    clearTimeout(timer)
  }
}

export interface WorkPositionWriter {
  /** Den nyeste posisjonen. Samme posisjon to ganger skrives ikke på nytt. */
  remember(position: WorkPosition): void
  /** Glem det som venter (brukeren er borte). Det som allerede er sendt, fullføres. */
  cancel(): void
}

/**
 * Skriver posisjonene for én bruker, slått sammen: høyst én skriving om
 * gangen, og mens den pågår, venter bare den nyeste posisjonen. Rask blaing
 * gjennom slidene blir dermed noen få skrivinger, ikke én per slide, og den
 * siste posisjonen er alltid den som blir stående.
 */
export function startWorkPositionWriter(store: PositionStore, owner: string | null): WorkPositionWriter {
  let requested: WorkPosition | null = null
  let pending: WorkPosition | null = null
  let writing = false

  const drain = async (): Promise<void> => {
    writing = true
    while (pending) {
      const next = pending
      pending = null
      try {
        await store.saveWorkPosition(owner, next)
      } catch {
        // Beste innsats; se modulkommentaren.
      }
    }
    writing = false
  }

  return {
    remember(position) {
      if (sameWorkPosition(position, requested)) return
      requested = position
      pending = position
      if (!writing) void drain()
    },
    cancel() {
      pending = null
      requested = null
    },
  }
}
