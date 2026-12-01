import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  VIDEO_APP_ORIGINS_VAR,
  VIDEO_PLAYER_ORIGIN_VAR,
  isPlayerOriginPage,
  parseOriginList,
  parsePlayerOrigin,
  playerHostAccepts,
  videoPlayerOrigin,
} from './playerOrigin'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('avspillingsvertens origin', () => {
  it('godtar en ren https-origin og lokal http', () => {
    expect(parsePlayerOrigin('https://video.slaids.no')).toBe('https://video.slaids.no')
    expect(parsePlayerOrigin('https://video.slaids.no/')).toBe('https://video.slaids.no')
    expect(parsePlayerOrigin('http://localhost:5174')).toBe('http://localhost:5174')
    expect(parsePlayerOrigin('http://127.0.0.1:4174')).toBe('http://127.0.0.1:4174')
  })

  it('avviser alt som ikke er en ren origin', () => {
    for (const value of [
      '',
      'video.slaids.no',
      'http://video.slaids.no',
      'https://video.slaids.no/video-player.html',
      'https://user:pw@video.slaids.no',
      'https://video.slaids.no?x=1',
      'https://video.slaids.no#x',
      'javascript:alert(1)',
    ]) {
      expect(parsePlayerOrigin(value), value).toBeNull()
    }
  })

  it('regner en origin lik appens egen som ikke satt', () => {
    vi.stubEnv(VIDEO_PLAYER_ORIGIN_VAR, 'https://video.slaids.no')
    expect(videoPlayerOrigin('https://slaids.no')).toBe('https://video.slaids.no')
    expect(videoPlayerOrigin('https://video.slaids.no')).toBeNull()
    expect(isPlayerOriginPage('https://video.slaids.no')).toBe(true)
    expect(isPlayerOriginPage('https://slaids.no')).toBe(false)
  })

  it('spiller ikke av inne i appen når ingenting er satt', () => {
    vi.stubEnv(VIDEO_PLAYER_ORIGIN_VAR, '')
    expect(videoPlayerOrigin('https://slaids.no')).toBeNull()
    expect(isPlayerOriginPage('https://slaids.no')).toBe(false)
  })
})

describe('hvem avspillingsverten tjener', () => {
  it('leser en kommaliste som rene origins, uten ugyldige og dubletter', () => {
    expect(
      parseOriginList(' https://www.slaids.no, http://evil.example ,https://www.slaids.no/,,https://x.vercel.app'),
    ).toEqual(['https://www.slaids.no', 'https://x.vercel.app'])
  })

  it('godtar bare listede apper, og bare på sin egen konfigurerte origin', () => {
    vi.stubEnv(VIDEO_PLAYER_ORIGIN_VAR, 'https://video.slaids.no')
    vi.stubEnv(VIDEO_APP_ORIGINS_VAR, 'https://www.slaids.no')
    expect(playerHostAccepts('https://video.slaids.no', 'https://www.slaids.no')).toBe(true)
    expect(playerHostAccepts('https://video.slaids.no', 'https://evil.example')).toBe(false)
    expect(playerHostAccepts('https://www.slaids.no', 'https://www.slaids.no')).toBe(false)
    expect(playerHostAccepts('https://video.slaids.no', 'https://video.slaids.no')).toBe(false)
  })

  it('feiler lukket uten konfigurasjon', () => {
    vi.stubEnv(VIDEO_PLAYER_ORIGIN_VAR, '')
    vi.stubEnv(VIDEO_APP_ORIGINS_VAR, 'https://www.slaids.no')
    expect(playerHostAccepts('https://video.slaids.no', 'https://www.slaids.no')).toBe(false)
    vi.stubEnv(VIDEO_PLAYER_ORIGIN_VAR, 'https://video.slaids.no')
    vi.stubEnv(VIDEO_APP_ORIGINS_VAR, '')
    expect(playerHostAccepts('https://video.slaids.no', 'https://www.slaids.no')).toBe(false)
  })
})
