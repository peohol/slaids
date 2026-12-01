/**
 * Videolenker og lagrede videoer (§ 26.1, 1A.1 og 1B).
 *
 * Regelen som testes: alle godkjente lenkeformer gir den samme id-en, alt annet
 * avvises med en melding i stedet for å bli «reparert», og det som lagres er
 * leverandør + id + valg – aldri det som ble limt inn.
 */

import { describe, expect, it } from 'vitest'
import { migratePresentation } from './migrations'
import { createPresentation, createVideoSlide } from './presentation'
import { CURRENT_SCHEMA_VERSION, validatePresentation } from './schema'
import { findPresentationIssues, findSlideIssues } from './validation'
import {
  DEFAULT_VIDEO_PLAYBACK,
  MAX_VIDEO_SECONDS,
  VIDEO_LABEL_MAX_LENGTH,
  formatTimecode,
  parseLinkSeconds,
  parseTimecode,
  parseVideoLink,
  resolveVideoInput,
  videoMedia,
  videoMediaRefusal,
  videoWatchUrl,
  videoSourceId,
} from './video'
import type { Presentation, VideoMedia } from './types'

const ID = 'M7lc1UVf-VE'

function parsed(link: string) {
  const result = parseVideoLink(link)
  if (!result.ok) throw new Error(`${link}: ${result.error.message}`)
  return result.value
}

function refused(link: string): string {
  const result = parseVideoLink(link)
  if (result.ok) throw new Error(`Forventet at ${link} ble avvist.`)
  expect(result.error.code).toBe('INVALID_VIDEO')
  return result.error.message
}

function media(overrides: Partial<VideoMedia['playback']> = {}, label?: string): VideoMedia {
  const result = videoMedia({ provider: 'youtube', videoId: ID }, overrides, label)
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

describe('parseVideoLink', () => {
  const accepted = [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/watch?feature=share&v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}/`,
    `https://youtu.be/${ID}?si=abcDEF123`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/watch?v=${ID}&list=PL123&index=4`,
    `  https://youtu.be/${ID}  `,
    `youtu.be/${ID}`,
    `www.youtube.com/watch?v=${ID}`,
    `https://WWW.YOUTUBE.COM/watch?v=${ID}`,
    `https://www.youtube.com:443/watch?v=${ID}`,
  ]

  it.each(accepted)('gir samme id for %s', (link) => {
    const result = parsed(link)
    expect(result.source).toEqual({ provider: 'youtube', videoId: ID })
  })

  it('lagrer ikke delingsstøy eller spillelister', () => {
    const result = parsed(`https://www.youtube.com/watch?v=${ID}&list=PL1&si=x&pp=y`)
    expect(Object.keys(result.source).sort()).toEqual(['provider', 'videoId'])
    expect(result.times).toEqual({})
  })

  it.each([
    ['http://www.youtube.com/watch?v=' + ID, 'https'],
    ['javascript:alert(1)', 'https'],
    ['ftp://youtu.be/' + ID, 'https'],
    [`https://user:pw@www.youtube.com/watch?v=${ID}`, 'brukernavn'],
    [`https://www.youtube.com:8443/watch?v=${ID}`, 'port'],
    [`https://www.youtube.com.evil.example/watch?v=${ID}`, 'Slaids kan vise videoer fra'],
    [`https://evilyoutube.com/watch?v=${ID}`, 'Slaids kan vise videoer fra'],
    [`https://youtube.co/watch?v=${ID}`, 'Slaids kan vise videoer fra'],
    [`https://youtube-nocookie.com/embed/${ID}`, 'Slaids kan vise videoer fra'],
    [`https://music.youtube.com/watch?v=${ID}`, 'Slaids kan vise videoer fra'],
    [`https://dailymotion.com/video/x123`, 'Slaids kan vise videoer fra'],
    [`https://www.youtube.com/watch/${ID}`, 'én bestemt video'],
    [`https://www.youtube.com/embed/${ID}/extra`, 'én bestemt video'],
    [`https://youtu.be/${ID}/extra`, 'én bestemt video'],
    [`https://www.youtube-nocookie.com/watch?v=${ID}`, 'én bestemt video'],
    ['https://www.youtube.com/@kanal', 'én bestemt video'],
    ['https://www.youtube.com/channel/UC123', 'én bestemt video'],
    ['https://www.youtube.com/results?search_query=katt', 'én bestemt video'],
    ['https://www.youtube.com/playlist?list=PL123', 'én bestemt video'],
    ['https://www.youtube.com/watch?list=PL123', 'spilleliste'],
    ['https://www.youtube.com/embed/videoseries?list=PL123', 'gyldig'],
    ['https://www.youtube.com/watch?v=abc', 'gyldig'],
    ['https://www.youtube.com/watch?v=M7lc1UVf-VE!', 'gyldig'],
    [`https://www.youtube.com/watch?v=${ID}&v=aaaaaaaaaaa`, 'flere'],
    [`https://www.youtube.com/embed/${ID}?v=aaaaaaaaaaa`, 'flere'],
    [`<iframe src="https://www.youtube.com/embed/${ID}"></iframe>`, 'innebyggingskoden'],
    ['', 'Lim inn'],
    ['   ', 'Lim inn'],
    ['ikke en lenke', 'mellomrom'],
  ])('avviser %s', (link, fragment) => {
    expect(refused(link)).toContain(fragment)
  })

  it('godtar like dupliserte id-er', () => {
    expect(videoSourceId(parsed(`https://www.youtube.com/watch?v=${ID}&v=${ID}`).source)).toBe(ID)
  })

  it('leser start fra t, start og #t', () => {
    expect(parsed(`https://youtu.be/${ID}?t=90`).times).toEqual({ startSeconds: 90 })
    expect(parsed(`https://youtu.be/${ID}?t=90s`).times).toEqual({ startSeconds: 90 })
    expect(parsed(`https://youtu.be/${ID}?t=1h2m3s`).times).toEqual({ startSeconds: 3723 })
    expect(parsed(`https://www.youtube.com/embed/${ID}?start=12&end=40`).times).toEqual({
      startSeconds: 12,
      endSeconds: 40,
    })
    expect(parsed(`https://www.youtube.com/watch?v=${ID}#t=2m`).times).toEqual({ startSeconds: 120 })
    expect(parsed(`https://youtu.be/${ID}?t=30&start=30`).times).toEqual({ startSeconds: 30 })
  })

  it.each([
    [`https://youtu.be/${ID}?t=-5`, 'Starttiden'],
    [`https://youtu.be/${ID}?t=1.5`, 'Starttiden'],
    [`https://youtu.be/${ID}?t=abc`, 'Starttiden'],
    [`https://youtu.be/${ID}?t=10&t=20`, 'flere forskjellige starttider'],
    [`https://youtu.be/${ID}?t=10&start=20`, 'flere forskjellige starttider'],
    [`https://www.youtube.com/embed/${ID}?end=1m`, 'Sluttiden'],
    [`https://www.youtube.com/embed/${ID}?end=5&end=6`, 'flere forskjellige sluttider'],
    [`https://www.youtube.com/embed/${ID}?start=40&end=40`, 'etter starttiden'],
    [`https://www.youtube.com/embed/${ID}?start=40&end=10`, 'etter starttiden'],
    [`https://youtu.be/${ID}?t=${MAX_VIDEO_SECONDS + 1}`, 'Starttiden'],
  ])('avviser tvetydige eller ugyldige tider i %s', (link, fragment) => {
    expect(refused(link)).toContain(fragment)
  })
})

