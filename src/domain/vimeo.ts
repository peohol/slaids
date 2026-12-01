/**
 * Vimeo: hvilke lenker som er Vimeos, og hva som lagres av dem
 * (IMPLEMENTATION_PLAN.md § 26.1, etappe 1B).
 *
 * Godtar https-lenker til én video i formene Vimeo selv deler:
 *
 * - `vimeo.com/ID` og, for en unotert video, `vimeo.com/ID/NØKKEL`;
 * - `vimeo.com/channels/KANAL/ID`, `vimeo.com/groups/GRUPPE/videos/ID`,
 *   `vimeo.com/showcase/SAMLING/video/ID` (og den eldre `album/…/video/ID`);
 * - `vimeo.com/manage/videos/ID` (eierens egen lenke);
 * - innebyggingsadressen `player.vimeo.com/video/ID?h=NØKKEL`.
 *
 * Delingsnøkkelen til en unotert video (Vimeos «h», i stien eller som `h=`)
 * beholdes: uten den kan videoen ikke spilles utenfor Vimeo. Står den to
 * steder, må de være like. Start og slutt leses fra fragmentet slik Vimeo
 * deler dem (`#t=1m30s`, og for et utsnitt `#t=1m30s&end=3m10s`).
 *
 * Avviser profiler, kanaler og samlinger uten én video, direktesendinger
 * (`event/…`), gjennomgangslenker (`…/review/…`), ekstra stisegmenter og
 * etterlignede verter.
 */

import { ok, type Result } from './result'
import {
  fragmentParams,
  invalidVideo,
  linkTimes,
  paramValues,
  queryParams,
  singleLinkTime,
  type ParsedVideoLink,
  type SourceOf,
  type VideoProviderRules,
} from './videoLink'

/** Vimeos video-id: et positivt heltall, uten ledende null. */
const VIMEO_ID = /^[1-9][0-9]{0,11}$/

/** Delingsnøkkelen til en unotert video: heksadesimale tegn. */
const VIMEO_HASH = /^[0-9a-f]{6,40}$/i

/** Vertsnavnene som godtas, nøyaktig – aldri som suffiks av noe annet. */
const VIMEO_SITE_HOSTS = new Set(['vimeo.com', 'www.vimeo.com'])
const VIMEO_PLAYER_HOST = 'player.vimeo.com'

/** Om en tekst er en gyldig Vimeo-video-id. */
export function isVimeoVideoId(value: unknown): value is string {
  return typeof value === 'string' && VIMEO_ID.test(value)
}

/** Om en tekst er en gyldig delingsnøkkel for en unotert Vimeo-video. */
export function isVimeoHash(value: unknown): value is string {
  return typeof value === 'string' && VIMEO_HASH.test(value)
}

/**
 * Id-en og eventuell nøkkel stien oppgir, eller `undefined` når stien ikke er
 * én video. Et segment som står der en id skal stå, men ikke er en, gir også
 * `undefined`: det er en profil, en kanal eller noe annet enn en video.
 */
function fromPath(host: string, segments: string[]): { id: string; hash?: string } | undefined {
  const [first, second, third, fourth] = segments
  const video = (id: string | undefined, hash?: string) =>
    id !== undefined && isVimeoVideoId(id) ? { id, ...(hash !== undefined ? { hash } : {}) } : undefined

  if (host === VIMEO_PLAYER_HOST) return segments.length === 2 && first === 'video' ? video(second) : undefined
  switch (segments.length) {
    case 1:
      return video(first)
    case 2:
      return isVimeoVideoId(first) ? video(first, second) : undefined
    case 3:
      if (first === 'channels') return video(third)
      if (first === 'manage' && second === 'videos') return video(third)
      return undefined
    case 4:
      if (first === 'groups' && third === 'videos') return video(fourth)
      if ((first === 'showcase' || first === 'album') && third === 'video') return video(fourth)
      if (first === 'manage' && second === 'videos') return video(third, fourth)
      return undefined
    default:
      return undefined
  }
}

