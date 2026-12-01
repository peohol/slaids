/**
 * PROTOTYPE – ikke produksjonskode (IMPLEMENTATION_PLAN.md § 26.1, etappe 2).
 *
 * Det en Drive-video ville trenge i den eksisterende videofunksjonen, slik
 * prøvene i `probe.mjs` fant det (se docs/GOOGLE_DRIVE_VIDEO.md):
 *
 * - Avspilling bare i Drives egen spiller (`/file/d/ID/preview`) i en ramme.
 *   Filen selv kan ikke spilles i et `<video>` fra et annet nettsted: Drive
 *   svarer 403 når nettleseren sier at forespørselen kommer fra et annet
 *   nettsted, og Drive API krever en nøkkel.
 * - Drive har ikke noe dokumentert spiller-API. Slaids kan derfor ikke love
 *   start, slutt, automatisk start, lyd av eller feilmeldinger; bare Drives
 *   egne kontroller. Pause når sliden forlates = rammen fjernes.
 *
 * Alt her er ren tekstbehandling uten nettverk. Adressene bygges bare fra en
 * validert referanse, aldri fra det brukeren limte inn.
 */

import { drivePreviewUrl, driveViewUrl, isDriveFileId, isDriveResourceKey, type DriveFileReference } from '../shared/driveLink'

/** Navnet slik brukeren ser det. */
export const DRIVE_VIDEO_LABEL = 'Google Drive'

/** Den eneste origin-en Drive-rammen lastes fra. */
export const DRIVE_FRAME_ORIGIN = 'https://drive.google.com'

/**
 * Hva Slaids kan love for en Drive-video. Det som er `false`, skal ikke
 * vises som et valg i dialogen («Ikke vis innstillinger som ikke kan
 * håndheves», § 26.1).
 */
export const DRIVE_VIDEO_SUPPORT = Object.freeze({
  /** Drives egne: spill/pause, ±10 s, tidslinje, lyd, teksting, hastighet, innstillinger, fullskjerm. */
  manualControls: true,
  /** `?t=` / `#t=` virket i prøven, men er ikke dokumentert. Ingen kontrakt. */
  startTime: false,
  endTime: false,
  /** `?autoplay=1` startet noen ganger, andre ganger ikke; udokumentert. */
  autoplay: false,
  muted: false,
  /** Rammen er på tvers av origin og sender ingen dokumenterte hendelser: ingen feil, ingen tilstand. */
  errorReporting: false,
  /** Lyd stanses ved å fjerne rammen; posisjonen huskes ikke. */
  pauseOnLeave: 'unmount',
} as const)

/**
 * Den minste sandkassen Drive tålte i den samlede prøven (sandkasse + ingen
 * avsender + blokkerte tredjeparts informasjonskapsler): avspilling, pause,
 * spoling, lyd og fullskjerm virket. Drive-rammen får sin egen origin (ikke
 * Slaids'), kan ikke navigere Slaids og kan ikke åpne vinduer. Uten
 * `allow-same-origin` (opak origin) spilte den ikke av. Uten popup gjør Drives
 * «Pop-out»-knapp ingenting; Slaids har sin egen «Åpne i Google Drive».
 */
export const DRIVE_FRAME_SANDBOX = 'allow-scripts allow-same-origin'

/**
 * Bare fullskjerm delegeres. Uten `autoplay`, `encrypted-media` og
 * `picture-in-picture` virket alt over, også med nettleserens krav om
 * brukerhandling for lyd (kontrollert i samme miljø). Uten `fullscreen` virket
 * ikke Drives fullskjermknapp.
 */
export const DRIVE_FRAME_ALLOW = 'fullscreen'

export interface DriveVideoFrame {
  src: string
  /** Drive spilte av uten avsender; delingssiden sender da verken token eller origin. */
  referrerPolicy: 'no-referrer'
  sandbox: string
  allow: string
}

/** Om en referanse har gyldige felt, og bare dem. */
export function isDriveVideoReference(value: unknown): value is DriveFileReference {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  const allowed = new Set(['provider', 'fileId', 'resourceKey'])
  if (Object.keys(record).some((key) => !allowed.has(key))) return false
  return (
    record.provider === 'google-drive' &&
    isDriveFileId(record.fileId) &&
    (record.resourceKey === undefined || isDriveResourceKey(record.resourceKey))
  )
}

/** Rammen for Drives spiller, eller `null` for en ugyldig referanse. */
export function driveVideoFrame(source: unknown): DriveVideoFrame | null {
  if (!isDriveVideoReference(source)) return null
  return {
    src: drivePreviewUrl(source),
    referrerPolicy: 'no-referrer',
    sandbox: DRIVE_FRAME_SANDBOX,
    allow: DRIVE_FRAME_ALLOW,
  }
}

/** «Åpne i Google Drive»: den normaliserte delingslenken, eller `null`. */
export function driveVideoOpenUrl(source: unknown): string | null {
  return isDriveVideoReference(source) ? driveViewUrl(source) : null
}

/**
 * En CSP med Drive lagt til i `frame-src`, og ingenting annet endret. Brukes
 * hvis Drive-rammen lastes i avspillingsverten (`video-player.html`), der
 * dagens CSP ellers blokkerer den (prøvd). Kaster når CSP-en ikke har
 * `frame-src`, så et tillegg aldri havner i en annen direktiv i stillhet.
 */
export function withDriveFrameSrc(csp: string): string {
  const directives = csp.split(';').map((part) => part.trim())
  const index = directives.findIndex((part) => /^frame-src(\s|$)/.test(part))
  if (index === -1) throw new Error('CSP-en har ingen frame-src')
  const sources = directives[index]!.split(/\s+/).slice(1)
  if (!sources.includes(DRIVE_FRAME_ORIGIN)) directives[index] = ['frame-src', ...sources, DRIVE_FRAME_ORIGIN].join(' ')
  return directives.filter((part) => part !== '').join('; ')
}
