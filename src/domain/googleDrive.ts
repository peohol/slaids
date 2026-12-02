/**
 * Google Drive: hvilke lenker som er Drives, og hva som lagres av dem
 * (IMPLEMENTATION_PLAN.md § 26.1, etappe 3; avklaringen står i
 * docs/GOOGLE_DRIVE_VIDEO.md).
 *
 * Godtar https-lenker til én fil i formene Drive selv deler eller som ofte
 * limes inn:
 *
 * - `drive.google.com/file/d/ID[/view|/preview|/edit]` (også med `/u/N/`
 *   foran `d`), med valgfri `resourcekey=` og delingsstøy som `usp=sharing`;
 * - `drive.google.com/open?id=ID` og `drive.google.com/uc?id=ID`;
 * - `docs.google.com/file/d/ID/…` (eldre form av den første);
 * - `drive.usercontent.google.com/download?id=ID`.
 *
 * Avviser mapper, Google Dokumenter/Regneark/Presentasjoner, ekstra
 * stisegmenter og motstridende id-er eller nøkler. Delingsnøkkelen
 * (`resourcekey`) beholdes: uten den åpner ikke en eldre fil med Drives
 * sikkerhetsoppdatering for andre enn dem som har sett den før.
 *
 * Drives spiller har ikke noe programmeringsgrensesnitt, så Slaids kan ikke
 * styre start, slutt, automatisk start eller lyd (`player: 'embed'`).
 * Tider i lenken ignoreres derfor; Drive deler dem uansett ikke.
 */

import { ok } from './result'
import { invalidVideo, queryParams, type SourceOf, type VideoProviderRules } from './videoLink'

/**
 * Drives fil-id: URL-sikre base64-tegn. Dagens id-er er 33 tegn, eldre 28;
 * grensene er romslige med vilje, men avviser åpenbart søppel.
 */
const DRIVE_FILE_ID = /^[A-Za-z0-9_-]{20,100}$/
/** En `resourcekey` er også URL-sikker, typisk `0-` fulgt av 22 tegn. */
const DRIVE_RESOURCE_KEY = /^[A-Za-z0-9_-]{1,100}$/

const DRIVE_HOST = 'drive.google.com'
const DOCS_HOST = 'docs.google.com'
const USERCONTENT_HOST = 'drive.usercontent.google.com'
const DRIVE_HOSTS = new Set([DRIVE_HOST, DOCS_HOST, USERCONTENT_HOST])

/** Handlingene etter id-en som fortsatt betyr «denne filen». */
const FILE_ACTIONS = new Set(['view', 'preview', 'edit'])
/** Stier på drive.google.com der id-en står i spørringen. */
const QUERY_ID_PATHS = new Set(['open', 'uc'])

const SHARE_HINT = 'Bruk lenken fra «Del» → «Kopier link» i Google Drive.'

type DriveSource = SourceOf<'google-drive'>

/** Om en tekst er en gyldig Drive-fil-id. */
export function isDriveFileId(value: unknown): value is string {
  return typeof value === 'string' && DRIVE_FILE_ID.test(value)
}

/** Om en tekst er en gyldig Drive-delingsnøkkel (`resourcekey`). */
export function isDriveResourceKey(value: unknown): value is string {
  return typeof value === 'string' && DRIVE_RESOURCE_KEY.test(value)
}

/**
 * Id-en stien oppgir. `null` når stien ikke peker på én fil, `undefined` når
 * id-en står i spørringen (`open?id=`, `uc?id=`, `download?id=`).
 */
function idFromPath(host: string, segments: string[]): string | null | undefined {
  if (host === USERCONTENT_HOST) return segments.length === 1 && segments[0] === 'download' ? undefined : null
  if (host === DRIVE_HOST && segments.length === 1 && QUERY_ID_PATHS.has(segments[0]!)) return undefined
  // file/d/ID[/handling] eller file/u/N/d/ID[/handling]
  if (segments[0] !== 'file') return null
  let rest = segments.slice(1)
  if (rest[0] === 'u' && /^\d{1,2}$/.test(rest[1] ?? '')) rest = rest.slice(2)
  const [d, id, action, ...extra] = rest
  if (d !== 'd' || id === undefined || extra.length > 0) return null
  if (action !== undefined && !FILE_ACTIONS.has(action)) return null
  return id
}

