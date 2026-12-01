import { describe, expect, it } from 'vitest'
import type { DriveFileReference } from '../shared/driveLink'
import {
  DRIVE_IMAGE_CSP,
  DRIVE_IMAGE_HOST,
  DRIVE_IMAGE_WIDTHS,
  classifyDriveImageResponse,
  distinctDriveImageRequests,
  driveImageUrl,
  driveRequestWidth,
} from './driveImage'

const A: DriveFileReference = { provider: 'google-drive', fileId: '19Fx6pTBdS-ZkoucTCId2QZ0zVgmvOCom' }
const B: DriveFileReference = { provider: 'google-drive', fileId: '18onwpszLRsc62P92f7biat6ORbXtL7u4' }

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32])
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
const HTML = new TextEncoder().encode('<!DOCTYPE html><title>Error 500 (Server Error)!!1</title>')

describe('driveRequestWidth (prototype)', () => {
  it('velger alltid et av de faste trinnene', () => {
    for (let width = 1; width <= 4000; width += 37) {
      expect(DRIVE_IMAGE_WIDTHS).toContain(driveRequestWidth(width))
    }
  })

  it('dekker visningsbredden ganger tettheten når et trinn er stort nok, og velger det minste slike', () => {
    for (let width = 1; width <= 1600; width += 13) {
      const chosen = driveRequestWidth(width, 2)
      const needed = width * 2
      if (needed <= DRIVE_IMAGE_WIDTHS[DRIVE_IMAGE_WIDTHS.length - 1]) {
        expect(chosen).toBeGreaterThanOrEqual(needed)
        const smaller = DRIVE_IMAGE_WIDTHS.filter((w) => w < chosen)
        expect(smaller.every((w) => w < needed)).toBe(true)
      } else {
        expect(chosen).toBe(DRIVE_IMAGE_WIDTHS[DRIVE_IMAGE_WIDTHS.length - 1])
      }
    }
  })

  it('er monoton: en bredere visning får aldri et mindre bilde', () => {
    let previous = 0
    for (let width = 1; width <= 3000; width += 7) {
      const chosen = driveRequestWidth(width)
      expect(chosen).toBeGreaterThanOrEqual(previous)
      previous = chosen
    }
  })
})

describe('driveImageUrl (prototype)', () => {
  it('bygger lh3-adressen med bredden og ingenting annet', () => {
    expect(driveImageUrl(A, 1600)).toBe(`https://${DRIVE_IMAGE_HOST}/d/${A.fileId}=w1600`)
  })

  it('tar med delingsnøkkelen i spørringen', () => {
    const url = new URL(driveImageUrl({ ...A, resourceKey: '0-abc_DEF' }, 400))
    expect(url.host).toBe(DRIVE_IMAGE_HOST)
    expect(url.searchParams.get('resourcekey')).toBe('0-abc_DEF')
  })

  it.each([0, -1, 1.5, 16384, Number.NaN])('avviser bredden %s', (width) => {
    expect(() => driveImageUrl(A, width)).toThrow(RangeError)
  })

  it('peker alltid på verten CSP-en tillater', () => {
    for (const width of DRIVE_IMAGE_WIDTHS) {
      const origin = new URL(driveImageUrl(B, width)).origin
      expect(DRIVE_IMAGE_CSP['img-src']).toContain(origin)
      expect(DRIVE_IMAGE_CSP['connect-src']).toContain(origin)
    }
  })
})

describe('classifyDriveImageResponse (prototype)', () => {
  it('godtar rasterbilder ut fra bytene, uansett oppgitt type', () => {
    expect(classifyDriveImageResponse({ status: 200, contentType: 'image/jpeg', bytes: JPEG })).toEqual({ kind: 'image', mimeType: 'image/jpeg' })
    expect(classifyDriveImageResponse({ status: 200, contentType: 'application/octet-stream', bytes: PNG })).toEqual({ kind: 'image', mimeType: 'image/png' })
  })

  it('kjenner igjen HTML i stedet for et bilde, også med feilstatus', () => {
    expect(classifyDriveImageResponse({ status: 500, contentType: 'text/html; charset=UTF-8', bytes: HTML })).toEqual({ kind: 'html', status: 500 })
    expect(classifyDriveImageResponse({ status: 200, contentType: 'text/html; charset=utf-8', bytes: HTML })).toEqual({ kind: 'html', status: 200 })
  })

  it('avviser en videofil og SVG', () => {
    expect(classifyDriveImageResponse({ status: 200, contentType: 'video/mp4', bytes: MP4 }).kind).toBe('not-image')
    expect(classifyDriveImageResponse({ status: 200, contentType: 'image/svg+xml', bytes: SVG }).kind).toBe('not-image')
  })

  it('gir feil for en statuskode utenfor 2xx som ikke er HTML', () => {
    expect(classifyDriveImageResponse({ status: 403, contentType: 'application/json', bytes: new Uint8Array() })).toEqual({ kind: 'error', status: 403 })
  })
})

describe('distinctDriveImageRequests (prototype)', () => {
  it('teller én adresse per fil og trinn, uansett hvor mange steder den vises', () => {
    const uses = [
      { source: A, displayWidth: 700 },
      { source: A, displayWidth: 650 },
      { source: A, displayWidth: 120 },
      { source: B, displayWidth: 700 },
    ]
    expect(distinctDriveImageRequests(uses)).toBe(3)
  })

  it('gir like mange forespørsler som filer når alle vises like stort', () => {
    const many = Array.from({ length: 50 }, (_, index) => ({
      source: { provider: 'google-drive' as const, fileId: `1${'a'.repeat(30)}${String(index).padStart(2, '0')}` },
      displayWidth: 800,
    }))
    expect(distinctDriveImageRequests([...many, ...many])).toBe(50)
  })
})
