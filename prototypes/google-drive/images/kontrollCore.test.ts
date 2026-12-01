import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { probeImageFormat } from '../../../src/domain/imageBytes'
import { visibleSourceRect } from '../../../src/domain/imageGeometry'
import { parseDriveLink as sharedParse } from '../shared/driveLink'
import {
  DISTINCT_MIN,
  MATCH_TOLERANCE,
  coverSourceRect,
  judgeRegion,
  lh3Url,
  parseDriveLink as browserParse,
  probeRasterFormat,
  redactUrl,
  solidSamples,
  thumbnailUrl,
  usercontentUrl,
} from './kontrollCore.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ID = '19Fx6pTBdS-ZkoucTCId2QZ0zVgmvOCom'
const OTHER = '18onwpszLRsc62P92f7biat6ORbXtL7u4'

/** Lenker fra den delte testen, pluss varianter med nøkler, støy og etterligninger. */
const LINKS = [
  `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
  `https://drive.google.com/file/d/${ID}/view?usp=drive_link`,
  `https://drive.google.com/file/d/${ID}/preview`,
  `https://drive.google.com/file/d/${ID}/edit`,
  `https://drive.google.com/file/d/${ID}`,
  `https://drive.google.com/file/d/${ID}/`,
  `https://drive.google.com/file/u/0/d/${ID}/view`,
  `https://drive.google.com/file/u/123/d/${ID}/view`,
  `https://drive.google.com/open?id=${ID}`,
  `https://drive.google.com/uc?id=${ID}&export=download`,
  `https://docs.google.com/file/d/${ID}/edit`,
  `https://drive.usercontent.google.com/download?id=${ID}&export=view`,
  `https://drive.usercontent.google.com/download/x?id=${ID}`,
  `  https://DRIVE.GOOGLE.COM/file/d/${ID}/view  `,
  `https://drive.google.com/file/d/${ID}/view?usp=sharing&resourcekey=0-AbC_d-123`,
  `https://drive.google.com/file/d/${ID}/view?resourcekey=0-AbC_d-123&resourcekey=0-AbC_d-123`,
  `https://drive.google.com/file/d/${ID}/view?resourcekey=a&resourcekey=b`,
  `https://drive.google.com/file/d/${ID}/view?resourcekey=ikke%20gyldig`,
  `https://drive.google.com/file/d/${ID}/view?resourcekey=`,
  `https://drive.google.com/open?id=${ID}&id=${OTHER}`,
  `https://drive.google.com/open?id=${ID}&id=${ID}`,
  `https://drive.google.com/file/d/${ID}/view?id=${OTHER}`,
  `http://drive.google.com/file/d/${ID}/view`,
  `https://user@drive.google.com/file/d/${ID}/view`,
  `https://drive.google.com:8443/file/d/${ID}/view`,
  `https://drive.google.com.evil.example/file/d/${ID}/view`,
  `https://evil-drive.google.com/file/d/${ID}/view`,
  `https://lh3.googleusercontent.com/d/${ID}=w1600`,
  `https://drive.google.com/drive/folders/${ID}`,
  `https://docs.google.com/document/d/${ID}/edit`,
  `https://drive.google.com/file/d/${ID}/view/extra`,
  `https://drive.google.com/file/d/${ID}/copy`,
  `https://drive.google.com/file/d//view`,
  `https://drive.google.com/file//d/${ID}/view`,
  'https://drive.google.com/open',
  'https://drive.google.com/open?id=kort',
  `<iframe src="https://drive.google.com/file/d/${ID}/preview"></iframe>`,
  'ikke en lenke',
  '',
]

describe('kontrollCore.parseDriveLink – paritet med shared/driveLink.ts', () => {
  it.each(LINKS)('svarer likt for %s', (text) => {
    const shared = sharedParse(text)
    const browser = browserParse(text)
    expect(browser.ok).toBe(shared.ok)
    if (shared.ok && browser.ok) expect(browser.value).toEqual(shared.value)
    if (!shared.ok && !browser.ok) expect(browser.message).toBe(shared.error.message)
  })

  it('svarer likt for tilfeldige varianter av gyldige lenker', () => {
    const pieces = ['/view', '/preview', '/edit', '', '/', '/copy', '?usp=sharing', '?resourcekey=0-k', '&resourcekey=0-k', '?id=' + OTHER, '#x']
    let seed = 7
    const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % pieces.length
    for (let i = 0; i < 300; i += 1) {
      const text = `https://drive.google.com/file/d/${ID}${pieces[next()]}${pieces[next()]}`
      const shared = sharedParse(text)
      const browser = browserParse(text)
      expect({ text, ok: browser.ok, value: browser.ok ? browser.value : null }).toEqual({ text, ok: shared.ok, value: shared.ok ? shared.value : null })
    }
  })
})

