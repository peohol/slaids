/**
 * Hvilken egen gradient i biblioteket et fyll kom fra (§ 14.1), så endringer
 * kan lagres tilbake i den – og bare i den.
 *
 * Lik verdi er ikke bevis på opphav: B fra kontekstmenyen, snudd i editoren,
 * kan bli nøyaktig lik A uten å ha kommet fra A, og to gradienter i
 * biblioteket kan ha samme definisjon. Opphavet bygger derfor bare på det
 * velgeren selv vet:
 *
 * - det den selv har sendt fra gradienten (et valg fra biblioteket, en
 *   endring i editoren av et fyll som alt hadde opphavet, en lagring i det), og
 * - fyllene i dokumentet som det har gitt – det samme objektet, ikke bare den
 *   samme verdien. Et angre eller gjør om legger tilbake nettopp det objektet
 *   som var der, så en tur fram og tilbake i historikken kjennes igjen; en
 *   endring lager alltid et nytt.
 *
 * Alt annet – kontekstmenyen, en annen velger, et objekt den ikke har sett –
 * gjør at fyllet ikke har opphavet. Kan det ikke fastslås, tilbys ingen
 * overskriving.
 */

import { sameFill, type Fill } from '../../../domain/fill'

export interface FillOrigin {
  /** Gradienten i biblioteket. */
  id: string
  /** Fyllene i dokumentet som har kommet fra den, slik de ble sett der (samme objekt), eldste først. */
  seen: Fill[]
  /** Det velgeren nettopp har sendt fra den, og som ennå ikke er sett i dokumentet. */
  sent: Fill | null
  /** Om fyllet som gjelder nå, kom fra den. */
  current: boolean
}

/** Hvor mange fyll som huskes, for å kjenne igjen et angre. */
const SEEN_MEMORY = 200

function withSeen(origin: FillOrigin, fill: Fill): FillOrigin {
  const seen = origin.seen.includes(fill) ? origin.seen : [...origin.seen.slice(1 - SEEN_MEMORY), fill]
  return { ...origin, seen, sent: null, current: true }
}

/**
 * Et valg fra – eller en lagring i – biblioteket: `sent` er det gradienten
 * ga. Er fyllet som gjelder (`now`) alt det samme, er det fyllet nå fra den.
 */
export function originOf(id: string, sent: Fill, now: Fill | null): FillOrigin {
  const origin: FillOrigin = { id, seen: [], sent, current: false }
  return now !== null && sameFill(now, sent) ? withSeen(origin, now) : origin
}

/** En endring i editoren til `to`: opphavet følger med bare når fyllet som ble endret, kom fra det. */
export function afterEdit(origin: FillOrigin | null, to: Fill): FillOrigin | null {
  return origin?.current ? { ...origin, sent: to } : origin
}

/**
 * Fyllet i dokumentet er byttet ut med `fill` (et annet objekt). Det kom fra
 * opphavet bare når det er det velgeren nettopp sendte, eller et av fyllene
 * opphavet har gitt, lagt tilbake av angre eller gjør om.
 */
export function observed(origin: FillOrigin | null, fill: Fill | null): FillOrigin | null {
  if (!origin) return null
  if (fill !== null && origin.sent !== null && sameFill(fill, origin.sent)) return withSeen(origin, fill)
  if (fill !== null && origin.seen.includes(fill)) return withSeen(origin, fill)
  return { ...origin, sent: null, current: false }
}

/** Id-en til gradienten fyllet som gjelder nå, kan lagres tilbake i, eller `null`. */
export function originFor(origin: FillOrigin | null): string | null {
  return origin?.current ? origin.id : null
}