/** Nøkkelen fra stien og fra `h`, når alle steder som oppgir den, sier det samme. */
function hashFrom(pathHash: string | undefined, params: Map<string, string[]>): Result<string | undefined> {
  const hashes = [...(pathHash !== undefined ? [pathHash] : []), ...(params.get('h') ?? [])]
  if (hashes.some((hash) => !isVimeoHash(hash))) {
    return invalidVideo('Delingsnøkkelen i lenken er ugyldig. Kopier lenken på nytt fra «Del» hos Vimeo.')
  }
  if (new Set(hashes.map((hash) => hash.toLowerCase())).size > 1) {
    return invalidVideo('Lenken oppgir flere forskjellige delingsnøkler.')
  }
  return ok(hashes[0])
}

/**
 * Start og slutt slik Vimeo deler dem: i fragmentet, som `#t=1m42s&share=copy`
 * og for et utsnitt `#t=1m30s&end=3m10s&share=copy` (help.vimeo.com, «How to
 * share a segment of a video»). De samme navnene godtas i spørringen, der noen
 * kopierer dem. Står en tid begge steder, må de være like. Andre parametre i
 * fragmentet, som `share`, betyr ingenting for avspillingen og ignoreres.
 */
function timesFrom(params: Map<string, string[]>, hash: string): Result<ParsedVideoLink['times']> {
  const fragment = fragmentParams(hash)
  const start = singleLinkTime(paramValues('t', params, fragment), 'start', '#t=90 eller #t=1m30s')
  if (!start.ok) return start
  const end = singleLinkTime(paramValues('end', params, fragment), 'end', '#end=3m10s')
  if (!end.ok) return end
  return linkTimes(start.value, end.value)
}

/** Adressen til videoen hos Vimeo, med nøkkelen i stien når videoen er unotert. */
function vimeoPageUrl(source: SourceOf<'vimeo'>): URL {
  const path = source.hash ? `${source.videoId}/${source.hash}` : source.videoId
  return new URL(`https://vimeo.com/${path}`)
}

/**
 * Innebyggingsadressen Vimeos offisielle spiller lastes med, med nøkkelen som
 * `h` slik Vimeos dokumentasjon krever for unoterte videoer. Bygget fra den
 * validerte referansen; spillervalgene legges til av avspillingsverten.
 */
export function vimeoPlayerUrl(source: SourceOf<'vimeo'>): string {
  const url = new URL(`https://${VIMEO_PLAYER_HOST}/video/${source.videoId}`)
  if (source.hash) url.searchParams.set('h', source.hash)
  return url.toString()
}

export const vimeoRules: VideoProviderRules<'vimeo'> = {
  provider: 'vimeo',
  label: 'Vimeo',

  ownsHost: (host) => VIMEO_SITE_HOSTS.has(host) || host === VIMEO_PLAYER_HOST,

  parse(url, segments) {
    const first = segments[0]
    if (first === 'event' || segments.includes('review')) {
      return invalidVideo(
        first === 'event'
          ? 'Dette er en direktesending. Slaids kan bare vise en vanlig Vimeo-video.'
          : 'Dette er en gjennomgangslenke. Bruk lenken fra «Del» hos Vimeo.',
      )
    }
    const path = fromPath(url.hostname, segments)
    if (!path) return invalidVideo('Lenken peker ikke på én bestemt video. Bruk lenken fra «Del» hos Vimeo.')
    const params = queryParams(url)
    const hash = hashFrom(path.hash, params)
    if (!hash.ok) return hash
    const times = timesFrom(params, url.hash)
    if (!times.ok) return times
    const source: SourceOf<'vimeo'> = {
      provider: 'vimeo',
      videoId: path.id,
      ...(hash.value !== undefined ? { hash: hash.value } : {}),
    }
    return ok({ source, times: times.value })
  },

  isValid: (source) => isVimeoVideoId(source.videoId) && (source.hash === undefined || isVimeoHash(source.hash)),

  copy: (source) => ({
    provider: 'vimeo',
    videoId: source.videoId,
    ...(source.hash !== undefined ? { hash: source.hash } : {}),
  }),

  hasAccessKey: (source) => source.hash !== undefined,

  linkGrantsAccess: (source) => source.hash !== undefined,

  player: 'api',

  id: (source) => source.videoId,

  sourceUrl: (source) => vimeoPageUrl(source).toString(),

  watchUrl(source, startSeconds) {
    const url = vimeoPageUrl(source)
    if (startSeconds > 0) url.hash = `t=${startSeconds}s`
    return url.toString()
  },
}
