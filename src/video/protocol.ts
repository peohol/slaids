/**
 * Meldingene mellom Slaids og den isolerte avspillingsverten for video
 * (IMPLEMENTATION_PLAN.md § 26.1, 1A.0, 1A.3 og 1B).
 *
 * Avspillingsverten er en liten side på en egen origin (`playerOrigin.ts`) som
 * laster leverandørens offisielle spiller-API (YouTubes IFrame Player API eller
 * Vimeos Player SDK). Den kan ikke lese Slaids'
 * dokument, delingstoken, innlogging eller lagring. Slaids og verten snakker
 * bare gjennom én `MessageChannel` som Slaids oppretter og sender til verten
 * én gang, adressert til vertens eksakte origin. Verten godtar bare den første
 * slike meldingen fra sitt eget foreldervindu; alt etterpå går over porten.
 *
 * Begge sider validerer hver melding her, med de samme reglene: kjente typer,
 * kjente felt og gyldige verdier. Ingen generell meldingsbro, ingen
 * evaluering og ingen autentisering går over kanalen.
 *
 * Modulen er ren og uten DOM, så den kan importeres både av appen og av verten.
 */

// De samme reglene som for en lagret video, så de to sidene aldri kan være uenige.
import type { VideoReference } from '../domain/types'
import { copyVideoSource, isValidVideoSource, isVideoSeconds } from '../domain/video'

/** Den ene meldingen som går via `postMessage`, med porten som overføres. */
export const PLAYER_INIT_TYPE = 'slaids-video-player:init'
/** Versjon 2: lastekommandoen bærer hele referansen, med leverandør (1B). */
export const PLAYER_PROTOCOL_VERSION = 2


/** Kommandoer fra Slaids til verten. */
export type PlayerCommand =
  | {
      type: 'load'
      source: VideoReference
      startSeconds: number
      endSeconds: number | null
      muted: boolean
      /** Start avspilling så snart spilleren er klar. */
      play: boolean
    }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'destroy' }

/**
 * Hvorfor en video ikke kan spilles, felles for leverandørene. Verten
 * oversetter leverandørens egne koder hit, så appen har én liste å forklare.
 */
export const PLAYER_ERROR_REASONS = [
  /** Leverandøren godtok ikke referansen. */
  'invalid',
  /** Videoen kan ikke spilles i denne nettleseren. */
  'unsupported',
  /** Videoen finnes ikke, eller den er privat. */
  'not-found',
  /** Innebygging er ikke tillatt her (av eieren eller leverandøren). */
  'embed-blocked',
  /** Leverandøren fikk ikke vite hvor videoen vises fra. */
  'no-referrer',
  /** Videoen er beskyttet med passord. */
  'password',
  'unknown',
] as const
export type PlayerErrorReason = (typeof PLAYER_ERROR_REASONS)[number]

/** Avspillingstilstandene, med navn (YouTubes egne, og Vimeos oversatt til dem). */
export const PLAYER_STATES = ['unstarted', 'ended', 'playing', 'paused', 'buffering', 'cued'] as const
export type PlayerState = (typeof PLAYER_STATES)[number]

/** Hendelser fra verten til Slaids. */
export type PlayerEvent =
  | { type: 'ready' }
  | { type: 'state'; state: PlayerState }
  | { type: 'error'; reason: PlayerErrorReason }
  | { type: 'autoplay-blocked' }
  /** API-klienten kunne ikke lastes (blokkert, frakoblet eller tidsavbrudd). */
  | { type: 'api-unavailable' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key))
}

/** Om en melding er den ene init-meldingen. */
export function isPlayerInit(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ['type', 'version']) &&
    value.type === PLAYER_INIT_TYPE &&
    value.version === PLAYER_PROTOCOL_VERSION
  )
}

export function playerInitMessage(): { type: string; version: number } {
  return { type: PLAYER_INIT_TYPE, version: PLAYER_PROTOCOL_VERSION }
}

/** En kommando slik verten godtar den, eller `null`. */
export function parsePlayerCommand(value: unknown): PlayerCommand | null {
  if (!isRecord(value)) return null
  switch (value.type) {
    case 'load': {
      if (!hasOnlyKeys(value, ['type', 'source', 'startSeconds', 'endSeconds', 'muted', 'play'])) return null
      const { source, startSeconds, endSeconds, muted, play } = value
      if (!isRecord(source) || !hasOnlyKeys(source, ['provider', 'videoId', 'hash'])) return null
      if (!isValidVideoSource(source)) return null
      if (!isVideoSeconds(startSeconds)) return null
      if (endSeconds !== null && !(isVideoSeconds(endSeconds) && endSeconds > startSeconds)) return null
      if (typeof muted !== 'boolean' || typeof play !== 'boolean') return null
      return { type: 'load', source: copyVideoSource(source), startSeconds, endSeconds, muted, play }
    }
    case 'play':
    case 'pause':
    case 'destroy':
      return hasOnlyKeys(value, ['type']) ? { type: value.type } : null
    default:
      return null
  }
}

/** En hendelse slik Slaids godtar den, eller `null`. */
export function parsePlayerEvent(value: unknown): PlayerEvent | null {
  if (!isRecord(value)) return null
  switch (value.type) {
    case 'ready':
    case 'autoplay-blocked':
    case 'api-unavailable':
      return hasOnlyKeys(value, ['type']) ? { type: value.type } : null
    case 'state':
      return hasOnlyKeys(value, ['type', 'state']) &&
        PLAYER_STATES.includes(value.state as PlayerState)
        ? { type: 'state', state: value.state as PlayerState }
        : null
    case 'error':
      return hasOnlyKeys(value, ['type', 'reason']) &&
        PLAYER_ERROR_REASONS.includes(value.reason as PlayerErrorReason)
        ? { type: 'error', reason: value.reason as PlayerErrorReason }
        : null
    default:
      return null
  }
}

/**
 * YouTubes feilkoder (developers.google.com/youtube/iframe_api_reference#onError)
 * som felles årsak.
 */
export function youtubeErrorReason(code: unknown): PlayerErrorReason {
  switch (code) {
    case 2:
      return 'invalid'
    case 5:
      return 'unsupported'
    case 100:
      return 'not-found'
    case 101:
    case 150:
      return 'embed-blocked'
    case 153:
      return 'no-referrer'
    default:
      return 'unknown'
  }
}

/** YouTubes tallkoder for tilstand (`YT.PlayerState`), oversatt til navn. */
export function playerStateFromCode(code: number): PlayerState | null {
  switch (code) {
    case -1:
      return 'unstarted'
    case 0:
      return 'ended'
    case 1:
      return 'playing'
    case 2:
      return 'paused'
    case 3:
      return 'buffering'
    case 5:
      return 'cued'
    default:
      return null
  }
}
