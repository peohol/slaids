/**
 * PROTOTYPE – ikke produksjonskode (IMPLEMENTATION_PLAN.md § 26.1, etappe 2).
 *
 * Leser en delbar Google Drive-lenke til én fil og bygger adressene
 * prototypene prøver. Ren tekstbehandling uten nettverk, med de samme
 * byggeklossene som video-lenkene i `src/domain/videoLink.ts`.
 *
 * Godtar https-lenker i formene Drive selv deler eller som ofte limes inn:
 *
 * - `drive.google.com/file/d/ID[/view|/preview|/edit]` (også med `/u/N/`
 *   foran `d`), med valgfri `resourcekey=` og delingsstøy som `usp=sharing`;
 * - `drive.google.com/open?id=ID` og `drive.google.com/uc?id=ID`;
 * - `docs.google.com/file/d/ID/…` (eldre form av den første);
 * - `drive.usercontent.google.com/download?id=ID`.
 *
 * Avviser mapper, Google Dokumenter/Regneark/Presentasjoner, http, brukerinfo,
 * porter, etterlignede verter, ekstra stisegmenter og motstridende id-er eller
 * nøkler. Delingsnøkkelen (`resourcekey`) beholdes: uten den åpner ikke en
 * eldre fil med sikkerhetsoppdateringen for andre enn dem som har sett den før.
 */

import { ok, type Result } from '../../../src/domain/result'
import { invalidVideo, pathSegments, queryParams } from '../../../src/domain/videoLink'

/** Referansen en Drive-lenke gir. */
export interface DriveFileReference {
  provider: 'google-drive'
  fileId: string
  /** Drives `resourcekey` for eldre filer med sikkerhetsoppdateringen. */
  resourceKey?: string
}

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
const HOSTS = new Set([DRIVE_HOST, DOCS_HOST, USERCONTENT_HOST])

export function isDriveFileId(value: unknown): value is string {
  return typeof value === 'string' && DRIVE_FILE_ID.test(value)
}

export function isDriveResourceKey(value: unknown): value is string {
  return typeof value === 'string' && DRIVE_RESOURCE_KEY.test(value)
}

/** Om vertsnavnet er et av Drives, nøyaktig. */
export function isDriveHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase())
}

/** Id-en stien oppgir, `null` når stien ikke peker på én fil, `undefined` når id står i spørringen. */
function idFromPath(host: string, segments: string[]): string | null | undefined {
  if (host === USERCONTENT_HOST) return segments.length === 1 && segments[0] === 'download' ? undefined : null
  if (host === DRIVE_HOST && segments.length === 1 && (segments[0] === 'open' || segments[0] === 'uc')) return undefined
  // file/d/ID[/handling] eller file/u/N/d/ID[/handling]
  let rest = segments
  if (rest[0] !== 'file') return null
  rest = rest.slice(1)
  if (rest[0] === 'u' && rest[1] !== undefined && /^\d{1,2}$/.test(rest[1])) rest = rest.slice(2)
  if (rest[0] !== 'd' || rest[1] === undefined) return null
  const [, id, action, ...extra] = rest
  if (extra.length > 0) return null
  if (action !== undefined && !['view', 'preview', 'edit'].includes(action)) return null
  return id ?? null
}

/** Tolk en delbar Drive-lenke til én fil. */
export function parseDriveLink(text: string): Result<DriveFileReference> {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return invalidVideo('Dette er ikke en lenke.')
  }
  if (url.protocol !== 'https:') return invalidVideo('Lenken må begynne med https://.')
  if (url.username || url.password || url.port) return invalidVideo('Lenken har en form Slaids ikke godtar.')
  const host = url.hostname.toLowerCase()
  if (!isDriveHost(host)) return invalidVideo('Lenken er ikke til Google Drive.')

  const segments = pathSegments(url.pathname)
  if (segments === null) return invalidVideo('Lenken har en form Slaids ikke godtar.')
  const fromPath = idFromPath(host, segments)
  if (fromPath === null) return invalidVideo('Lenken peker ikke på én fil i Google Drive.')

  const params = queryParams(url)
  const ids = [...(fromPath !== undefined ? [fromPath] : []), ...(params.get('id') ?? [])]
  if (ids.length === 0) return invalidVideo('Lenken mangler filens id.')
  if (new Set(ids).size > 1) return invalidVideo('Lenken oppgir flere forskjellige filer.')
  const fileId = ids[0]!
  if (!isDriveFileId(fileId)) return invalidVideo('Filens id i lenken er ugyldig.')

  const keys = params.get('resourcekey') ?? []
  if (new Set(keys).size > 1) return invalidVideo('Lenken oppgir flere forskjellige delingsnøkler.')
  const resourceKey = keys[0]
  if (resourceKey !== undefined && !isDriveResourceKey(resourceKey)) return invalidVideo('Delingsnøkkelen i lenken er ugyldig.')

  return ok({ provider: 'google-drive', fileId, ...(resourceKey !== undefined ? { resourceKey } : {}) })
}

/** Spørringen med `resourcekey` når referansen har en. */
function withKey(base: string, source: DriveFileReference, extra: Record<string, string> = {}): string {
  const url = new URL(base)
  for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value)
  if (source.resourceKey !== undefined) url.searchParams.set('resourcekey', source.resourceKey)
  return url.toString()
}

/** Den normaliserte lenken brukeren kan åpne i Drive. */
export function driveViewUrl(source: DriveFileReference): string {
  return withKey(`https://${DRIVE_HOST}/file/d/${source.fileId}/view`, source)
}

/** Drives egen forhåndsvisning (og videospiller) for innebygging i en ramme. */
export function drivePreviewUrl(source: DriveFileReference): string {
  return withKey(`https://${DRIVE_HOST}/file/d/${source.fileId}/preview`, source)
}

/**
 * Drive API v3 `files.get` med `alt=media` (dokumentert). Krever en
 * API-nøkkel for en offentlig fil uten innlogging; nøkkelen sendes inn, den
 * lagres aldri i en referanse. Delingsnøkkelen går i hodet
 * `X-Goog-Drive-Resource-Keys`, ikke i adressen, ifølge dokumentasjonen.
 */
export function driveApiMediaUrl(source: DriveFileReference, apiKey: string): string {
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${source.fileId}`)
  url.searchParams.set('alt', 'media')
  url.searchParams.set('key', apiKey)
  return url.toString()
}

/** Verdien til `X-Goog-Drive-Resource-Keys`, eller `undefined`. */
export function driveResourceKeyHeader(source: DriveFileReference): string | undefined {
  return source.resourceKey !== undefined ? `${source.fileId}/${source.resourceKey}` : undefined
}
