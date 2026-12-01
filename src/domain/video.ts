/**
 * Video: hvilke lenker Slaids godtar, og hva som lagres av dem
 * (IMPLEMENTATION_PLAN.md § 26.1, etappe 1A).
 *
 * Én dør for alle veier en video kommer inn – dialogen i editoren, import,
 * delte snapshots og agentens REST/MCP-operasjoner – så hva Slaids godtar ikke
 * avhenger av hvem som spør. Alt her er ren tekstbehandling uten nettverk:
 * modulen kontakter aldri YouTube, følger ingen omdirigeringer og sier ingenting
 * om at en video faktisk kan spilles av. «Gyldig» betyr bare at referansen er
 * en velformet id hos en kjent leverandør.
 *
 * Det som lagres er leverandør + id + avspillingsvalg. Adressene som brukes til
 * avspilling og «Åpne i YouTube» bygges herfra på stedet, aldri fra noe
 * brukeren limte inn, så en lagret referanse ikke kan peke noe annet sted.
 */

import { err, ok, type Refusal, type Result } from './result'
import type { VideoMedia, VideoPlayback, VideoReference } from './types'

/** YouTubes video-id: nøyaktig 11 tegn fra A–Z, a–z, 0–9, `_` og `-`. */
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/

/**
 * Stier som har elleve tegn og derfor ser ut som en id, men ikke er det.
 * `videoseries` er YouTubes innebyggingsadresse for en spilleliste.
 */
const RESERVED_YOUTUBE_IDS = new Set(['videoseries'])

/** Vertsnavnene som godtas, nøyaktig – aldri som suffiks av noe annet. */
const YOUTUBE_SITE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com'])
const YOUTUBE_SHORT_HOST = 'youtu.be'
const YOUTUBE_NOCOOKIE_HOST = 'www.youtube-nocookie.com'

/** Stiprefiksene på youtube.com som peker på nøyaktig én video. */
const YOUTUBE_ID_PATHS = new Set(['shorts', 'live', 'embed'])

/** Den lengste etiketten en video kan ha, i tegn. */
export const VIDEO_LABEL_MAX_LENGTH = 120

/**
 * Det største tidspunktet som godtas, i sekunder: 99 timer. Langt over enhver
 * video og langt under det som kan gi avrundingsfeil.
 */
export const MAX_VIDEO_SECONDS = 99 * 3600

/** Teksten som vises når videoen ikke har noen etikett. */
export const DEFAULT_VIDEO_LABEL = 'YouTube-video'

/** Navnet på leverandøren slik brukeren ser det. */
export const VIDEO_PROVIDER_LABELS: Record<VideoReference['provider'], string> = {
  youtube: 'YouTube',
}

export const DEFAULT_VIDEO_PLAYBACK: VideoPlayback = Object.freeze({
  startSeconds: 0,
  endSeconds: null,
  autoplay: false,
  muted: false,
})

/** Det en innlimt lenke gir: videoen og de tidene lenken selv oppgir. */
export interface ParsedVideoLink {
  source: VideoReference
  /** Tidene lenken oppgir. Fraværende felt betyr at lenken ikke sa noe om dem. */
  times: { startSeconds?: number; endSeconds?: number }
}

function invalid(message: string, details?: Record<string, unknown>): Refusal {
  return err('INVALID_VIDEO', message, details)
}

/* ------------------------------------------------------------------ *
 * Tider
 * ------------------------------------------------------------------ */

/** Om et tall er et gyldig tidspunkt: helt, endelig, ikke-negativt og innenfor grensen. */
export function isVideoSeconds(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_VIDEO_SECONDS
  )
}

/**
 * Et tidspunkt fra en lenke: `90`, `90s`, `1m30s` eller `1h2m3s`.
 *
 * Bare hele sekunder. Desimaler, negative tall og alt annet gir `null`, så
 * kalleren kan avvise i stedet for å gjette.
 */
