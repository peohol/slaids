/**
 * Opening, closing and giving up on the deck's image deposit.
 *
 * The three writes a deposit ever needs, and the rule they share: a deck is put
 * into `pending` when it is waiting for pictures, and `completed` ends that
 * round. A finished deck behaves like any other deck afterwards — no numbers on
 * its panels, no dialog on opening it, nothing to reset.
 *
 * `completed` used to be final in the strong sense: nothing could put a deck
 * back into `pending`. That turned out to describe one deck's life rather than
 * a deck's, because a deck can order pictures again — rewrite a motif or the
 * shared image context and the plan asks for pictures the deck does not have.
 * So a completed round reopens when, and only when, the deck is waiting for
 * pictures again; see `awaitsPictures`. `abandoned` is still final in the
 * strong sense, because it is somebody's answer rather than a state of the
 * deck.
 *
 * Where the numbering comes from is not decided here. It is `resolveImagePlan`'s
 * deck-order numbering, the same one that heads each section of the brief.
 */

import {
  depositIsOpen,
  depositSlots,
  restampDepositNumbers,
  withoutDepositNumbers,
  type DepositSlot,
  type ImageDeposit,
} from '../imageDeposit'
import { imageIsAwaited, imageZoneKey, resolveImagePlan } from '../imagePlan'
import { touch } from '../presentation'
import { err, ok, type Result } from '../result'
import type { Presentation } from '../types'
import { setImageAsset } from './content'
import type { StructuralOptions } from './types'

/**
 * Stamp the deck's planned picture zones with the numbers the brief uses.
 *
 * Pure and idempotent: a deck already stamped comes back identical, so the
 * caller decides whether anything happened. Nummereringen er dekkets rekkefølge,
 * og dekket fortsetter å flytte på seg etter at planen er skrevet. Derfor kjøres
 * den samlet når planen skrives og når briefen åpnes (`syncImageDeposit`), i
 * stedet for i hver kommando som kan flytte en slide.
 *
 * Four outcomes, and the first two are about what «final» is allowed to mean:
 *
 *  - a deck whose deposit was **abandoned** is left exactly as it is. Somebody
 *    said no to the automatic flow, and nothing here overrules that;
 *  - a deck whose deposit **completed** is left alone too — *unless the deck has
 *    since ordered pictures it does not have*. That exception exists because
 *    the alternative turned out to be a dead end: rewrite a motif or the shared
 *    image context on a finished deck, and the plan asks for new pictures that
 *    no deposit would ever accept. The old rule read «nothing can put it back
 *    into pending», and what it protected against was a *finished* deck
 *    reopening for no reason — not a deck that genuinely has new pictures
 *    coming. `awaitsPictures` is that difference, asked of the deck rather than
 *    assumed;
 *  - a deck that **awaits no pictures** loses its deposit and every number on
 *    its panels — there is nothing to deposit;
 *  - ellers får sonene som venter på et bilde, bildets eget nummer i planen, og
 *    deponeringen er `pending`. Bilder som er på plass, er ikke med.
 */
export function openImageDeposit(presentation: Presentation): Presentation {
  const current = presentation.imageDeposit
  if (current?.status === 'abandoned') return presentation
  if (current?.status === 'completed' && !awaitsPictures(presentation)) return presentation

  const numbers = new Map(
    resolveImagePlan(presentation).filter(imageIsAwaited).map((image) => [
      imageZoneKey(image.slideId, image.nodeId),
      image.number,
    ]),
  )
  const stamped = restampDepositNumbers(
    presentation,
    (slideId, nodeId) => numbers.get(imageZoneKey(slideId, nodeId)) ?? null,
  )

  const deposit: ImageDeposit | undefined =
    numbers.size === 0 ? undefined : { status: 'pending', expectedCount: numbers.size }
  return withDeposit(stamped, deposit)
}

/** `openImageDeposit` som en endring av dokumentet: tidsstemplet når noe er endret. */
export function syncImageDeposit(presentation: Presentation): Presentation {
  const synced = openImageDeposit(presentation)
  return synced === presentation ? presentation : touch(synced)
}

/**
 * Give up on the automatic deposit, for good.
 *
 * What the numbered zones become is nothing at all: they are already ordinary
 * picture zones, and the only thing removed is the internal number that made
 * them part of a set. So the deck keeps every zone, every caption and every
 * file it had, and simply stops offering to fill them in one go.
 *
 * Refused on a deck that has no deposit to abandon, and on one already closed:
 * both would be a caller asking for something that has already happened, and a
 * silent success there would hide a bug rather than a no-op.
 */
export function abandonImageDeposit(presentation: Presentation): Result<Presentation> {
  const deposit = presentation.imageDeposit
  if (!deposit || deposit.status !== 'pending') {
    return err('INVALID_ARGUMENT', 'Presentasjonen venter ikke på bilder.')
  }
  const stripped = withoutDepositNumbers(presentation)
  return ok(
    touch(withDeposit(stripped, { status: 'abandoned', expectedCount: deposit.expectedCount })),
  )
}

