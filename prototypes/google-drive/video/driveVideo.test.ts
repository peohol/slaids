import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDriveLink } from '../shared/driveLink'
import {
  DRIVE_FRAME_ORIGIN,
  DRIVE_VIDEO_SUPPORT,
  driveVideoFrame,
  driveVideoOpenUrl,
  isDriveVideoReference,
  withDriveFrameSrc,
} from './driveVideo'

const ID = '1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu'
const KEY = '0-AbCdEfGhIjKlMnOpQrStUv'

function reference(text: string) {
  const result = parseDriveLink(text)
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

describe('driveVideoFrame (prototype)', () => {
  it('bygger forhåndsvisningen fra en tolket delingslenke, med nøkkelen når den finnes', () => {
    expect(driveVideoFrame(reference(`https://drive.google.com/file/d/${ID}/view?usp=sharing`))?.src).toBe(
      `https://drive.google.com/file/d/${ID}/preview`,
    )
    expect(driveVideoFrame(reference(`https://drive.google.com/file/d/${ID}/view?resourcekey=${KEY}`))?.src).toBe(
      `https://drive.google.com/file/d/${ID}/preview?resourcekey=${KEY}`,
    )
  })

  it('lager alltid en ramme uten avsender, i sandkasse og bare mot Drive', () => {
    const frame = driveVideoFrame({ provider: 'google-drive', fileId: ID })
    expect(frame).not.toBeNull()
    expect(frame!.referrerPolicy).toBe('no-referrer')
    expect(frame!.sandbox).not.toMatch(/allow-top-navigation/)
    expect(new URL(frame!.src).origin).toBe(DRIVE_FRAME_ORIGIN)
  })

  it.each([
    null,
    'https://drive.google.com/file/d/x/preview',
    { provider: 'youtube', fileId: ID },
    { provider: 'google-drive', fileId: '../../evil' },
    { provider: 'google-drive', fileId: `${ID}/../x` },
    { provider: 'google-drive', fileId: 'kort' },
    { provider: 'google-drive', fileId: ID, resourceKey: 'a b' },
    { provider: 'google-drive', fileId: ID, src: 'https://evil.example' },
  ])('avviser en ugyldig referanse: %j', (value) => {
    expect(isDriveVideoReference(value)).toBe(false)
    expect(driveVideoFrame(value)).toBeNull()
    expect(driveVideoOpenUrl(value)).toBeNull()
  })

  it('åpner den normaliserte lenken i Drive', () => {
    expect(driveVideoOpenUrl({ provider: 'google-drive', fileId: ID, resourceKey: KEY })).toBe(
      `https://drive.google.com/file/d/${ID}/view?resourcekey=${KEY}`,
    )
  })

  it('lover bare Drives egne kontroller', () => {
    const promised = Object.entries(DRIVE_VIDEO_SUPPORT).filter(([, value]) => value === true)
    expect(promised.map(([key]) => key)).toEqual(['manualControls'])
  })
})

describe('withDriveFrameSrc (prototype)', () => {
  it('legger Drive til i frame-src og lar resten være', () => {
    const csp = "default-src 'none'; frame-src https://a.example https://b.example; img-src 'none'"
    expect(withDriveFrameSrc(csp)).toBe(
      "default-src 'none'; frame-src https://a.example https://b.example https://drive.google.com; img-src 'none'",
    )
  })

  it('legger ikke til to ganger', () => {
    const once = withDriveFrameSrc("frame-src 'self'")
    expect(withDriveFrameSrc(once)).toBe(once)
  })

  it('kaster når CSP-en ikke har frame-src', () => {
    expect(() => withDriveFrameSrc("default-src 'none'")).toThrow()
  })

  it('endrer bare frame-src i avspillingsvertens ekte CSP', () => {
    const html = readFileSync(new URL('../../../video-player.html', import.meta.url), 'utf8')
    const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1]
    expect(csp).toBeDefined()
    const before = csp!.split(';').map((part) => part.trim())
    const after = withDriveFrameSrc(csp!).split('; ')
    expect(after).toHaveLength(before.length)
    after.forEach((directive, index) => {
      if (directive.startsWith('frame-src')) expect(directive).toBe(`${before[index]} ${DRIVE_FRAME_ORIGIN}`)
      else expect(directive).toBe(before[index])
    })
  })
})
