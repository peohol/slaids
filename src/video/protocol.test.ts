import { describe, expect, it } from 'vitest'
import {
  PLAYER_INIT_TYPE,
  isPlayerInit,
  parsePlayerCommand,
  parsePlayerEvent,
  playerInitMessage,
  playerStateFromCode,
} from './protocol'

const ID = 'dQw4w9WgXcQ'
const load = { type: 'load', videoId: ID, startSeconds: 10, endSeconds: 20, muted: true, play: false }

describe('avspillingsprotokollen', () => {
  it('kjenner bare sin egen init-melding', () => {
    expect(isPlayerInit(playerInitMessage())).toBe(true)
    expect(isPlayerInit({ type: PLAYER_INIT_TYPE, version: 2 })).toBe(false)
    expect(isPlayerInit({ ...playerInitMessage(), extra: 1 })).toBe(false)
    expect(isPlayerInit('slaids-video-player:init')).toBe(false)
    expect(isPlayerInit(null)).toBe(false)
  })

  it('godtar en gyldig load-kommando og de enkle kommandoene', () => {
    expect(parsePlayerCommand(load)).toEqual(load)
    expect(parsePlayerCommand({ ...load, endSeconds: null })).toEqual({ ...load, endSeconds: null })
    for (const type of ['play', 'pause', 'destroy']) expect(parsePlayerCommand({ type })).toEqual({ type })
  })

  it('avviser kommandoer med ukjente nøkler, feil id eller ugyldige tider', () => {
    expect(parsePlayerCommand({ ...load, html: '<b>' })).toBeNull()
    expect(parsePlayerCommand({ ...load, videoId: 'kort' })).toBeNull()
    expect(parsePlayerCommand({ ...load, videoId: 'videoseries' })).toBeNull()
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
    expect(parsePlayerEvent({ type: 'error', code: 150 })).toEqual({ type: 'error', code: 150 })
    expect(parsePlayerEvent({ type: 'autoplay-blocked' })).toEqual({ type: 'autoplay-blocked' })
    expect(parsePlayerEvent({ type: 'api-unavailable' })).toEqual({ type: 'api-unavailable' })
    expect(parsePlayerEvent({ type: 'state', state: 'exploded' })).toBeNull()
    expect(parsePlayerEvent({ type: 'error', code: -1 })).toBeNull()
    expect(parsePlayerEvent({ type: 'error', code: '150' })).toBeNull()
    expect(parsePlayerEvent({ type: 'ready', url: 'https://example.com' })).toBeNull()
    expect(parsePlayerEvent('ready')).toBeNull()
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
