/**
 * Vimeo-lenker (§ 26.1, 1B).
 *
 * Regelen som testes: Slaids finner Vimeo ut fra lenken, alle formene Vimeo
 * deler gir den samme id-en, delingsnøkkelen til en unotert video beholdes, og
 * alt annet avvises med en forståelig melding. Adressene bygges fra den lagrede
 * referansen, aldri fra det som ble limt inn.
 */

import { describe, expect, it } from 'vitest'
import { createPresentation, createVideoSlide } from './presentation'
import { migratePresentation } from './migrations'
import { CURRENT_SCHEMA_VERSION, validatePresentation } from './schema'
import type { VideoMedia, VideoReference } from './types'
import {
  defaultVideoLabel,
  parseVideoLink,
  resolveVideoInput,
  sameVideoSource,
  videoDisplayLabel,
  videoMedia,
  videoSourceUrl,
  videoWatchUrl,
  vimeoPlayerUrl,
} from './video'

const ID = '76979871'
const HASH = '8272103f6e'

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

function media(source: VideoReference, playback: Partial<VideoMedia['playback']> = {}): VideoMedia {
  const result = videoMedia(source, playback)
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

describe('Vimeo-lenker', () => {
  it.each([
    `https://vimeo.com/${ID}`,
    `https://www.vimeo.com/${ID}`,
    `https://vimeo.com/${ID}/`,
    `vimeo.com/${ID}`,
    `https://vimeo.com/${ID}?share=copy`,
    `https://vimeo.com/channels/staffpicks/${ID}`,
    `https://vimeo.com/groups/motion/videos/${ID}`,
    `https://vimeo.com/showcase/12345/video/${ID}`,
    `https://vimeo.com/album/12345/video/${ID}`,
    `https://vimeo.com/manage/videos/${ID}`,
    `https://player.vimeo.com/video/${ID}`,
    `https://player.vimeo.com/video/${ID}?autoplay=1&loop=1`,
  ])('gir en offentlig video for %s', (link) => {
    expect(parsed(link).source).toEqual({ provider: 'vimeo', videoId: ID })
  })

  it.each([
    `https://vimeo.com/${ID}/${HASH}`,
    `https://vimeo.com/${ID}/${HASH}?share=copy`,
    `https://vimeo.com/${ID}?h=${HASH}`,
    `https://vimeo.com/${ID}/${HASH}?h=${HASH}`,
    `https://player.vimeo.com/video/${ID}?h=${HASH}`,
    `https://player.vimeo.com/video/${ID}?h=${HASH}&badge=0`,
    `https://vimeo.com/manage/videos/${ID}/${HASH}`,
  ])('beholder delingsnøkkelen for en unotert video: %s', (link) => {
    expect(parsed(link).source).toEqual({ provider: 'vimeo', videoId: ID, hash: HASH })
  })

  it('leser starttiden fra #t= og t=', () => {
    expect(parsed(`https://vimeo.com/${ID}#t=90`).times).toEqual({ startSeconds: 90 })
    expect(parsed(`https://vimeo.com/${ID}#t=1m30s`).times).toEqual({ startSeconds: 90 })
    expect(parsed(`https://player.vimeo.com/video/${ID}?h=${HASH}#t=1h2m3s`).times).toEqual({ startSeconds: 3723 })
    expect(parsed(`https://vimeo.com/${ID}?t=30#t=30s`).times).toEqual({ startSeconds: 30 })
    expect(parsed(`https://vimeo.com/${ID}`).times).toEqual({})
  })

  it('leser tidene fra Vimeos egne delingslenker, med flere parametre i fragmentet', () => {
    // Formene fra «Del» og fra delt utsnitt (help.vimeo.com, «How to share a segment of a video»).
    expect(parsed(`https://vimeo.com/${ID}#t=1m42s&share=copy`).times).toEqual({ startSeconds: 102 })
    expect(parsed(`https://vimeo.com/${ID}?share=copy#t=1m42s`).times).toEqual({ startSeconds: 102 })
    expect(parsed(`https://vimeo.com/${ID}/${HASH}#t=1m30s&end=3m10s&share=copy`)).toEqual({
      source: { provider: 'vimeo', videoId: ID, hash: HASH },
      times: { startSeconds: 90, endSeconds: 190 },
    })
    expect(parsed(`https://vimeo.com/${ID}#share=copy&end=60`).times).toEqual({ endSeconds: 60 })
    expect(parsed(`https://vimeo.com/${ID}#share=copy`).times).toEqual({})
    // Den samme tiden i spørringen og i fragmentet er greit.
    expect(parsed(`https://vimeo.com/${ID}?end=190#t=90&end=3m10s`).times).toEqual({ startSeconds: 90, endSeconds: 190 })
  })

  it.each([
    [`https://vimeo.com/${ID}#t=90&t=100&share=copy`, 'flere forskjellige starttider'],
    [`https://vimeo.com/${ID}?t=30#t=90&share=copy`, 'flere forskjellige starttider'],
    [`https://vimeo.com/${ID}#t=90&end=100&end=110`, 'flere forskjellige sluttider'],
    [`https://vimeo.com/${ID}?end=100#end=110`, 'flere forskjellige sluttider'],
    [`https://vimeo.com/${ID}#t=1m30s&end=1m&share=copy`, 'etter starttiden'],
    [`https://vimeo.com/${ID}#t=90&end=90`, 'etter starttiden'],
    [`https://vimeo.com/${ID}#t=90&end=slutt`, 'Sluttiden'],
    [`https://vimeo.com/${ID}#t=1.5&share=copy`, 'Starttiden'],
  ])('avviser tider i en delingslenke som ikke kan stemme: %s', (link, fragment) => {
    expect(refused(link)).toContain(fragment)
  })

  it.each([
    ['http://vimeo.com/' + ID, 'https'],
    [`https://vimeo.com.evil.example/${ID}`, 'Slaids kan vise videoer fra'],
    [`https://evilvimeo.com/${ID}`, 'Slaids kan vise videoer fra'],
    [`https://vimeo.co/${ID}`, 'Slaids kan vise videoer fra'],
    [`https://api.vimeo.com/videos/${ID}`, 'Slaids kan vise videoer fra'],
    [`https://vimeo.com:8443/${ID}`, 'port'],
    [`https://user@vimeo.com/${ID}`, 'brukernavn'],
    ['https://vimeo.com/', 'én bestemt video'],
    ['https://vimeo.com/staff', 'én bestemt video'],
    ['https://vimeo.com/channels/staffpicks', 'én bestemt video'],
    ['https://vimeo.com/showcase/12345', 'én bestemt video'],
    [`https://vimeo.com/0${ID}`, 'én bestemt video'],
    [`https://vimeo.com/${ID}/${HASH}/extra`, 'én bestemt video'],
    [`https://player.vimeo.com/${ID}`, 'én bestemt video'],
    [`https://player.vimeo.com/video/${ID}/extra`, 'én bestemt video'],
    ['https://vimeo.com/event/12345', 'direktesending'],
    [`https://vimeo.com/user1/review/${ID}/${HASH}`, 'gjennomgangslenke'],
    [`https://vimeo.com/${ID}/likes`, 'Delingsnøkkelen'],
    [`https://vimeo.com/${ID}?h=<b>`, 'innebyggingskoden'],
    [`https://vimeo.com/${ID}?h=zz%2F..`, 'Delingsnøkkelen'],
    [`https://vimeo.com/${ID}/${HASH}?h=0123456789`, 'flere forskjellige delingsnøkler'],
    [`https://vimeo.com/${ID}#t=abc`, 'Starttiden'],
    [`https://vimeo.com/${ID}?t=10#t=20`, 'flere forskjellige starttider'],
    [`<iframe src="https://player.vimeo.com/video/${ID}"></iframe>`, 'innebyggingskoden'],
  ])('avviser %s', (link, fragment) => {
    expect(refused(link)).toContain(fragment)
  })
})

describe('Vimeo-adresser og lagret referanse', () => {
  it('bygger adressene fra referansen, med nøkkelen der Vimeo krever den', () => {
    const unlisted = media({ provider: 'vimeo', videoId: ID, hash: HASH }, { startSeconds: 75 })
    expect(videoWatchUrl(unlisted)).toBe(`https://vimeo.com/${ID}/${HASH}#t=75s`)
    expect(videoSourceUrl(unlisted.source)).toBe(`https://vimeo.com/${ID}/${HASH}`)
    expect(vimeoPlayerUrl({ provider: 'vimeo', videoId: ID, hash: HASH })).toBe(
      `https://player.vimeo.com/video/${ID}?h=${HASH}`,
    )
    const open = media({ provider: 'vimeo', videoId: ID })
    expect(videoWatchUrl(open)).toBe(`https://vimeo.com/${ID}`)
    expect(vimeoPlayerUrl({ provider: 'vimeo', videoId: ID })).toBe(`https://player.vimeo.com/video/${ID}`)
  })

  it('lenken som vises ved endring, gir den samme referansen tilbake', () => {
    const source: VideoReference = { provider: 'vimeo', videoId: ID, hash: HASH }
    expect(parsed(videoSourceUrl(source)).source).toEqual(source)
  })

  it('har en egen standardetikett', () => {
    expect(defaultVideoLabel('vimeo')).toBe('Vimeo-video')
    expect(videoDisplayLabel(media({ provider: 'vimeo', videoId: ID }))).toBe('Vimeo-video')
    expect(defaultVideoLabel('youtube')).toBe('YouTube-video')
  })

  it('skiller videoer på leverandør og nøkkel', () => {
    expect(sameVideoSource({ provider: 'vimeo', videoId: ID }, { provider: 'vimeo', videoId: ID })).toBe(true)
    expect(sameVideoSource({ provider: 'vimeo', videoId: ID }, { provider: 'vimeo', videoId: ID, hash: HASH })).toBe(
      false,
    )
    expect(sameVideoSource({ provider: 'vimeo', videoId: '12345678901' }, { provider: 'youtube', videoId: '12345678901' })).toBe(
      false,
    )
  })

  it('lagrer ikke ukjente felt fra en innsendt referanse', () => {
    const source = { provider: 'vimeo', videoId: ID, hash: HASH, token: 'x' } as VideoReference
    expect(media(source).source).toEqual({ provider: 'vimeo', videoId: ID, hash: HASH })
  })

  it('bytte fra YouTube til Vimeo nullstiller tidene, men beholder valgene', () => {
    const youtube = media({ provider: 'youtube', videoId: 'M7lc1UVf-VE' }, { startSeconds: 40, muted: true })
    const result = resolveVideoInput(youtube, { link: `https://vimeo.com/${ID}/${HASH}#t=5` })
    expect(result.ok && result.value).toEqual({
      source: { provider: 'vimeo', videoId: ID, hash: HASH },
      playback: { startSeconds: 5, endSeconds: null, autoplay: false, muted: true },
    })
  })

  it('en ny delingsnøkkel for den samme videoen er en annen referanse', () => {
    const open = media({ provider: 'vimeo', videoId: ID }, { startSeconds: 40 })
    const result = resolveVideoInput(open, { link: `https://vimeo.com/${ID}/${HASH}` })
    expect(result.ok && result.value.source).toEqual({ provider: 'vimeo', videoId: ID, hash: HASH })
  })

  it('overlever lagring og lasting, og avviser en ugyldig nøkkel', () => {
    const deck = createPresentation({ title: 'Vimeo' })
    const video = media({ provider: 'vimeo', videoId: ID, hash: HASH }, { startSeconds: 3, endSeconds: 9 })
    const withVideo = { ...deck, slides: [...deck.slides, createVideoSlide(video)] }
    const raw = JSON.parse(JSON.stringify(withVideo))
    const result = validatePresentation(raw)
    expect(result.ok).toBe(true)
    expect(result.value?.slides[2]).toEqual(withVideo.slides[2])
    raw.slides[2].video.source.hash = 'ikke-hex'
    expect(validatePresentation(raw).ok).toBe(false)
  })
})

describe('dokumentversjonen for Vimeo', () => {
  it('v21 bærer Vimeo: et v20-dekk løftes uten å endre form, og en eldre Slaids avviser på versjonen', () => {
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(21)
    const deck = createPresentation({ title: 'YouTube fra før' })
    const youtube = media({ provider: 'youtube', videoId: 'M7lc1UVf-VE' }, { startSeconds: 5 })
    const stored = JSON.parse(JSON.stringify({ ...deck, schemaVersion: 20, slides: [...deck.slides, createVideoSlide(youtube)] }))
    const migrated = migratePresentation(stored)
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value).toEqual({ ...stored, schemaVersion: CURRENT_SCHEMA_VERSION })

    // Slik en v20-klient møter et dekk lagret med Vimeo: en tydelig melding om
    // nyere format, ikke en feil i valideringen av videoen.
    const newer = migratePresentation({ ...stored, schemaVersion: CURRENT_SCHEMA_VERSION + 1 })
    expect(newer.ok).toBe(false)
    if (!newer.ok) expect(newer.error.message).toContain('nyere format')
  })
})
