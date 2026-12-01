/**
 * PROTOTYPE – ikke produksjonskode (IMPLEMENTATION_PLAN.md § 26.1, etappe 2, bilder).
 *
 * Den rene delen av anbefalingen i `docs/GOOGLE_DRIVE_IMAGES.md`: hvilken
 * adresse nettleseren skal hente et Drive-bilde fra, i hvilken bredde, hvordan
 * svaret skal vurderes, og hvilke verter CSP må tillate. Uten nettverk, så den
 * kan testes med vitest.
 *
 * Adressen er `lh3.googleusercontent.com/d/<id>=w<bredde>`. Den er
 * **udokumentert**: den er den eneste av de prøvde adressene som både vises i
 * `<img>`, kan hentes med CORS og kan tegnes på et lesbart lerret fra en annen
 * nettside (se resultatene). Den skal derfor aldri lagres i en presentasjon –
 * bare fil-id-en (og eventuell delingsnøkkel) lagres, og adressen bygges her ved
 * visning, så den kan byttes på ett sted hvis Google endrer den.
 */

import { OPTIMIZATION_PIXEL_DENSITY } from '../../../src/domain/constants'
import { probeImageFormat } from '../../../src/domain/imageBytes'
import type { DriveFileReference } from '../shared/driveLink'

export const DRIVE_IMAGE_HOST = 'lh3.googleusercontent.com'

/**
 * Bredder som bestilles. Faste trinn i stedet for den nøyaktige visningsbredden,
 * så scene, filmstripe og PDF treffer de samme adressene og nettleserens
 * hurtigbuffer (lh3 svarer `private, max-age=86400`). Google skalerer aldri opp:
 * en fil smalere enn trinnet kommer i sin egen bredde (målt).
 */
export const DRIVE_IMAGE_WIDTHS = [400, 800, 1600, 2400, 3200] as const

/**
 * Minste trinn som dekker `displayWidth` logiske piksler ganger
 * `OPTIMIZATION_PIXEL_DENSITY` – samme tetthetsregel som bildeoptimaliseringen
 * bruker for lagrede filer. Over største trinn brukes største trinn.
 */
export function driveRequestWidth(displayWidth: number, density: number = OPTIMIZATION_PIXEL_DENSITY): number {
  const needed = Math.max(1, displayWidth) * Math.max(1, density)
  return DRIVE_IMAGE_WIDTHS.find((width) => width >= needed) ?? DRIVE_IMAGE_WIDTHS[DRIVE_IMAGE_WIDTHS.length - 1]
}

/**
 * Bildeadressen for en referanse og en bestilt bredde.
 *
 * Delingsnøkkelen legges ved som `resourcekey` i spørringen. Det er **ikke
 * verifisert** at lh3 bruker den: en falsk nøkkel på en fil uten nøkkel ble
 * ignorert (svar 200), men ingen offentlig fil med nøkkel var tilgjengelig.
 */
export function driveImageUrl(source: DriveFileReference, width: number): string {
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
 * Hva et svar faktisk er. Formatet avgjøres av bytene, som ellers i Slaids
 * (`imageBytes.ts`), ikke av `Content-Type`. SVG godtas ikke herfra: Drive-
 * stien er for rasterbilder, og SVG skal alltid gjennom saneringen.
 *
 * Merk: lh3 gir et **stillbilde** for en videofil. Det er bytemessig et ekte
 * JPEG, så denne funksjonen kan ikke se forskjell; det krever filens
 * `mimeType` fra Drive API (med nøkkel) eller at brukeren selv ser det i
 * forhåndsvisningen.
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
 * Vertene Slaids' CSP må tillate hvis appen en gang får en CSP (den har ingen
 * i dag; bare `video-player.html` og miniapp-rammen har). lh3 svarer direkte,
 * uten omdirigering, så én vert holder for både `<img>` og `fetch`. Målt med en
 * CSP-side i Chromium: `drive.google.com/thumbnail` krever i tillegg
 * `drive.google.com` (omdirigering) og virker likevel ikke med CORS.
 */
export const DRIVE_IMAGE_CSP = {
  'img-src': [`https://${DRIVE_IMAGE_HOST}`],
  'connect-src': [`https://${DRIVE_IMAGE_HOST}`],
} as const

/**
 * Hvor mange ulike bildeadresser (≈ nettverksforespørsler med varm
 * hurtigbuffer) et dekk gir: én per fil og bestilt bredde. Filmstripen tegner
 * den samme `SlideView` som scenen, skalert ned, og bruker derfor samme adresse
 * – den koster ingen ekstra forespørsel.
 */
export function distinctDriveImageRequests(
  uses: readonly { source: DriveFileReference; displayWidth: number }[],
  density: number = OPTIMIZATION_PIXEL_DENSITY,
): number {
  return new Set(uses.map((use) => driveImageUrl(use.source, driveRequestWidth(use.displayWidth, density)))).size
}
