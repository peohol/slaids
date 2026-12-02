/**
 * Hvilken egen gradient i biblioteket et fyll kom fra (§ 14.1), så endringer
 * kan lagres tilbake i den – og bare i den.
 *
 * Opphavet er bare det velgeren selv har bekreftet: et valg fra biblioteket,
 * eller en lagring i det. En endring i editoren fører det videre bare når den
 * endrer et fyll opphavet selv har gitt; et fyll som kom en annen vei
 * (kontekstmenyen, et annet valg) – og alt som lages av det – har ikke
 * opphavet, selv om det ble endret i den samme editoren etterpå. Angre og gjør
 * om tilbake til et fyll opphavet ga, gjør det gyldig igjen.
 */

import { sameFill, type Fill } from '../../../domain/fill'

export interface FillOrigin {
  /** Gradienten i biblioteket. */
  id: string
  /** Fyllene den har gitt i denne velgeren, eldste først. */
  produced: Fill[]
}

/** Hvor mange fyll som huskes, for å kjenne igjen et angre. */
const PRODUCED_MEMORY = 200

/** Et valg fra – eller en lagring i – biblioteket: opphavet er den gradienten, og fyllet er det den ga. */
export function originOf(id: string, fill: Fill): FillOrigin {
  return { id, produced: [fill] }
}

/** Om `fill` er et fyll opphavet har gitt. */
export function producedBy(origin: FillOrigin | null, fill: Fill | null): boolean {
  return origin !== null && fill !== null && origin.produced.some((entry) => sameFill(entry, fill))
}

/** En endring i editoren, fra `from` til `to`: opphavet følger med bare når `from` var dets eget. */
export function afterEdit(origin: FillOrigin | null, from: Fill | null, to: Fill): FillOrigin | null {
  if (!origin || !producedBy(origin, from)) return origin
  return { ...origin, produced: [...origin.produced.slice(1 - PRODUCED_MEMORY), to] }
}

/** Id-en til gradienten fyllet nå kan lagres tilbake i, eller `null`. */
export function originFor(origin: FillOrigin | null, fill: Fill | null): string | null {
  return origin && producedBy(origin, fill) ? origin.id : null
}