describe('tidskoder', () => {
  it('leser og skriver de samme formene', () => {
    for (const seconds of [0, 5, 59, 60, 75, 3599, 3600, 3723, 36000]) {
      expect(parseTimecode(formatTimecode(seconds))).toBe(seconds)
    }
    expect(formatTimecode(75)).toBe('1:15')
    expect(formatTimecode(3723)).toBe('1:02:03')
  })

  it('avviser ugyldige tidskoder i stedet for å gjette', () => {
    for (const text of ['', '1:60', '1:2:3:4', '-1', '1.5', 'ett minutt', '1:', ':30']) {
      expect(parseTimecode(text)).toBeNull()
    }
  })

  it('godtar bare hele sekunder i lenker', () => {
    expect(parseLinkSeconds('0')).toBe(0)
    expect(parseLinkSeconds('2m')).toBe(120)
    expect(parseLinkSeconds('')).toBeNull()
    expect(parseLinkSeconds('1e3')).toBeNull()
  })
})

describe('lagret video', () => {
  it('har trygge standardvalg', () => {
    expect(media().playback).toEqual(DEFAULT_VIDEO_PLAYBACK)
    expect(DEFAULT_VIDEO_PLAYBACK).toEqual({
      startSeconds: 0,
      endSeconds: null,
      autoplay: false,
      muted: false,
    })
  })

  it('avviser ugyldige referanser og tider uten å reparere dem', () => {
    const valid = media()
    const cases: VideoMedia[] = [
      { ...valid, source: { provider: 'youtube', videoId: 'kort' } },
      { ...valid, source: { provider: 'youtube', videoId: 'videoseries' } },
      { ...valid, playback: { ...valid.playback, startSeconds: -1 } },
      { ...valid, playback: { ...valid.playback, startSeconds: 1.5 } },
      { ...valid, playback: { ...valid.playback, startSeconds: Number.NaN } },
      { ...valid, playback: { ...valid.playback, startSeconds: 10, endSeconds: 10 } },
      { ...valid, playback: { ...valid.playback, endSeconds: Infinity } },
      { ...valid, label: 'x'.repeat(VIDEO_LABEL_MAX_LENGTH + 1) },
      { ...valid, label: 'to\nlinjer' },
    ]
    for (const entry of cases) expect(videoMediaRefusal(entry)?.error.code).toBe('INVALID_VIDEO')
  })

  it('trimmer etiketten og dropper en tom', () => {
    expect(media({}, '  Min   video ').label).toBe('Min video')
    expect('label' in media({}, '   ')).toBe(false)
  })

  it('bygger lenken til YouTube fra id-en, ikke fra det som ble limt inn', () => {
    expect(videoWatchUrl(media())).toBe(`https://www.youtube.com/watch?v=${ID}`)
    expect(videoWatchUrl(media({ startSeconds: 90 }))).toBe(`https://www.youtube.com/watch?v=${ID}&t=90s`)
  })
})