/**
 * Dokumentet etter at bildet i én sone er satt inn for seg: nummeret er levert.
 *
 * Uten dette ville deponeringen fortsatt bedt om bildet, og skrevet over det
 * som nettopp ble satt inn. Var det det siste, er deponeringen ferdig.
 *
 * Plassen leses av `before`, fordi nummeret forsvinner med det gamle bildet når
 * hele innholdet i sonen byttes. Er bildet fortsatt merket for utskifting, for
 * eksempel fordi den samme filen ble satt inn igjen, beholdes plassen.
 */
export function withoutDepositSlot(
  before: Presentation,
  presentation: Presentation,
  zone: { slideId: string; nodeId: string },
): Presentation {
  const deposit = presentation.imageDeposit
  const inZone = (slot: DepositSlot) => slot.slideId === zone.slideId && slot.nodeId === zone.nodeId
  const slots = depositSlots(presentation)
  if (deposit?.status !== 'pending' || !depositSlots(before).some(inZone)) return presentation
  if (slots.some((slot) => inZone(slot) && !slot.filled)) return presentation
  const numbers = new Map(slots.map((slot) => [imageZoneKey(slot.slideId, slot.nodeId), slot.index]))
  numbers.delete(imageZoneKey(zone.slideId, zone.nodeId))
  return withDeposit(
    restampDepositNumbers(presentation, (slideId, nodeId) => numbers.get(imageZoneKey(slideId, nodeId)) ?? null),
    numbers.size === 0
      ? { ...deposit, status: 'completed' }
      : { ...deposit, expectedCount: Math.max(0, deposit.expectedCount - 1) },
  )
}

/** One file, and the number it was made for. */
export interface DepositPlacement {
  index: number
  assetId: string
}

/**
 * Put the deposited files in their zones and close the deposit.
 *
 * One call for the whole set, deliberately: a deposit that landed halfway is
 * the state this workflow exists to prevent, and the way to not have it is to
 * refuse before the first write rather than to unwind after the third. So the
 * placements are checked against the deck's own numbered zones first — each
 * number once — and only then does anything move.
 *
 * Each file lands through `setImageAsset`, the same command the upload dialog
 * uses, so the fit guard is asked in exactly the way it is for a picture chosen
 * by hand.
 */
export function completeImageDeposit(
  presentation: Presentation,
  placements: readonly DepositPlacement[],
  options: StructuralOptions = {},
): Result<Presentation> {
  if (!depositIsOpen(presentation)) {
    return err(
      'INVALID_ARGUMENT',
      'Presentasjonen venter ikke lenger på bilder, så de kan ikke settes inn samlet.',
    )
  }
  const slots = depositSlots(presentation)
  const byIndex = new Map(placements.map((placement) => [placement.index, placement.assetId]))
  if (byIndex.size !== placements.length) {
    return err('INVALID_ARGUMENT', 'To filer er levert for det samme bildenummeret.')
  }
  if (byIndex.size !== slots.length || slots.some((slot) => !byIndex.has(slot.index))) {
    return err(
      'INVALID_ARGUMENT',
      `Deponeringen må inneholde nøyaktig ett bilde for hvert av numrene ${slots.map((slot) => slot.index).join(', ')}.`,
    )
  }

  let current = presentation
  for (const slot of slots) {
    const written = setImageAsset(current, {
      slideId: slot.slideId,
      nodeId: slot.nodeId,
      assetId: byIndex.get(slot.index) as string,
      ...options,
    })
    if (!written.ok) return written
    current = written.value
  }

  const stripped = withoutDepositNumbers(current)
  return ok(touch(withDeposit(stripped, { status: 'completed', expectedCount: slots.length })))
}

/**
 * Whether the deck is waiting for pictures it does not have.
 *
 * A planned zone with no file in it, and nothing cleverer than that. It exists
 * because a *finished* deck can order pictures again: rewrite a motif or add a
 * picture zone, and the plan asks for a file no deposit would otherwise accept.
 * The old rule read «nothing can put a completed deposit back into pending»,
 * and what it protected against was a finished deck reopening for no reason —
 * not a deck that genuinely has new pictures coming.
 */
function awaitsPictures(presentation: Presentation): boolean {
  return resolveImagePlan(presentation).some(imageIsAwaited)
}

/** The document with a deposit, or with none. Absent means «never had one». */
function withDeposit(presentation: Presentation, deposit: ImageDeposit | undefined): Presentation {
  const current = presentation.imageDeposit
  if (!deposit) {
    if (!current) return presentation
    const { imageDeposit: _dropped, ...rest } = presentation
    return rest as Presentation
  }
  if (current && current.status === deposit.status && current.expectedCount === deposit.expectedCount) {
    return presentation
  }
  return { ...presentation, imageDeposit: deposit }
}
