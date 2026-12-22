/**
 * Hvor publikum er i en presentasjon: hvilken side, og hvilket av sidens
 * nøkkelbilder (§ 24.2 G).
 *
 * `step` er indeksen til nøkkelbildet. En side uten nøkkelbilder har bare
 * indeks `0`. Hva et nøkkelbilde viser, regnes ut av sliden og indeksen alene,
 * så markøren er alt som trengs for å tegne riktig – aldri hvilke animasjoner
 * som har vært spilt. Eldre presentasjonstrinn leses som nøkkelbilder
 * (`slideKeyframes`): trinn `k` er nøkkelbildet med indeks `k`.
 *
 * All navigasjon går gjennom `navigate`: én kommando gir én ny markør,
 * umiddelbart, og en beskrivelse av bevegelsen (`motion`) som sideovergangen
 * og trinnanimasjonen leser. Ingenting venter på at en animasjon blir ferdig,
 * så raske, gjentatte trykk kan ikke etterlate avspilleren i en
 * mellomtilstand; den som tegner, avbryter en pågående animasjon når markøren
 * flytter seg videre.
 */

import type { DeckPage } from '../../domain/pages'
import { slideKeyframes } from '../../domain/keyframes/pose'

export interface PresentationCursor {
  /** Sidens plass i `deckPages`. */
  page: number
  /** Indeksen til nøkkelbildet; `0` er det første. */
  step: number
}

/**
 * Kommandoene avspilleren gir. Piltaster, PageDown/PageUp, mellomrom, klikk,
 * sveip og knappene er `next`/`prev`; Home og End er `first`/`last`; et hopp
 * til en bestemt side (`startIndex`) er `{ goto }`, og til et bestemt
 * nøkkelbilde på den `{ goto, step }`.
 */
export type NavigationCommand = 'next' | 'prev' | 'first' | 'last' | { goto: number; step?: number }

/**
 * Hva som skjedde. `step` er et nytt nøkkelbilde på samme side, `page` et
 * sidebytte. `adjacent` sier om byttet var et steg til nabosiden med «neste»
 * eller «forrige»: bare da spilles en overgang. Home, End og direkte hopp er
 * alltid momentane, også når målet tilfeldigvis er nabosiden (§ 24.1 B).
 */
export type CursorMotion =
  | { kind: 'none' }
  | { kind: 'step'; page: number; from: number; to: number }
  | { kind: 'page'; from: number; to: number; direction: 1 | -1; adjacent: boolean }

export interface Navigation {
  cursor: PresentationCursor
  motion: CursorMotion
}

export const NO_MOTION: CursorMotion = Object.freeze({ kind: 'none' })

/**
 * Antall nøkkelbilder etter det første på en side, altså den siste indeksen.
 * Bare forfattede slides har nøkkelbilder; referansesidene og QR-siden har ingen.
 */
export function pageStepCount(page: DeckPage | undefined): number {
  return page?.kind === 'authored-slide' ? Math.max(0, slideKeyframes(page.slide).length - 1) : 0
}

function lastPageOf(pages: readonly DeckPage[]): number {
  return Math.max(0, pages.length - 1)
}

function pageIndex(value: number, pages: readonly DeckPage[]): number {
  return Math.min(Math.max(0, Math.trunc(value) || 0), lastPageOf(pages))
}

/** Markøren på siden `page` i det første nøkkelbildet, innenfor dekket. */
export function cursorAt(page: number, pages: readonly DeckPage[]): PresentationCursor {
  return { page: pageIndex(page, pages), step: 0 }
}

/**
 * Markøren gjort gyldig for dekket slik det er nå.
 *
 * Sidelisten kan endre seg under publikum: referansesidene regnes ut på nytt,
 * QR-siden forsvinner når delingen slås av, og en slide kan miste
 * nøkkelbilder. En markør forbi slutten havner på siste side, og et nøkkelbilde
 * forbi sidens siste blir sidens siste. En gyldig markør gis tilbake som den er.
 */
export function clampCursor(cursor: PresentationCursor, pages: readonly DeckPage[]): PresentationCursor {
  const page = pageIndex(cursor.page, pages)
  const step = Math.min(Math.max(0, Math.trunc(cursor.step) || 0), pageStepCount(pages[page]))
  return page === cursor.page && step === cursor.step ? cursor : { page, step }
}

function target(at: PresentationCursor, command: NavigationCommand, pages: readonly DeckPage[]): PresentationCursor {
  const last = lastPageOf(pages)
  if (command === 'next') {
    // Neste nøkkelbilde på siden, ellers neste side i sitt første.
    if (at.step < pageStepCount(pages[at.page])) return { page: at.page, step: at.step + 1 }
    return at.page < last ? { page: at.page + 1, step: 0 } : at
  }
  if (command === 'prev') {
    // Forrige nøkkelbilde, ellers forrige side slik publikum forlot den: i sitt siste.
    if (at.step > 0) return { page: at.page, step: at.step - 1 }
    return at.page > 0 ? { page: at.page - 1, step: pageStepCount(pages[at.page - 1]) } : at
  }
  if (command === 'first') return { page: 0, step: 0 }
  // End er slutten av presentasjonen: siste side, med alt den skal vise.
  if (command === 'last') return { page: last, step: pageStepCount(pages[last]) }
  return clampCursor({ page: command.goto, step: command.step ?? 0 }, pages)
}

/**
 * Én kommando, én ny markør og bevegelsen dit.
 *
 * Markøren gjøres først gyldig for dekket slik det er nå, så en kommando
 * aldri regnes fra en side eller et nøkkelbilde som ikke finnes lenger.
 */
export function navigate(
  cursor: PresentationCursor,
  command: NavigationCommand,
  pages: readonly DeckPage[],
): Navigation {
  const at = clampCursor(cursor, pages)
  const next = target(at, command, pages)
  if (next.page === at.page && next.step === at.step) return { cursor: at, motion: NO_MOTION }
  if (next.page === at.page)
    return { cursor: next, motion: { kind: 'step', page: at.page, from: at.step, to: next.step } }
  return {
    cursor: next,
    motion: {
      kind: 'page',
      from: at.page,
      to: next.page,
      direction: next.page > at.page ? 1 : -1,
      adjacent: command === 'next' || command === 'prev',
    },
  }
}

/** Om «neste» gjør noe herfra. Knappen er deaktivert ellers. */
export function canAdvance(cursor: PresentationCursor, pages: readonly DeckPage[]): boolean {
  return navigate(cursor, 'next', pages).motion.kind !== 'none'
}

/** Om «forrige» gjør noe herfra. */
export function canRetreat(cursor: PresentationCursor, pages: readonly DeckPage[]): boolean {
  return navigate(cursor, 'prev', pages).motion.kind !== 'none'
}