describe('resolveVideoInput', () => {
  it('krever en lenke når det ikke finnes noen video', () => {
    expect(resolveVideoInput(null, {}).ok).toBe(false)
  })

  it('lar eksplisitte tider gå foran tider fra lenken', () => {
    const result = resolveVideoInput(null, { link: `https://youtu.be/${ID}?t=30`, startSeconds: 5 })
    expect(result.ok && result.value.playback.startSeconds).toBe(5)
    const fromLink = resolveVideoInput(null, { link: `https://youtu.be/${ID}?t=30` })
    expect(fromLink.ok && fromLink.value.playback.startSeconds).toBe(30)
  })

  it('beholder utelatte felt ved endring', () => {
    const current = media({ startSeconds: 10, endSeconds: 20, autoplay: true, muted: true }, 'Klipp')
    const result = resolveVideoInput(current, { muted: false })
    expect(result.ok && result.value).toEqual({
      ...current,
      playback: { ...current.playback, muted: false },
    })
  })

  it('nullstiller tidene når lenken byttes til en annen video, men beholder valg og etikett', () => {
    const current = media({ startSeconds: 10, endSeconds: 20, autoplay: true }, 'Klipp')
    const result = resolveVideoInput(current, { link: 'https://youtu.be/aaaaaaaaaaa' })
    expect(result.ok && result.value).toEqual({
      source: { provider: 'youtube', videoId: 'aaaaaaaaaaa' },
      playback: { ...DEFAULT_VIDEO_PLAYBACK, autoplay: true },
      label: 'Klipp',
    })
  })

  it('fjerner etiketten med null og avviser hele endringen ved én feil', () => {
    const current = media({}, 'Klipp')
    const cleared = resolveVideoInput(current, { label: null })
    expect(cleared.ok && 'label' in cleared.value).toBe(false)
    expect(resolveVideoInput(current, { startSeconds: 50, endSeconds: 40 }).ok).toBe(false)
    expect(resolveVideoInput(current, { startSeconds: 1.5 }).ok).toBe(false)
    expect(resolveVideoInput(current, { link: 'https://vimeo.com/abc' }).ok).toBe(false)
  })
})

describe('skjema og migrering', () => {
  function deckWithVideo() {
    const deck = createPresentation({ title: 'Video' })
    return { ...deck, slides: [...deck.slides, createVideoSlide(media({ startSeconds: 3 }, 'Demo'))] }
  }

  it('godtar en videoslide og en videosone og fjerner ukjente felt', () => {
    const deck = deckWithVideo()
    const raw = JSON.parse(JSON.stringify(deck))
    raw.slides[2].video.link = 'https://example.com/annet'
    raw.slides[2].video.html = '<iframe>'
    raw.slides[2].video.source.token = 'hemmelig'
    const result = validatePresentation(raw)
    expect(result.ok).toBe(true)
    expect(result.value?.slides[2]).toEqual(deck.slides[2])
  })

  it('avviser en lagret video med ugyldig referanse', () => {
    const raw = JSON.parse(JSON.stringify(deckWithVideo()))
    raw.slides[2].video.source.videoId = 'https://youtu.be/x'
    expect(validatePresentation(raw).ok).toBe(false)
    raw.slides[2].video.source = { provider: 'vimeo', videoId: 'abc' }
    expect(validatePresentation(raw).ok).toBe(false)
    raw.slides[2].video.source = { provider: 'vimeo', videoId: '123', hash: '../x' }
    expect(validatePresentation(raw).ok).toBe(false)
    raw.slides[2].video.source = { provider: 'dailymotion', videoId: '123' }
    expect(validatePresentation(raw).ok).toBe(false)
  })

  it('åpner et dekk fra forrige versjon uendret', () => {
    const deck = createPresentation({ title: 'Gammel' })
    const old = { ...JSON.parse(JSON.stringify(deck)), schemaVersion: CURRENT_SCHEMA_VERSION - 1 }
    const result = migratePresentation(old)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.slides).toEqual(deck.slides)
  })

  it('rapporterer en ugyldig lagret video i validate_presentation', () => {
    const deck = deckWithVideo()
    const broken: Presentation = {
      ...deck,
      slides: [
        deck.slides[0],
        deck.slides[1],
        { ...deck.slides[2], video: { ...media(), source: { provider: 'youtube' as const, videoId: 'x' } } },
      ] as unknown as Presentation['slides'],
    }
    expect(findPresentationIssues(broken).map((issue) => issue.code)).toEqual(['INVALID_DOCUMENT'])
    expect(findSlideIssues(broken, broken.slides[2]).map((issue) => issue.code)).toEqual(['VIDEO_INVALID'])
  })
})
