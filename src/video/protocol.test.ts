import { describe, expect, it } from 'vitest'
import {
  PLAYER_INIT_TYPE,
  PLAYER_ERROR_REASONS,
  parsePlayerCommand,
  parsePlayerEvent,
  playerEventForVersion,
  playerInitMessage,
  playerInitVersion,
  playerStateFromCode,
  youtubeErrorReason,
} from './protocol'

const ID = 'dQw4w9WgXcQ'
const youtube = { provider: 'youtube', videoId: ID }
const vimeo = { provider: 'vimeo', videoId: '76979871', hash: '8272103f6e' }
const load = { type: 'load', source: youtube, startSeconds: 10, endSeconds: 20, muted: true, play: false }

describe('avspillingsprotokollen', () => {
  it('kjenner bare sin egen init-melding', () => {
    expect(playerInitVersion(playerInitMessage())).toBe(2)
    expect(playerInitVersion({ type: PLAYER_INIT_TYPE, version: 1 })).toBe(1)
    expect(playerInitVersion({ type: PLAYER_INIT_TYPE, version: 3 })).toBeNull()
    expect(playerInitVersion({ type: PLAYER_INIT_TYPE, version: '2' })).toBeNull()
    expect(playerInitVersion({ ...playerInitMessage(), extra: 1 })).toBeNull()
    expect(playerInitVersion('slaids-video-player:init')).toBeNull()
    expect(playerInitVersion(null)).toBeNull()
  })

  it('forstår versjon 1 (bare YouTube) i overgangen, og svarer slik den ventet', () => {
    const legacy = { type: 'load', videoId: ID, startSeconds: 10, endSeconds: 20, muted: true, play: false }
    expect(parsePlayerCommand(legacy, 1)).toEqual(load)
    expect(parsePlayerCommand(load, 1)).toBeNull()
    expect(parsePlayerCommand({ ...legacy, videoId: '76979871' }, 1)).toBeNull()
    expect(parsePlayerCommand({ ...legacy, provider: 'vimeo' }, 1)).toBeNull()
    expect(parsePlayerCommand({ type: 'pause' }, 1)).toEqual({ type: 'pause' })

    expect(playerEventForVersion({ type: 'error', reason: 'embed-blocked' }, 1)).toEqual({ type: 'error', code: 150 })
    expect(playerEventForVersion({ type: 'error', reason: 'embed-blocked' }, 2)).toEqual({
      type: 'error',
      reason: 'embed-blocked',
    })
    expect(playerEventForVersion({ type: 'ready' }, 1)).toEqual({ type: 'ready' })
    // Hver felles årsak tilbake til YouTube-koden den kom fra.
    for (const reason of PLAYER_ERROR_REASONS) {
      const legacyEvent = playerEventForVersion({ type: 'error', reason }, 1) as { code: number }
      expect(youtubeErrorReason(legacyEvent.code)).toBe(reason === 'password' ? 'unknown' : reason)
    }
  })

  it('godtar en gyldig load-kommando og de enkle kommandoene', () => {
    expect(parsePlayerCommand(load)).toEqual(load)
    expect(parsePlayerCommand({ ...load, endSeconds: null })).toEqual({ ...load, endSeconds: null })
    expect(parsePlayerCommand({ ...load, source: vimeo })).toEqual({ ...load, source: vimeo })
    const publicVimeo = { provider: 'vimeo', videoId: '76979871' }
    expect(parsePlayerCommand({ ...load, source: publicVimeo })).toEqual({ ...load, source: publicVimeo })
    for (const type of ['play', 'pause', 'destroy']) expect(parsePlayerCommand({ type })).toEqual({ type })
  })

  it('avviser kommandoer med ukjente nøkler, feil id eller ugyldige tider', () => {
    expect(parsePlayerCommand({ ...load, html: '<b>' })).toBeNull()
    expect(parsePlayerCommand({ ...load, source: { ...youtube, videoId: 'kort' } })).toBeNull()
    expect(parsePlayerCommand({ ...load, source: { ...youtube, videoId: 'videoseries' } })).toBeNull()
    expect(parsePlayerCommand({ ...load, source: { ...youtube, html: '<b>' } })).toBeNull()
    expect(parsePlayerCommand({ ...load, source: { ...vimeo, videoId: 'abc' } })).toBeNull()
    expect(parsePlayerCommand({ ...load, source: { ...vimeo, hash: 'x/../y' } })).toBeNull()
    expect(parsePlayerCommand({ ...load, source: { provider: 'dailymotion', videoId: ID } })).toBeNull()
    // Den gamle formen (versjon 1) godtas bare fra en fane som ba om versjon 1.
    expect(parsePlayerCommand({ type: 'load', videoId: ID, startSeconds: 0, endSeconds: null, muted: false, play: false })).toBeNull()
    expect(parsePlayerCommand({ ...load, startSeconds: -1 })).toBeNull()
    expect(parsePlayerCommand({ ...load, startSeconds: 1.5 })).toBeNull()
    expect(parsePlayerCommand({ ...load, endSeconds: 10 })).toBeNull()
    expect(parsePlayerCommand({ ...load, muted: 'ja' })).toBeNull()
    expect(parsePlayerCommand({ type: 'play', videoId: ID })).toBeNull()
    expect(parsePlayerCommand({ type: 'seek' })).toBeNull()
    expect(parsePlayerCommand([load])).toBeNull()
  })

  it('godtar bare kjente hendelser med riktig form', () => {
    expect(parsePlayerEvent({ type: 'ready' })).toEqual({ type: 'ready' })
    expect(parsePlayerEvent({ type: 'state', state: 'playing' })).toEqual({ type: 'state', state: 'playing' })
    expect(parsePlayerEvent({ type: 'error', reason: 'embed-blocked' })).toEqual({ type: 'error', reason: 'embed-blocked' })
    expect(parsePlayerEvent({ type: 'autoplay-blocked' })).toEqual({ type: 'autoplay-blocked' })
    expect(parsePlayerEvent({ type: 'api-unavailable' })).toEqual({ type: 'api-unavailable' })
    expect(parsePlayerEvent({ type: 'state', state: 'exploded' })).toBeNull()
    expect(parsePlayerEvent({ type: 'error', code: 150 })).toBeNull()
    expect(parsePlayerEvent({ type: 'error', reason: 'exploded' })).toBeNull()
    expect(parsePlayerEvent({ type: 'ready', url: 'https://example.com' })).toBeNull()
    expect(parsePlayerEvent('ready')).toBeNull()
  })

  it('oversetter YouTubes feilkoder til felles årsaker', () => {
    expect(youtubeErrorReason(2)).toBe('invalid')
    expect(youtubeErrorReason(5)).toBe('unsupported')
    expect(youtubeErrorReason(100)).toBe('not-found')
    expect(youtubeErrorReason(101)).toBe('embed-blocked')
    expect(youtubeErrorReason(150)).toBe('embed-blocked')
    expect(youtubeErrorReason(153)).toBe('no-referrer')
    expect(youtubeErrorReason(9999)).toBe('unknown')
    expect(youtubeErrorReason('150')).toBe('unknown')
  })

  it('oversetter YouTubes tilstandskoder', () => {
    expect(playerStateFromCode(-1)).toBe('unstarted')
    expect(playerStateFromCode(0)).toBe('ended')
    expect(playerStateFromCode(1)).toBe('playing')
    expect(playerStateFromCode(2)).toBe('paused')
    expect(playerStateFromCode(3)).toBe('buffering')
    expect(playerStateFromCode(5)).toBe('cued')
    expect(playerStateFromCode(4)).toBeNull()
  })
})
