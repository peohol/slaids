/**
 * Google Drive-video (§ 26.1, etappe 3).
 *
 * Regelen som testes: Slaids finner Google Drive ut fra lenken, alle formene
 * Drive deler gir den samme fil-id-en, delingsnøkkelen (`resourcekey`)
 * beholdes, og alt annet avvises med en forståelig melding. Drive har ikke
 * noe spiller-API, så start, slutt, automatisk start og lyd av kan aldri
 * lagres for en Drive-video – uansett vei inn.
 */

import { describe, expect, it } from 'vitest'
import { migratePresentation } from './migrations'
import { createPresentation, createVideoSlide } from './presentation'
import { CURRENT_SCHEMA_VERSION, validatePresentation } from './schema'
import type { VideoMedia, VideoReference } from './types'
import {
  DEFAULT_VIDEO_PLAYBACK,
  PLAYBACK_OPTION_PROVIDERS,
  defaultVideoLabel,
  driveVideoPreviewUrl,
  hasPlaybackOptions,
  isHostVideoSource,
  parseVideoLink,
  resolveVideoInput,
  videoHasAccessKey,
  videoMedia,
  videoMediaRefusal,
  videoSourceId,
  videoSourceUrl,
  videoWatchUrl,
} from './video'
import { parsePlayerCommand } from '../video/protocol'

const ID = '1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu'
const OTHER = '19Fx6pTBdS-ZkoucTCId2QZ0zVgmvOCom'
const KEY = '0-AbCdEfGhIjKlMnOpQrStUv'
const DRIVE = { provider: 'google-drive', fileId: ID } as const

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

describe('Google Drive-lenker', () => {
  it.each([
    `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
    `https://drive.google.com/file/d/${ID}/view`,
    `https://drive.google.com/file/d/${ID}/preview`,
    `https://drive.google.com/file/d/${ID}/edit`,
    `https://drive.google.com/file/d/${ID}`,
    `https://drive.google.com/file/d/${ID}/`,
    `https://drive.google.com/file/u/1/d/${ID}/view`,
    `drive.google.com/file/d/${ID}/view`,
    `https://drive.google.com/open?id=${ID}`,
    `https://drive.google.com/uc?id=${ID}&export=download`,
    `https://docs.google.com/file/d/${ID}/edit`,
    `https://drive.usercontent.google.com/download?id=${ID}&export=view`,
    `https://DRIVE.GOOGLE.COM/file/d/${ID}/view`,
  ])('godtar %s', (link) => {
    expect(parsed(link)).toEqual({ source: DRIVE, times: {} })
  })

  it('beholder delingsnøkkelen, i alle former', () => {
    for (const link of [
      `https://drive.google.com/file/d/${ID}/view?usp=sharing&resourcekey=${KEY}`,
      `https://drive.google.com/open?id=${ID}&resourcekey=${KEY}`,
    ]) {
      expect(parsed(link).source).toEqual({ ...DRIVE, resourceKey: KEY })
    }
  })

  it.each([
    [`https://drive.google.com/drive/folders/${ID}`, 'mappe'],
    [`https://docs.google.com/document/d/${ID}/edit`, 'Google-dokument'],
    [`https://docs.google.com/presentation/d/${ID}/edit`, 'Google-dokument'],
    [`https://drive.google.com/file/d/${ID}/view/extra`, 'én fil'],
    [`https://drive.google.com/file/d/${ID}/copy`, 'én fil'],
    ['https://drive.google.com/open', 'mangler filens id'],
    [`https://drive.google.com/open?id=${ID}&id=${OTHER}`, 'flere forskjellige filer'],
    [`https://drive.google.com/file/d/${ID}/view?id=${OTHER}`, 'flere forskjellige filer'],
    ['https://drive.google.com/file/d/kort/view', 'ugyldig'],
    [`https://drive.google.com/file/d/${ID}/view?resourcekey=a&resourcekey=b`, 'flere forskjellige delingsnøkler'],
    [`https://drive.google.com/file/d/${ID}/view?resourcekey=ikke%20gyldig`, 'Delingsnøkkelen'],
    [`http://drive.google.com/file/d/${ID}/view`, 'https://'],
    [`https://drive.google.com.example.com/file/d/${ID}/view`, 'drive.google.com'],
    [`https://evil.example/drive.google.com/file/d/${ID}/view`, 'drive.google.com'],
    [`https://google.com/file/d/${ID}/view`, 'drive.google.com'],
  ])('avviser %s', (link, fragment) => {
    expect(refused(link)).toContain(fragment)
  })

  it('bygger adressene fra referansen, med nøkkelen', () => {
    const source = { ...DRIVE, resourceKey: KEY }
    expect(videoSourceUrl(DRIVE)).toBe(`https://drive.google.com/file/d/${ID}/view`)
    expect(videoSourceUrl(source)).toBe(`https://drive.google.com/file/d/${ID}/view?resourcekey=${KEY}`)
    expect(driveVideoPreviewUrl(source)).toBe(`https://drive.google.com/file/d/${ID}/preview?resourcekey=${KEY}`)
    expect(videoWatchUrl(media(source))).toBe(videoSourceUrl(source))
    expect(videoSourceId(source)).toBe(ID)
    expect(videoHasAccessKey(source)).toBe(true)
    expect(videoHasAccessKey(DRIVE)).toBe(false)
    expect(defaultVideoLabel('google-drive')).toBe('Google Drive-video')
  })
})

