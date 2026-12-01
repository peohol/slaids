/**
 * PROTOTYPE – ikke produksjonskode (IMPLEMENTATION_PLAN.md § 26.1, etappe 2, bilder).
 *
 * Den rene delen av lh3-kandidaten i `docs/GOOGLE_DRIVE_IMAGES.md`: hvilken
 * adresse nettleseren skal hente et Drive-bilde fra, i hvilken bredde, hvordan
 * svaret skal vurderes, og hvilke verter CSP må tillate. Uten nettverk, så den
 * kan testes med vitest. Valget mellom lh3 og Drive API er **ikke** tatt.
 *
 * Adressen er `lh3.googleusercontent.com/d/<id>=w<bredde>`, som er
 * **udokumentert**. Den skal aldri lagres i en presentasjon – bare fil-id-en
 * (og eventuell delingsnøkkel) lagres, og adressen bygges her ved visning.
 *
 * Bredden regnes med nøyaktig samme geometri som bildeoptimaliseringen
 * (`displayScale`/`requiredSize` i `src/domain/imageOptimization.ts`, som bruker
 * `coverScale` fra `imageGeometry.ts`): et panel dekker rammen, så det er den
 * største av bredde- og høydeforholdet som avgjør, ikke rammens bredde alene.
 */

import { requiredSize, type AssetOccurrence } from '../../../src/domain/imageOptimization'
import type { Size } from '../../../src/domain/imageGeometry'
import { probeImageFormat } from '../../../src/domain/imageBytes'
import { isDriveFileId, isDriveResourceKey, type DriveFileReference } from '../shared/driveLink'

export const DRIVE_IMAGE_HOST = 'lh3.googleusercontent.com'

/**
 * Bredder som bestilles. Faste trinn i stedet for den nøyaktige bredden, så
 * visninger med nesten samme behov treffer samme adresse og nettleserens
 * hurtigbuffer (lh3 svarer `private, max-age=86400`). Google skalerer aldri opp:
 * en fil smalere enn trinnet kommer i sin egen bredde (målt).
 *
 * Øvre grense 3200: det er det en hel slide (1600 logiske piksler) trenger med
 * `OPTIMIZATION_PIXEL_DENSITY` 2. Et panorama som dekker en høy ramme kan trenge
 * mer; da kappes bestillingen, og bildet blir mindre skarpt enn
 * optimaliseringsregelen ville krevd (`capped: true`). Hvor høyt lh3 faktisk går,
 * og hvor lang tid store omkodinger tar, er ikke målt.
 */
export const DRIVE_IMAGE_WIDTHS = [400, 800, 1600, 2400, 3200] as const
export const DRIVE_IMAGE_MAX_WIDTH = DRIVE_IMAGE_WIDTHS[DRIVE_IMAGE_WIDTHS.length - 1]

export interface DriveRequest {
  /** Bredden som bestilles (et av trinnene). */
  width: number
  /** Bredden geometrien krever, i filpiksler, aldri over originalen. */
  requiredWidth: number
  /** Om kravet var større enn største trinn, så bildet blir mindre skarpt enn regelen sier. */
  capped: boolean
}

/**
 * Bestillingen for en fil med kjent original størrelse (`natural`, målt ved
 * innsetting) og stedene den vises. Samme regel som optimaliseringen:
 * `requiredSize` tar den største visningen ganger `OPTIMIZATION_PIXEL_DENSITY`
 * og skalerer aldri opp.
 *
 * Ulike bruk trenger ulike bredder, og dermed ulike adresser: scenen og
 * presentasjonsmodus (rammen i logiske piksler), filmstripen (rammen ganger
 * miniatyrens skala) og PDF-en (logiske piksler med `pixelRatio` 2, som er
 * samme tetthet). Én felles adresse for alt holder bare når alle bruk lander i
 * samme trinn.
 */
export function driveRequestFor(natural: Size, occurrences: readonly AssetOccurrence[]): DriveRequest {
  const requiredWidth = requiredSize(natural, occurrences).width
  const step = DRIVE_IMAGE_WIDTHS.find((width) => width >= requiredWidth)
  return step === undefined
    ? { width: DRIVE_IMAGE_MAX_WIDTH, requiredWidth, capped: true }
    : { width: step, requiredWidth, capped: false }
}