export function parseLinkSeconds(value: string): number | null {
  const plain = /^(\d{1,9})s?$/.exec(value)
  if (plain) return checkedSeconds(Number(plain[1]))
  const parts = /^(?:(\d{1,3})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s)?$/.exec(value)
  if (!parts || value === '') return null
  const [, hours = '0', minutes = '0', seconds = '0'] = parts
  return checkedSeconds(Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds))
}

/**
 * Et tidspunkt slik en person skriver det i dialogen: `75`, `1:15` eller
 * `1:02:03`. Minutter og sekunder etter et kolon må være under 60.
 */
export function parseTimecode(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d{1,6}(?::\d{1,2}){0,2}$/.test(trimmed)) return null
  const parts = trimmed.split(':').map(Number)
  if (parts.slice(1).some((part) => part >= 60)) return null
  return checkedSeconds(parts.reduce((total, part) => total * 60 + part, 0))
}

/** Sekunder som `m:ss` eller `t:mm:ss` – formen `parseTimecode` leser tilbake. */
export function formatTimecode(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

function checkedSeconds(value: number): number | null {
  return isVideoSeconds(value) ? value : null
}

/* ------------------------------------------------------------------ *
 * Lenker
 * ------------------------------------------------------------------ */

/**
 * Tolk en innlimt YouTube-lenke.
 *
 * Godtar https-lenker til én video i de vanlige formene – `watch?v=`, `youtu.be/`,
 * `shorts/`, `live/` og `embed/` – på et fast sett av vertsnavn, også uten
 * `https://` foran. Avviser alt annet med en setning som sier hva som er galt:
 * andre skjema, brukerinfo, porter, ukjente eller etterlignede verter, ekstra
 * stisegmenter, spillelister alene, kanaler, søk, innebyggingskode og
 * tvetydige id-er eller tider. Delingsstøy som `si` og `list` på en gyldig
 * enkeltvideo godtas, men lagres ikke.
 */
export function parseVideoLink(input: string): Result<ParsedVideoLink> {
  const text = input.trim()
  if (text === '') return invalid('Lim inn en lenke til en YouTube-video.')
  if (/[<>"\s]/.test(text)) {
    return invalid(
      /</.test(text)
        ? 'Lim inn selve lenken til videoen, ikke innebyggingskoden.'
        : 'Lenken kan ikke inneholde mellomrom.',
    )
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return invalid('Dette er ikke en lenke Slaids kan lese.')
  }
  if (url.protocol !== 'https:') return invalid('Lenken må begynne med https://.')
  if (url.username !== '' || url.password !== '') {
    return invalid('Lenken kan ikke inneholde brukernavn eller passord.')
  }
  if (url.port !== '') return invalid('Lenken kan ikke ha et eget portnummer.')

  const host = url.hostname
  const segments = pathSegments(url.pathname)
  if (segments === null) return invalid('Lenken har en ugyldig sti.')

  const idFromPath = youtubeIdFromPath(host, segments)
  if (idFromPath === undefined) {
    return invalid(
      isKnownYouTubeHost(host)
        ? 'Lenken peker ikke på én bestemt video. Bruk lenken fra «Del» under videoen.'
        : 'Slaids kan bare vise videoer fra YouTube. Lim inn en lenke til youtube.com eller youtu.be.',
    )
  }

  const params = queryParams(url)
  const vValues = params.get('v') ?? []
  if (new Set(vValues).size > 1) return invalid('Lenken nevner flere forskjellige videoer.')
  const fromQuery = vValues[0]

  if (idFromPath === null && fromQuery === undefined) {
    return invalid(
      params.has('list')
        ? 'Dette er en spilleliste. Slaids kan bare vise én video – åpne videoen og kopier lenken til den.'
        : 'Lenken peker ikke på én bestemt video.',
    )
  }
  if (idFromPath !== null && fromQuery !== undefined && fromQuery !== idFromPath) {
    return invalid('Lenken nevner flere forskjellige videoer.')
  }
  const videoId = idFromPath ?? fromQuery
  if (!videoId || !isYouTubeVideoId(videoId)) {
    return invalid('Lenken inneholder ikke en gyldig YouTube-video-id.')
  }

  const times = timesFrom(params, url.hash)
  if (!times.ok) return times
  return ok({ source: { provider: 'youtube', videoId }, times: times.value })
}

/** Om en tekst er en gyldig YouTube-video-id. */
export function isYouTubeVideoId(value: unknown): value is string {
  return typeof value === 'string' && YOUTUBE_ID.test(value) && !RESERVED_YOUTUBE_IDS.has(value)
}

function isKnownYouTubeHost(host: string): boolean {
  return YOUTUBE_SITE_HOSTS.has(host) || host === YOUTUBE_SHORT_HOST || host === YOUTUBE_NOCOOKIE_HOST
}

/**
 * Stiens segmenter, eller `null` for en sti med tomme segmenter midt i.
 * Én avsluttende skråstrek godtas.
 */
function pathSegments(pathname: string): string[] | null {
  const trimmed = pathname.replace(/^\/|\/$/g, '')
  if (trimmed === '') return []
  const segments = trimmed.split('/')
  return segments.some((segment) => segment === '') ? null : segments
}

/**
 * Id-en stien oppgir: en streng når stien selv navngir videoen, `null` når
 * id-en skal stå i `v` (bare `/watch`), og `undefined` når verten eller stien
 * ikke er en videoside.
 */
function youtubeIdFromPath(host: string, segments: string[]): string | null | undefined {
  if (host === YOUTUBE_SHORT_HOST) return segments.length === 1 ? segments[0] : undefined
  if (host === YOUTUBE_NOCOOKIE_HOST) {
    return segments.length === 2 && segments[0] === 'embed' ? segments[1] : undefined
  }
  if (!YOUTUBE_SITE_HOSTS.has(host)) return undefined
  if (segments.length === 1 && segments[0] === 'watch') return null
  if (segments.length === 2 && YOUTUBE_ID_PATHS.has(segments[0])) return segments[1]
  return undefined
}

/** Alle verdier per parameter, så dupliserte parametre kan oppdages. */
function queryParams(url: URL): Map<string, string[]> {
  const params = new Map<string, string[]>()
  for (const [key, value] of url.searchParams) params.set(key, [...(params.get(key) ?? []), value])
  return params
}

/**
 * Start og slutt slik lenken oppgir dem.
 *
 * Start kan stå som `t` eller `start` (og som `#t=` i eldre lenker); står den
 * flere steder, må alle si det samme. Slutt er YouTubes dokumenterte `end`, i
 * hele sekunder.
 */
function timesFrom(
  params: Map<string, string[]>,
  hash: string,
): Result<ParsedVideoLink['times']> {
  const hashT = /^#t=([^&]*)$/.exec(hash)?.[1]
  const startTexts = [...(params.get('t') ?? []), ...(params.get('start') ?? [])]
  if (hashT !== undefined) startTexts.push(hashT)

  const starts = startTexts.map(parseLinkSeconds)
  if (starts.some((value) => value === null)) {
    return invalid('Starttiden i lenken er ugyldig. Bruk hele sekunder, for eksempel t=90 eller t=1m30s.')
  }
  if (new Set(starts).size > 1) return invalid('Lenken oppgir flere forskjellige starttider.')

  const endTexts = params.get('end') ?? []
  const ends = endTexts.map((value) => (/^\d{1,9}$/.test(value) ? checkedSeconds(Number(value)) : null))
  if (ends.some((value) => value === null)) {
    return invalid('Sluttiden i lenken er ugyldig. Den må være hele sekunder.')
  }
  if (new Set(ends).size > 1) return invalid('Lenken oppgir flere forskjellige sluttider.')

  const times: ParsedVideoLink['times'] = {}
  if (starts[0] !== undefined && starts[0] !== null) times.startSeconds = starts[0]
  if (ends[0] !== undefined && ends[0] !== null) times.endSeconds = ends[0]
  const refusal = timeOrderRefusal(times.startSeconds ?? 0, times.endSeconds ?? null)
  return refusal ?? ok(times)
}

function timeOrderRefusal(start: number, end: number | null): Refusal | null {
  if (end !== null && end <= start) {
    return invalid('Sluttiden må være etter starttiden.', { startSeconds: start, endSeconds: end })
  }
  return null
}

/* ------------------------------------------------------------------ *
 * Lagret video
 * ------------------------------------------------------------------ */

/**
 * Hva som er galt med en lagret eller innsendt video, eller `null`.
 *
 * Det samme spørsmålet stilles av kommandoene, skjemaet ved lasting og import,
 * delte snapshots og agentoperasjonene. Det reparerer ingenting: en ugyldig
 * referanse avvises, den gjøres ikke om til noe som ser gyldig ut.
 */
export function videoMediaRefusal(media: VideoMedia): Refusal | null {
  if (media.source.provider !== 'youtube' || !isYouTubeVideoId(media.source.videoId)) {
    return invalid('Videoreferansen er ugyldig.')
  }
  const { startSeconds, endSeconds, autoplay, muted } = media.playback
  if (!isVideoSeconds(startSeconds) || (endSeconds !== null && !isVideoSeconds(endSeconds))) {
    return invalid(`Tider må være hele sekunder mellom 0 og ${MAX_VIDEO_SECONDS}.`)
  }
  if (typeof autoplay !== 'boolean' || typeof muted !== 'boolean') {
    return invalid('Avspillingsvalgene er ugyldige.')
  }
  const order = timeOrderRefusal(startSeconds, endSeconds)
  if (order) return order
  if (media.label !== undefined) return videoLabelRefusal(media.label)
  return null
}

/** Om etiketten kan lagres: ren tekst på én linje, innenfor lengden. */
export function videoLabelRefusal(label: string): Refusal | null {
  if ([...label].length > VIDEO_LABEL_MAX_LENGTH) {
    return invalid(`Etiketten kan være høyst ${VIDEO_LABEL_MAX_LENGTH} tegn.`)
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(label)) return invalid('Etiketten må være én linje ren tekst.')
  return null
}

/**
 * En etikett slik den lagres: trimmet, og fraværende når den er tom.
 * Teksten tolkes aldri som HTML – den tegnes som tekst overalt.
 */
export function normalizedVideoLabel(label: string | undefined): string | undefined {
  const trimmed = label?.replace(/\s+/g, ' ').trim()
  return trimmed ? trimmed : undefined
}

/** En video bygget av deler, eller avvisningen som sier hvorfor den ikke kan lagres. */
export function videoMedia(
  source: VideoReference,
  playback: Partial<VideoPlayback> = {},
  label?: string,
): Result<VideoMedia> {
  const normalized = normalizedVideoLabel(label)
  const media: VideoMedia = {
    source: { provider: source.provider, videoId: source.videoId },
    playback: { ...DEFAULT_VIDEO_PLAYBACK, ...playback },
    ...(normalized !== undefined ? { label: normalized } : {}),
  }
  return videoMediaRefusal(media) ?? ok(media)
}

/** Teksten en plassholder viser: etiketten, eller standardteksten. */
export function videoDisplayLabel(media: VideoMedia): string {
  return media.label ?? DEFAULT_VIDEO_LABEL
}

/** En dyp kopi, så to soner aldri deler samme objekt. */
export function cloneVideoMedia(media: VideoMedia): VideoMedia {
  return {
    source: { ...media.source },
    playback: { ...media.playback },
    ...(media.label !== undefined ? { label: media.label } : {}),
  }
}

/** Om to videoer er den samme referansen med de samme valgene. */
export function sameVideoMedia(a: VideoMedia | null, b: VideoMedia | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.source.provider === b.source.provider &&
    a.source.videoId === b.source.videoId &&
    a.playback.startSeconds === b.playback.startSeconds &&
    a.playback.endSeconds === b.playback.endSeconds &&
    a.playback.autoplay === b.playback.autoplay &&
    a.playback.muted === b.playback.muted &&
    a.label === b.label
  )
}

/* ------------------------------------------------------------------ *
 * Adresser bygget fra en validert referanse
 * ------------------------------------------------------------------ */

/**
 * Den normaliserte lenken til videoen hos YouTube, med starttiden. Brukes til
 * «Åpne i YouTube» og som kildetekst; alltid bygget fra id-en, aldri fra det
 * brukeren limte inn.
 */
export function videoWatchUrl(media: VideoMedia): string {
  const url = new URL(videoSourceUrl(media.source))
  if (media.playback.startSeconds > 0) url.searchParams.set('t', `${media.playback.startSeconds}s`)
  return url.toString()
}

/** Den normaliserte lenken til selve videoen, uten tider – det dialogen viser ved endring. */
export function videoSourceUrl(source: VideoReference): string {
  const url = new URL('https://www.youtube.com/watch')
  url.searchParams.set('v', source.videoId)
  return url.toString()
}

/* ------------------------------------------------------------------ *
 * Opprette og endre fra en innsendt beskrivelse
 * ------------------------------------------------------------------ */

/**
 * En video slik dialogen og agenten beskriver den. Hvert felt er valgfritt ved
 * endring: et utelatt felt beholder verdien videoen har.
 */
export interface VideoInput {
  /** En vanlig delbar lenke. Påkrevd når det ikke finnes noen video fra før. */
  link?: string
  /** `null` eller tom tekst fjerner etiketten. */
  label?: string | null
  startSeconds?: number
  /** `null` betyr til videoens naturlige slutt. */
  endSeconds?: number | null
  autoplay?: boolean
  muted?: boolean
}

/**
 * Videoen en beskrivelse gir, ut fra videoen som finnes fra før (eller `null`).
 *
 * Valideres i sin helhet før noe skrives: enten blir hele beskrivelsen en
 * gyldig video, eller så avvises den og ingenting endres.
 *
 * Rekkefølgen for tidene er eksplisitt valg, så tider fra lenken, så det som
 * var lagret – men lagrede tider følger bare med når lenken er den samme
 * videoen. Et nytt tidspunkt i lenken overskriver altså aldri et tidspunkt som
 * er oppgitt uttrykkelig i samme kall. Etikett og avspillingsvalg beholdes
 * også når videoen byttes.
 */
export function resolveVideoInput(current: VideoMedia | null, input: VideoInput): Result<VideoMedia> {
  const parsed = input.link !== undefined ? parseVideoLink(input.link) : null
  if (parsed && !parsed.ok) return parsed
  const link = parsed?.value ?? null
  const source = link?.source ?? current?.source
  if (!source) return invalid('Lim inn en lenke til en YouTube-video.')

  const sameVideo = current !== null && current.source.videoId === source.videoId
  const base = sameVideo ? current.playback : DEFAULT_VIDEO_PLAYBACK
  for (const [field, value] of [
    ['startSeconds', input.startSeconds],
    ['endSeconds', input.endSeconds ?? undefined],
  ] as const) {
    if (value !== undefined && !isVideoSeconds(value)) {
      return invalid(`Tider må være hele sekunder mellom 0 og ${MAX_VIDEO_SECONDS}.`, { field })
    }
  }
  const label = input.label === undefined ? current?.label : (input.label ?? undefined)
  if (label !== undefined) {
    const refusal = videoLabelRefusal(label.trim())
    if (refusal) return refusal
  }
  return videoMedia(
    source,
    {
      startSeconds: input.startSeconds ?? link?.times.startSeconds ?? base.startSeconds,
      endSeconds:
        input.endSeconds !== undefined
          ? input.endSeconds
          : (link?.times.endSeconds ?? base.endSeconds),
      autoplay: input.autoplay ?? current?.playback.autoplay ?? DEFAULT_VIDEO_PLAYBACK.autoplay,
      muted: input.muted ?? current?.playback.muted ?? DEFAULT_VIDEO_PLAYBACK.muted,
    },
    label,
  )
}
