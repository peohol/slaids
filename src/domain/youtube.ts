/**
 * YouTube: hvilke lenker som er YouTubes, og hva som lagres av dem
 * (IMPLEMENTATION_PLAN.md § 26.1, etappe 1A).
 *
 * Godtar https-lenker til én video i de vanlige formene – `watch?v=`,
 * `youtu.be/`, `shorts/`, `live/` og `embed/` – på et fast sett av vertsnavn.
 * Avviser ekstra stisegmenter, spillelister alene, kanaler, søk og tvetydige
 * id-er eller tider. Delingsstøy som `si` og `list` på en gyldig enkeltvideo
 * godtas, men lagres ikke.
 */

import { ok, type Result } from './result'
import {
  checkedSeconds,
  hashTime,
  invalidVideo,
  queryParams,
  singleStartTime,
  timeOrderRefusal,
  type ParsedVideoLink,
  type VideoProviderRules,
} from './videoLink'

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

/** Om en tekst er en gyldig YouTube-video-id. */
export function isYouTubeVideoId(value: unknown): value is string {
  return typeof value === 'string' && YOUTUBE_ID.test(value) && !RESERVED_YOUTUBE_IDS.has(value)
}

/**
 * Id-en stien oppgir: en streng når stien selv navngir videoen, `null` når
 * id-en skal stå i `v` (bare `/watch`), og `undefined` når stien ikke er en
 * videoside.
 */
function idFromPath(host: string, segments: string[]): string | null | undefined {
  if (host === YOUTUBE_SHORT_HOST) return segments.length === 1 ? segments[0] : undefined
  if (host === YOUTUBE_NOCOOKIE_HOST) {
    return segments.length === 2 && segments[0] === 'embed' ? segments[1] : undefined
  }
  if (segments.length === 1 && segments[0] === 'watch') return null
  if (segments.length === 2 && YOUTUBE_ID_PATHS.has(segments[0])) return segments[1]
  return undefined
}

/**
 * Start og slutt slik lenken oppgir dem. Start kan stå som `t` eller `start`
 * (og som `#t=` i eldre lenker). Slutt er YouTubes dokumenterte `end`, i hele
 * sekunder.
 */
function timesFrom(params: Map<string, string[]>, hash: string): Result<ParsedVideoLink['times']> {
  const startTexts = [...(params.get('t') ?? []), ...(params.get('start') ?? [])]
  const fromHash = hashTime(hash)
  if (fromHash !== undefined) startTexts.push(fromHash)
  const start = singleStartTime(startTexts, 't=90 eller t=1m30s')
  if (!start.ok) return start

  const ends = (params.get('end') ?? []).map((value) =>
    /^\d{1,9}$/.test(value) ? checkedSeconds(Number(value)) : null,
  )
  if (ends.some((value) => value === null)) {
    return invalidVideo('Sluttiden i lenken er ugyldig. Den må være hele sekunder.')
  }
  if (new Set(ends).size > 1) return invalidVideo('Lenken oppgir flere forskjellige sluttider.')

  const times: ParsedVideoLink['times'] = {}
  if (start.value !== undefined) times.startSeconds = start.value
  if (ends[0] !== undefined && ends[0] !== null) times.endSeconds = ends[0]
  return timeOrderRefusal(times.startSeconds ?? 0, times.endSeconds ?? null) ?? ok(times)
}

export const youtubeRules: VideoProviderRules<'youtube'> = {
  provider: 'youtube',
  label: 'YouTube',

  ownsHost: (host) => YOUTUBE_SITE_HOSTS.has(host) || host === YOUTUBE_SHORT_HOST || host === YOUTUBE_NOCOOKIE_HOST,

  parse(url, segments) {
    const fromPath = idFromPath(url.hostname, segments)
    if (fromPath === undefined) {
      return invalidVideo('Lenken peker ikke på én bestemt video. Bruk lenken fra «Del» under videoen.')
    }
    const params = queryParams(url)
    const vValues = params.get('v') ?? []
    if (new Set(vValues).size > 1) return invalidVideo('Lenken nevner flere forskjellige videoer.')
    const fromQuery = vValues[0]

    if (fromPath === null && fromQuery === undefined) {
      return invalidVideo(
        params.has('list')
          ? 'Dette er en spilleliste. Slaids kan bare vise én video – åpne videoen og kopier lenken til den.'
          : 'Lenken peker ikke på én bestemt video.',
      )
    }
    if (fromPath !== null && fromQuery !== undefined && fromQuery !== fromPath) {
      return invalidVideo('Lenken nevner flere forskjellige videoer.')
    }
    const videoId = fromPath ?? fromQuery
    if (!videoId || !isYouTubeVideoId(videoId)) {
      return invalidVideo('Lenken inneholder ikke en gyldig YouTube-video-id.')
    }
    const times = timesFrom(params, url.hash)
    if (!times.ok) return times
    return ok({ source: { provider: 'youtube', videoId }, times: times.value })
  },

  isValid: (source) => isYouTubeVideoId(source.videoId),

  copy: (source) => ({ provider: 'youtube', videoId: source.videoId }),

  sourceUrl(source) {
    const url = new URL('https://www.youtube.com/watch')
    url.searchParams.set('v', source.videoId)
    return url.toString()
  },

  watchUrl(source, startSeconds) {
    const url = new URL(youtubeRules.sourceUrl(source))
    if (startSeconds > 0) url.searchParams.set('t', `${startSeconds}s`)
    return url.toString()
  },
}
