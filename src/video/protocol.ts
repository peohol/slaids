/**
 * Meldingene mellom Slaids og den isolerte avspillingsverten for YouTube
 * (IMPLEMENTATION_PLAN.md § 26.1, 1A.0 og 1A.3).
 *
 * Avspillingsverten er en liten side på en egen origin (`playerOrigin.ts`) som
 * laster Googles offisielle IFrame Player API. Den kan ikke lese Slaids'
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

/** Den ene meldingen som går via `postMessage`, med porten som overføres. */
// De samme reglene som for en lagret video, så de to sidene aldri kan være uenige.
import { isVideoSeconds, isYouTubeVideoId } from '../domain/video'

export const PLAYER_INIT_TYPE = 'slaids-video-player:init'
export const PLAYER_PROTOCOL_VERSION = 1


/** Kommandoer fra Slaids til verten. */
export type PlayerCommand =
  | {
      type: 'load'
      videoId: string
      startSeconds: number
      endSeconds: number | null
      muted: boolean
      /** Start avspilling så snart spilleren er klar. */
      play: boolean
    }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'destroy' }

/** YouTubes egne tilstander, med navn. */
export const PLAYER_STATES = ['unstarted', 'ended', 'playing', 'paused', 'buffering', 'cued'] as const
export type PlayerState = (typeof PLAYER_STATES)[number]

/** Hendelser fra verten til Slaids. */
export type PlayerEvent =
  | { type: 'ready' }
  | { type: 'state'; state: PlayerState }
  | { type: 'error'; code: number }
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
      if (!hasOnlyKeys(value, ['type', 'videoId', 'startSeconds', 'endSeconds', 'muted', 'play'])) return null
      const { videoId, startSeconds, endSeconds, muted, play } = value
      if (!isYouTubeVideoId(videoId)) return null
      if (!isVideoSeconds(startSeconds)) return null
      if (endSeconds !== null && !(isVideoSeconds(endSeconds) && endSeconds > startSeconds)) return null
      if (typeof muted !== 'boolean' || typeof play !== 'boolean') return null
      return { type: 'load', videoId, startSeconds, endSeconds, muted, play }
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
      return hasOnlyKeys(value, ['type', 'code']) &&
        typeof value.code === 'number' &&
        Number.isInteger(value.code) &&
        value.code >= 0 &&
        value.code < 10_000
        ? { type: 'error', code: value.code }
        : null
    default:
      return null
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
