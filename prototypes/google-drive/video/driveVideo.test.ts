import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDriveLink } from '../shared/driveLink'
import {
  DRIVE_FRAME_ALLOW,
  DRIVE_FRAME_ORIGIN,
  DRIVE_FRAME_SANDBOX,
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
    expect(frame!.sandbox).not.toMatch(/allow-top-navigation|allow-popups|allow-forms/)
    expect(frame!.allow).toBe('fullscreen')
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

describe('kontroll.html (prototype)', () => {
  const html = readFileSync(new URL('./kontroll.html', import.meta.url), 'utf8')
  const parserSource = /<script id="tolker">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''
  const tolk = new Function(`${parserSource}; return tolkDriveLenke`)() as (
    text: string,
  ) => { ok: true; fileId: string; resourceKey?: string } | { ok: false; melding: string }

  it('bruker den anbefalte rammen', () => {
    expect(html).toContain(`const SANDKASSE = '${DRIVE_FRAME_SANDBOX}'`)
    expect(html).toContain(`const TILLATELSER = '${DRIVE_FRAME_ALLOW}'`)
    expect(html).toContain("frame.setAttribute('referrerpolicy', 'no-referrer')")
    expect(html).not.toMatch(/<script[^>]+src=/)
  })

  it.each([
    `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
    `https://drive.google.com/file/d/${ID}/view?resourcekey=${KEY}`,
    `https://drive.google.com/file/u/0/d/${ID}/preview`,
    `https://drive.google.com/open?id=${ID}`,
    `https://drive.google.com/uc?id=${ID}&export=download`,
    `https://docs.google.com/file/d/${ID}/edit`,
    `https://drive.usercontent.google.com/download?id=${ID}&export=view`,
    `  https://DRIVE.GOOGLE.COM/file/d/${ID}/view  `,
    `http://drive.google.com/file/d/${ID}/view`,
    `https://drive.google.com.evil.example/file/d/${ID}/view`,
    `https://user@drive.google.com/file/d/${ID}/view`,
    `https://drive.google.com:444/file/d/${ID}/view`,
    `https://drive.google.com/drive/folders/${ID}`,
    `https://docs.google.com/document/d/${ID}/edit`,
    `https://drive.google.com/file/d/${ID}/view/extra`,
    `https://drive.google.com/file/d/${ID}/view?id=1zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz`,
    `https://drive.google.com/file/d/${ID}/view?resourcekey=a&resourcekey=b`,
    `https://drive.google.com/file/d/${ID}/view?resourcekey=ugyldig%20n%C3%B8kkel`,
    `https://drive.google.com/file/d/kort/view`,
    'ikke en lenke',
  ])('tolker likt som parseDriveLink: %s', (text) => {
    const shared = parseDriveLink(text)
    const inline = tolk(text)
    expect(inline.ok).toBe(shared.ok)
    if (shared.ok && inline.ok) {
      expect({ fileId: inline.fileId, resourceKey: inline.resourceKey }).toEqual({
        fileId: shared.value.fileId,
        resourceKey: shared.value.resourceKey,
      })
    }
    if (!shared.ok && !inline.ok) expect(inline.melding).toBe(shared.error.message)
  })
})