describe('kontrollCore adressebyggere', () => {
  const keyed = { provider: 'google-drive' as const, fileId: ID, resourceKey: '0-AbC_d-123' }

  it('tar med nøkkelen som standard og kan bevisst la den være', () => {
    expect(new URL(lh3Url(keyed, 1600)).searchParams.get('resourcekey')).toBe('0-AbC_d-123')
    expect(new URL(lh3Url(keyed, 1600, { includeKey: false })).searchParams.has('resourcekey')).toBe(false)
    expect(new URL(thumbnailUrl(keyed, 400)).searchParams.get('resourcekey')).toBe('0-AbC_d-123')
    expect(new URL(usercontentUrl(keyed, { includeKey: false })).searchParams.has('resourcekey')).toBe(false)
  })

  it('nekter å bygge adresser av en ugyldig referanse', () => {
    for (const bad of [
      { provider: 'google-drive', fileId: 'kort' },
      { provider: 'google-drive', fileId: `${ID}/x` },
      { provider: 'google-drive', fileId: ID, resourceKey: 'a b' },
      { provider: 'annet', fileId: ID },
      null,
    ]) {
      expect(() => lh3Url(bad as never, 400)).toThrow(TypeError)
      expect(() => thumbnailUrl(bad as never, 400)).toThrow(TypeError)
      expect(() => usercontentUrl(bad as never)).toThrow(TypeError)
    }
    expect(() => lh3Url(keyed, 0)).toThrow(RangeError)
  })

  it('skjuler nøkkelens verdi i logger', () => {
    expect(redactUrl(lh3Url(keyed, 400))).toBe(`https://lh3.googleusercontent.com/d/${ID}=w400?resourcekey=%3Cskjult%3E`.replace('%3Cskjult%3E', '<skjult>'))
    expect(redactUrl(lh3Url(keyed, 400))).not.toContain('0-AbC_d-123')
  })
})

describe('kontrollCore.probeRasterFormat – paritet med src/domain/imageBytes.ts', () => {
  const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))
  const samples: [string, number[]][] = [
    ['png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]],
    ['gif87', ascii('GIF87a......')],
    ['gif89', ascii('GIF89a......')],
    ['jpeg', [0xff, 0xd8, 0xff, 0xe0, 0, 0x10]],
    ['webp', [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPVP8 ')]],
    ['avif', [0, 0, 0, 0x18, ...ascii('ftypavif'), 0, 0, 0, 0, ...ascii('mif1miaf')]],
    ['avif i merkelisten', [0, 0, 0, 0x1c, ...ascii('ftypmif1'), 0, 0, 0, 0, ...ascii('mif1avifmiaf')]],
    ['heic', [0, 0, 0, 0x18, ...ascii('ftypheic'), 0, 0, 0, 0, ...ascii('mif1heic')]],
    ['mp4', [0, 0, 0, 0x18, ...ascii('ftypmp42'), 0, 0, 0, 0, ...ascii('isommp42')]],
    ['html', ascii('<!DOCTYPE html><html>')],
    ['svg', ascii('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['tom', []],
    ['kort', [0xff, 0xd8]],
  ]

  it.each(samples)('%s', (_name, bytes) => {
    const array = new Uint8Array(bytes)
    const shared = probeImageFormat(array)
    const expected = shared && !shared.isVector ? shared.mimeType : null
    expect(probeRasterFormat(array)).toBe(expected)
  })
})

describe('kontrollCore bildekontroll', () => {
  it('beskjærer som object-fit: cover – paritet med visibleSourceRect i src/domain/imageGeometry.ts', () => {
    for (const natural of [{ width: 3000, height: 1000 }, { width: 600, height: 600 }, { width: 1000, height: 4000 }]) {
      for (const frame of [{ width: 200, height: 600 }, { width: 1600, height: 900 }, { width: 300, height: 300 }]) {
        for (const focus of [{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 0.25 }]) {
          const ours = coverSourceRect(natural, frame, focus)
          const theirs = visibleSourceRect(frame, focus, natural)!
          for (const key of ['x', 'y', 'width', 'height'] as const) expect(ours[key]).toBeCloseTo(theirs[key], 6)
        }
      }
    }
  })

  it('godtar likt innhold, avviser annet og nekter å avgjøre når bildet ligner den tomme rammen', () => {
    const blank = solidSamples([0, 180, 216], 4)
    const photo = Array.from({ length: 16 }, (_, i) => [i * 15, 255 - i * 15, 100])
    const nearlyPhoto = photo.map(([r, g, b]) => [r + 3, g - 3, b])
    expect(judgeRegion(nearlyPhoto, photo, blank).verdict).toBe('match')
    expect(judgeRegion(blank, photo, blank).verdict).toBe('mismatch')
    const greyImage = solidSamples([0, 182, 214], 4)
    expect(judgeRegion(blank, greyImage, blank).verdict).toBe('inconclusive')
    expect(DISTINCT_MIN).toBeGreaterThan(MATCH_TOLERANCE)
  })
})

describe('kontroll.html', () => {
  it('inneholder nøyaktig gjeldende kontrollCore.mjs (kjør syncKontroll.mjs ved endring)', () => {
    const core = readFileSync(join(here, 'kontrollCore.mjs'), 'utf8').trim()
    const html = readFileSync(join(here, 'kontroll.html'), 'utf8')
    const begin = html.indexOf('// ==== BEGIN kontrollCore.mjs ====')
    const end = html.indexOf('// ==== END kontrollCore.mjs ====')
    expect(begin).toBeGreaterThanOrEqual(0)
    expect(html.slice(begin, end + '// ==== END kontrollCore.mjs ===='.length)).toBe(core)
  })

  it('laster ingen eksterne skript eller stilark', () => {
    const html = readFileSync(join(here, 'kontroll.html'), 'utf8')
    expect(html).not.toMatch(/<script[^>]+src=/i)
    expect(html).not.toMatch(/<link[^>]+stylesheet/i)
    expect(html).not.toMatch(/@import/i)
  })
})