/** Hvorfor lenken ikke er til én fil, når Drive-stien sier noe mer presist enn standardteksten. */
function notAFileMessage(segments: string[]): string {
  if (segments.includes('folders')) return `Dette er en mappe. Slaids kan bare vise én videofil. ${SHARE_HINT}`
  return `Lenken peker ikke på én fil i Google Drive. ${SHARE_HINT}`
}

/** Adressen til filen hos Drive, med delingsnøkkelen når filen har en. */
function driveFileUrl(source: DriveSource, action: 'view' | 'preview'): string {
  const url = new URL(`https://${DRIVE_HOST}/file/d/${source.fileId}/${action}`)
  if (source.resourceKey !== undefined) url.searchParams.set('resourcekey', source.resourceKey)
  return url.toString()
}

/**
 * Drives egen forhåndsvisning, som også er videospilleren, for innebygging i
 * en ramme. Bygget fra den validerte referansen.
 */
export function driveVideoPreviewUrl(source: DriveSource): string {
  return driveFileUrl(source, 'preview')
}

export const googleDriveRules: VideoProviderRules<'google-drive'> = {
  provider: 'google-drive',
  label: 'Google Drive',

  ownsHost: (host) => DRIVE_HOSTS.has(host),

  parse(url, segments) {
    // docs.google.com/document/…, /spreadsheets/…, /presentation/… er ikke filer med video.
    if (url.hostname === DOCS_HOST && segments[0] !== 'file') {
      return invalidVideo(`Dette er et Google-dokument, ikke en videofil. ${SHARE_HINT}`)
    }
    const fromPath = idFromPath(url.hostname, segments)
    if (fromPath === null) return invalidVideo(notAFileMessage(segments))

    const params = queryParams(url)
    const ids = [...(fromPath !== undefined ? [fromPath] : []), ...(params.get('id') ?? [])]
    if (ids.length === 0) return invalidVideo(`Lenken mangler filens id. ${SHARE_HINT}`)
    if (new Set(ids).size > 1) return invalidVideo('Lenken oppgir flere forskjellige filer.')
    const fileId = ids[0]!
    if (!isDriveFileId(fileId)) return invalidVideo(`Filens id i lenken er ugyldig. ${SHARE_HINT}`)

    const keys = params.get('resourcekey') ?? []
    if (new Set(keys).size > 1) return invalidVideo('Lenken oppgir flere forskjellige delingsnøkler.')
    const resourceKey = keys[0]
    if (resourceKey !== undefined && !isDriveResourceKey(resourceKey)) {
      return invalidVideo(`Delingsnøkkelen i lenken er ugyldig. ${SHARE_HINT}`)
    }
    const source: DriveSource = {
      provider: 'google-drive',
      fileId,
      ...(resourceKey !== undefined ? { resourceKey } : {}),
    }
    return ok({ source, times: {} })
  },

  isValid: (source) =>
    isDriveFileId(source.fileId) && (source.resourceKey === undefined || isDriveResourceKey(source.resourceKey)),

  copy: (source) => ({
    provider: 'google-drive',
    fileId: source.fileId,
    ...(source.resourceKey !== undefined ? { resourceKey: source.resourceKey } : {}),
  }),

  hasAccessKey: (source) => source.resourceKey !== undefined,

  // En fil delt med «Alle med linken» kan åpnes av alle som har fil-id-en.
  linkGrantsAccess: () => true,

  player: 'embed',

  id: (source) => source.fileId,

  sourceUrl: (source) => driveFileUrl(source, 'view'),

  // Drive har ingen starttid i lenken; Slaids lagrer heller ingen for Drive.
  watchUrl: (source) => driveFileUrl(source, 'view'),
}
