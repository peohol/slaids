/**
 * Byggeklossene for å lese en videolenke, felles for alle leverandører
 * (IMPLEMENTATION_PLAN.md § 26.1, etappe 1A og 1B).
 *
 * Her står det som ikke avhenger av hvem videoen ligger hos: hva et gyldig
 * tidspunkt er, hvordan sti og spørring deles opp, og formen hver leverandørs
 * regler har (`VideoProviderRules`). Selve leverandørene står i `youtube.ts`
 * og `vimeo.ts`, og `video.ts` velger blant dem. Alt er ren tekstbehandling
 * uten nettverk.
 */

import { err, ok, type Refusal, type Result } from './result'
import type { HostVideoProvider, VideoProvider, VideoReference } from './types'

/**
 * Det største tidspunktet som godtas, i sekunder: 99 timer. Langt over enhver
 * video og langt under det som kan gi avrundingsfeil.
 */
export const MAX_VIDEO_SECONDS = 99 * 3600

/** Det en innlimt lenke gir: videoen og de tidene lenken selv oppgir. */
export interface ParsedVideoLink {
  source: VideoReference
  /** Tidene lenken oppgir. Fraværende felt betyr at lenken ikke sa noe om dem. */
  times: { startSeconds?: number; endSeconds?: number }
}

/** Referansen til én bestemt leverandør. */
export type SourceOf<P extends VideoProvider> = Extract<VideoReference, { provider: P }>

/**
 * Det Slaids vet om én leverandør: hvilke lenker som er dens, hva en gyldig
 * referanse er, og hvilke adresser som bygges fra den. Alle adresser bygges
 * fra den validerte referansen, aldri fra det brukeren limte inn.
 */
export interface VideoProviderRules<P extends VideoProvider> {
  provider: P
  /** Navnet slik brukeren ser det. */
  label: string
  /** Om vertsnavnet er et av leverandørens, nøyaktig – aldri som suffiks. */
  ownsHost(host: string): boolean
  /**
   * Tolk en lenke som allerede er kontrollert for skjema, brukerinfo og port,
   * og hvis vert leverandøren eier. `segments` er stiens deler.
   */
  parse(url: URL, segments: string[]): Result<ParsedVideoLink>
  /** Videoens id hos leverandøren (YouTubes og Vimeos video-id, Drives fil-id). */
  id(source: SourceOf<P>): string
  /** Om en referanse med denne leverandøren har gyldige felt. */
  isValid(source: SourceOf<P>): boolean
  /** En kopi med bare feltene referansen har, så ukjente felt aldri lagres. */
  copy(source: SourceOf<P>): SourceOf<P>
  /**
   * Om referansen har en egen tilgangsnøkkel fra lenken (Vimeos «h» for en
   * unotert video). Nøkkelen lagres og følger med til alle som får
   * presentasjonen, så forfatteren må få vite det.
   */
  hasAccessKey(source: SourceOf<P>): boolean
  /**
   * Om den lagrede lenken i seg selv gir tilgang til videoen for den som
   * finner den: en unotert Vimeo-video med nøkkel, og enhver Drive-fil delt
   * med «Alle med linken» (fil-id-en er nok). Da må forfatteren få vite at
   * lenken følger med presentasjonen.
   */
  linkGrantsAccess(source: SourceOf<P>): boolean
  /** Den normaliserte lenken til videoen hos leverandøren, uten tider. */
  sourceUrl(source: SourceOf<P>): string
  /** Den samme lenken, med starttiden når den er satt. */
  watchUrl(source: SourceOf<P>, startSeconds: number): string
  /**
   * Hvordan videoen spilles av i Slaids. `api`: i den isolerte
   * avspillingsverten, styrt gjennom leverandørens spiller-API, så start,
   * slutt, automatisk start og lyd av kan velges. `embed`: leverandørens egen
   * spiller i en ramme, som Slaids ikke kan styre; videoen har da alltid
   * standardvalgene, og dialogen og agenten tilbyr dem ikke – Slaids viser
   * aldri innstillinger den ikke kan håndheve.
   */
  player: P extends HostVideoProvider ? 'api' : 'embed'
}