/** Kaster for en referanse med ugyldig id eller nøkkel, så ingen adresse kan bygges av vilkårlig tekst. */
export function assertDriveReference(source: DriveFileReference): DriveFileReference {
  if (source.provider !== 'google-drive' || !isDriveFileId(source.fileId)) throw new TypeError('Ugyldig Drive-referanse.')
  if (source.resourceKey !== undefined && !isDriveResourceKey(source.resourceKey)) throw new TypeError('Ugyldig delingsnøkkel.')
  return source
}

/**
 * Bildeadressen for en referanse og en bestilt bredde.
 *
 * Delingsnøkkelen legges ved som `resourcekey` i spørringen. Det er **ikke
 * verifisert** at lh3 bruker den: en falsk nøkkel på en fil uten nøkkel ble
 * ignorert (svar 200), men ingen offentlig fil med nøkkel var tilgjengelig.
 */
export function driveImageUrl(source: DriveFileReference, width: number): string {
  assertDriveReference(source)
  if (!Number.isInteger(width) || width < 1 || width > 16383) throw new RangeError('Ugyldig bildebredde.')
  const url = new URL(`https://${DRIVE_IMAGE_HOST}/d/${source.fileId}=w${width}`)
  if (source.resourceKey !== undefined) url.searchParams.set('resourcekey', source.resourceKey)
  return url.toString()
}

export type DriveImageVerdict =
  | { kind: 'image'; mimeType: string }
  /** Google svarte med en HTML-side (ukjent fil: lh3 gir 500 med HTML, Drive 404 med HTML). */
  | { kind: 'html'; status: number }
  /** Noe annet enn et rasterbilde, f.eks. en video via en nedlastingsadresse. */
  | { kind: 'not-image'; status: number; contentType: string | null }
  | { kind: 'error'; status: number }

/**
 * Hva et svar faktisk er, når svaret kan leses. Formatet avgjøres av bytene,
 * som ellers i Slaids (`imageBytes.ts`), ikke av `Content-Type`. SVG godtas
 * ikke herfra: Drive-stien er for rasterbilder, og SVG skal alltid gjennom
 * saneringen.
 *
 * I nettleseren kan et feilsvar fra lh3 ikke leses (500 uten CORS-hode); da
 * er utfallet «ukjent», ikke «finnes ikke» (se `fetchImageBytes` i
 * `kontrollCore.mjs`).
 *
 * lh3 gir et **stillbilde** for en videofil. Det er bytemessig et ekte JPEG, så
 * denne funksjonen kan ikke se forskjell.
 */
export function classifyDriveImageResponse(response: {
  status: number
  contentType: string | null
  bytes: Uint8Array
}): DriveImageVerdict {
  const { status, contentType, bytes } = response
  const type = contentType?.toLowerCase() ?? null
  if (type?.startsWith('text/html')) return { kind: 'html', status }
  if (status < 200 || status >= 300) return { kind: 'error', status }
  const probed = probeImageFormat(bytes)
  if (probed && !probed.isVector) return { kind: 'image', mimeType: probed.mimeType }
  return { kind: 'not-image', status, contentType }
}

/**
 * Vertene Slaids' CSP må tillate for lh3-kandidaten hvis appen en gang får en
 * CSP (den har ingen i dag). lh3 svarer direkte, uten omdirigering, så én vert
 * holder for både `<img>` og `fetch` (målt med en CSP-prøveside i Chromium).
 */
export const DRIVE_IMAGE_CSP = {
  'img-src': [`https://${DRIVE_IMAGE_HOST}`],
  'connect-src': [`https://${DRIVE_IMAGE_HOST}`],
} as const

/**
 * Hvor mange ulike bildeadresser (≈ nettverksforespørsler med varm hurtigbuffer)
 * et sett med bestillinger gir: én per fil og trinn.
 */
export function distinctDriveImageRequests(
  uses: readonly { source: DriveFileReference; natural: Size; occurrences: readonly AssetOccurrence[] }[],
): number {
  return new Set(uses.map((use) => driveImageUrl(use.source, driveRequestFor(use.natural, use.occurrences).width))).size
}
