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
import type { VideoProvider, VideoReference } from './types'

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
  /** Om en referanse med denne leverandøren har gyldige felt. */
  isValid(source: SourceOf<P>): boolean
  /** En kopi med bare feltene referansen har, så ukjente felt aldri lagres. */
  copy(source: SourceOf<P>): SourceOf<P>
  /** Den normaliserte lenken til videoen hos leverandøren, uten tider. */
  sourceUrl(source: SourceOf<P>): string
  /** Den samme lenken, med starttiden når den er satt. */
  watchUrl(source: SourceOf<P>, startSeconds: number): string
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
 * Starttiden fra alle stedene lenken kan oppgi den. Står den flere steder, må
 * alle si det samme. `undefined` når lenken ikke sier noe.
 */
export function singleStartTime(texts: readonly string[], example: string): Result<number | undefined> {
  const starts = texts.map(parseLinkSeconds)
  if (starts.some((value) => value === null)) {
    return invalidVideo(`Starttiden i lenken er ugyldig. Bruk hele sekunder, for eksempel ${example}.`)
  }
  if (new Set(starts).size > 1) return invalidVideo('Lenken oppgir flere forskjellige starttider.')
  return ok(starts[0] ?? undefined)
}

/** Verdien av `#t=` i et fragment, eller `undefined` når fragmentet ikke er en tid. */
export function hashTime(hash: string): string | undefined {
  return /^#t=([^&]*)$/.exec(hash)?.[1]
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