export function invalidVideo(message: string, details?: Record<string, unknown>): Refusal {
  return err('INVALID_VIDEO', message, details)
}

/** Om et tall er et gyldig tidspunkt: helt, endelig, ikke-negativt og innenfor grensen. */
export function isVideoSeconds(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= MAX_VIDEO_SECONDS
  )
}

export function checkedSeconds(value: number): number | null {
  return isVideoSeconds(value) ? value : null
}

/** Et tidspunkt skrevet som bare hele sekunder (`90`), eller `null`. */
export function parsePlainSeconds(value: string): number | null {
  return /^\d{1,9}$/.test(value) ? checkedSeconds(Number(value)) : null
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

/** Hvordan en tid omtales i en avvisning. */
const TIME_WORDS = {
  start: { name: 'Starttiden', plural: 'starttider' },
  end: { name: 'Sluttiden', plural: 'sluttider' },
} as const

/**
 * Én tid fra alle stedene lenken kan oppgi den. Står den flere steder, må alle
 * si det samme. `undefined` når lenken ikke sier noe. `example` viser formen
 * leverandøren bruker; `parse` er formene den godtar.
 */
export function singleLinkTime(
  texts: readonly string[],
  kind: keyof typeof TIME_WORDS,
  example: string,
  parse: (text: string) => number | null = parseLinkSeconds,
): Result<number | undefined> {
  const words = TIME_WORDS[kind]
  const values = texts.map(parse)
  if (values.some((value) => value === null)) {
    return invalidVideo(`${words.name} i lenken er ugyldig. Bruk hele sekunder, for eksempel ${example}.`)
  }
  if (new Set(values).size > 1) return invalidVideo(`Lenken oppgir flere forskjellige ${words.plural}.`)
  return ok(values[0] ?? undefined)
}

/** Start og slutt som lenken oppga dem, når slutten kommer etter starten. */
export function linkTimes(start: number | undefined, end: number | undefined): Result<ParsedVideoLink['times']> {
  const times: ParsedVideoLink['times'] = {}
  if (start !== undefined) times.startSeconds = start
  if (end !== undefined) times.endSeconds = end
  return timeOrderRefusal(start ?? 0, end ?? null) ?? ok(times)
}

/**
 * Parametrene i et fragment som `#t=1m42s&share=copy`, med alle verdier per
 * navn som i `queryParams`. Et fragment som ikke har formen `navn=verdi`, gir
 * ingen parametre.
 */
export function fragmentParams(hash: string): Map<string, string[]> {
  const params = new Map<string, string[]>()
  const text = hash.replace(/^#/, '')
  if (!text.includes('=')) return params
  for (const [key, value] of new URLSearchParams(text)) params.set(key, [...(params.get(key) ?? []), value])
  return params
}

/** Alle verdiene til `name`, først fra spørringen og så fra fragmentet. */
export function paramValues(name: string, ...sources: Map<string, string[]>[]): string[] {
  return sources.flatMap((params) => params.get(name) ?? [])
}

export function timeOrderRefusal(start: number, end: number | null): Refusal | null {
  if (end !== null && end <= start) {
    return invalidVideo('Sluttiden må være etter starttiden.', { startSeconds: start, endSeconds: end })
  }
  return null
}

/**
 * Stiens segmenter, eller `null` for en sti med tomme segmenter midt i.
 * Én avsluttende skråstrek godtas.
 */
export function pathSegments(pathname: string): string[] | null {
  const trimmed = pathname.replace(/^\/|\/$/g, '')
  if (trimmed === '') return []
  const segments = trimmed.split('/')
  return segments.some((segment) => segment === '') ? null : segments
}

/** Alle verdier per parameter, så dupliserte parametre kan oppdages. */
export function queryParams(url: URL): Map<string, string[]> {
  const params = new Map<string, string[]>()
  for (const [key, value] of url.searchParams) params.set(key, [...(params.get(key) ?? []), value])
  return params
}