describe('Avspillingsvalg for Google Drive', () => {
  it('Drive spilles i sin egen ramme, ikke i avspillingsverten, og har ingen valg', () => {
    expect(hasPlaybackOptions('google-drive')).toBe(false)
    expect(isHostVideoSource(DRIVE)).toBe(false)
    expect(PLAYBACK_OPTION_PROVIDERS).toEqual(['youtube', 'vimeo'])
  })

  it.each([
    [{ startSeconds: 5 }],
    [{ endSeconds: 30 }],
    [{ autoplay: true }],
    [{ muted: true }],
  ])('avviser %o for en Drive-video', (playback) => {
    const result = videoMedia(DRIVE, playback)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.message).toContain('lar ikke Slaids styre')
    expect(videoMediaRefusal({ source: DRIVE, playback: { ...DEFAULT_VIDEO_PLAYBACK, ...playback } })).not.toBeNull()
  })

  it('bytte fra YouTube med valg til Drive gir standardvalgene og beholder etiketten', () => {
    const youtube = media({ provider: 'youtube', videoId: 'M7lc1UVf-VE' }, { startSeconds: 40, autoplay: true, muted: true })
    const result = resolveVideoInput({ ...youtube, label: 'Intro' }, { link: `https://drive.google.com/file/d/${ID}/view` })
    expect(result.ok && result.value).toEqual({ source: DRIVE, playback: DEFAULT_VIDEO_PLAYBACK, label: 'Intro' })
  })

  it('avviser uttrykkelige valg for Drive, men godtar standardverdiene', () => {
    const current = media(DRIVE)
    const autoplay = resolveVideoInput(current, { autoplay: true })
    expect(autoplay.ok).toBe(false)
    const withLink = resolveVideoInput(null, { link: `https://drive.google.com/file/d/${ID}/view`, startSeconds: 10 })
    expect(withLink.ok).toBe(false)
    const defaults = resolveVideoInput(current, { startSeconds: 0, endSeconds: null, autoplay: false, muted: false, label: 'Ny' })
    expect(defaults.ok && defaults.value).toEqual({ source: DRIVE, playback: DEFAULT_VIDEO_PLAYBACK, label: 'Ny' })
  })

  it('avspillingsverten tar aldri imot en Drive-video', () => {
    const command = { type: 'load', source: DRIVE, startSeconds: 0, endSeconds: null, muted: false, play: true }
    expect(parsePlayerCommand(command)).toBeNull()
  })
})

describe('Google Drive i lagrede dekk', () => {
  it('overlever lagring og lasting, og avviser ugyldige felt', () => {
    const deck = createPresentation({ title: 'Drive' })
    const video = media({ ...DRIVE, resourceKey: KEY })
    const withVideo = { ...deck, slides: [...deck.slides, createVideoSlide(video)] }
    const raw = JSON.parse(JSON.stringify(withVideo))
    const result = validatePresentation(raw)
    expect(result.ok).toBe(true)
    expect(result.value?.slides[2]).toEqual(withVideo.slides[2])

    const autoplay = JSON.parse(JSON.stringify(withVideo))
    autoplay.slides[2].video.playback.autoplay = true
    expect(validatePresentation(autoplay).ok).toBe(false)
    const badKey = JSON.parse(JSON.stringify(withVideo))
    badKey.slides[2].video.source.resourceKey = 'ikke gyldig'
    expect(validatePresentation(badKey).ok).toBe(false)
  })

  it('v22 bærer Google Drive: et v21-dekk løftes uten å endre form', () => {
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(22)
    const deck = createPresentation({ title: 'Vimeo fra før' })
    const vimeo = media({ provider: 'vimeo', videoId: '76979871' }, { startSeconds: 5 })
    const stored = JSON.parse(JSON.stringify({ ...deck, schemaVersion: 21, slides: [...deck.slides, createVideoSlide(vimeo)] }))
    const migrated = migratePresentation(stored)
    if (!migrated.ok) throw new Error(migrated.error.message)
    expect(migrated.value).toEqual({ ...stored, schemaVersion: CURRENT_SCHEMA_VERSION })
  })
})
