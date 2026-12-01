import { describe, expect, it } from 'vitest'
import { OPTIMIZATION_PIXEL_DENSITY, SLIDE_HEIGHT, SLIDE_WIDTH } from '../../../src/domain/constants'
import { coverScale } from '../../../src/domain/imageGeometry'
import type { AssetOccurrence } from '../../../src/domain/imageOptimization'
import type { DriveFileReference } from '../shared/driveLink'
import {
  DRIVE_IMAGE_CSP,
  DRIVE_IMAGE_HOST,
  DRIVE_IMAGE_MAX_WIDTH,
  DRIVE_IMAGE_WIDTHS,
  classifyDriveImageResponse,
  distinctDriveImageRequests,
  driveImageUrl,
  driveRequestFor,
} from './driveImage'

const A: DriveFileReference = { provider: 'google-drive', fileId: '19Fx6pTBdS-ZkoucTCId2QZ0zVgmvOCom' }
const B: DriveFileReference = { provider: 'google-drive', fileId: '18onwpszLRsc62P92f7biat6ORbXtL7u4' }

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32])
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
const HTML = new TextEncoder().encode('<!DOCTYPE html><title>Error 500 (Server Error)!!1</title>')

function panelAt(width: number, height: number, focus = { x: 0.5, y: 0.5 }): AssetOccurrence {
  return { kind: 'panel', slideId: 's', nodeId: 'n', frame: { width, height }, focus }
}

/** Det optimaliseringsregelen krever: største dekkskala ganger tettheten, aldri over originalen. */
function ruleWidth(natural: { width: number; height: number }, frame: { width: number; height: number }): number {
  return Math.min(natural.width, natural.width * coverScale(frame, natural) * OPTIMIZATION_PIXEL_DENSITY)
}

describe('driveRequestFor (prototype) – samme geometri som bildeoptimaliseringen', () => {
  it('bredt foto i en smal, høy sone: høyden avgjør, ikke sonens bredde', () => {
    const natural = { width: 3000, height: 1000 }
    const request = driveRequestFor(natural, [panelAt(200, 600)])
    // Dekkskalaen er høyden: 600/1000 = 0,6; ganger tetthet 2 = 1,2 → hele originalen trengs.
    expect(request.requiredWidth).toBe(3000)
    expect(request.width).toBe(3200)
    expect(request.capped).toBe(false)
    // En regel som bare så på bredden (200 × 2 = 400) ville bestilt et sjudel så skarpt bilde.
    expect(200 * OPTIMIZATION_PIXEL_DENSITY).toBeLessThan(request.requiredWidth / 7)
  })

  it('PDF av en hel slide: logiske piksler ganger pixelRatio 2 er samme tetthet', () => {
    const natural = { width: 6000, height: 3375 }
    const request = driveRequestFor(natural, [panelAt(SLIDE_WIDTH, SLIDE_HEIGHT)])
    expect(request.requiredWidth).toBe(SLIDE_WIDTH * 2)
    expect(request.width).toBe(3200)
    expect(request.capped).toBe(false)
  })

  it('øvre grense: et panorama som dekker en høy ramme kappes, og det blir sagt', () => {
    const natural = { width: 8000, height: 2000 }
    const request = driveRequestFor(natural, [panelAt(SLIDE_WIDTH, SLIDE_HEIGHT)])
    expect(request.requiredWidth).toBe(7200)
    expect(request.width).toBe(DRIVE_IMAGE_MAX_WIDTH)
    expect(request.capped).toBe(true)
    // Konsekvensen: effektiv tetthet under 1, altså uskarpt på en høyoppløst skjerm.
    expect((request.width / request.requiredWidth) * OPTIMIZATION_PIXEL_DENSITY).toBeLessThan(1)
  })

  it('miniatyren trenger et mindre trinn enn scenen – ulike bruk kan gi ulike adresser', () => {
    const natural = { width: 4000, height: 3000 }
    const stage = driveRequestFor(natural, [panelAt(800, 600)])
    const thumbnailScale = 160 / SLIDE_WIDTH
    const thumbnail = driveRequestFor(natural, [panelAt(800 * thumbnailScale, 600 * thumbnailScale)])
    expect(thumbnail.width).toBeLessThan(stage.width)
    expect(driveImageUrl(A, thumbnail.width)).not.toBe(driveImageUrl(A, stage.width))
  })

  it('den største visningen avgjør når filen vises flere steder', () => {
    const natural = { width: 4000, height: 3000 }
    expect(driveRequestFor(natural, [panelAt(200, 150), panelAt(1200, 900)])).toEqual(driveRequestFor(natural, [panelAt(1200, 900)]))
  })

  it('generell regel: et trinn, minst det regelen krever når det går, ellers kappet', () => {
    const frames = [
      [120, 90], [200, 600], [400, 225], [800, 900], [1600, 900], [300, 900], [1600, 200],
    ] as const
    const naturals = [
      [600, 600], [1200, 800], [3000, 1000], [4000, 6000], [6000, 4000], [8000, 2000], [500, 4000],
    ] as const
    for (const [fw, fh] of frames) {
      for (const [nw, nh] of naturals) {
        const natural = { width: nw, height: nh }
        const frame = { width: fw, height: fh }
        const request = driveRequestFor(natural, [panelAt(fw, fh)])
        const needed = ruleWidth(natural, frame)
        expect(DRIVE_IMAGE_WIDTHS).toContain(request.width)
        expect(Math.abs(request.requiredWidth - needed)).toBeLessThanOrEqual(1)
        if (request.capped) {
          expect(request.requiredWidth).toBeGreaterThan(DRIVE_IMAGE_MAX_WIDTH)
          expect(request.width).toBe(DRIVE_IMAGE_MAX_WIDTH)
        } else {
          expect(request.width).toBeGreaterThanOrEqual(request.requiredWidth)
          expect(DRIVE_IMAGE_WIDTHS.filter((w) => w < request.width).every((w) => w < request.requiredWidth)).toBe(true)
        }
      }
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

  it.each([
    { provider: 'google-drive', fileId: 'kort' },
    { provider: 'google-drive', fileId: `${A.fileId}/../x` },
    { provider: 'google-drive', fileId: `${A.fileId}?x=1` },
    { provider: 'google-drive', fileId: A.fileId, resourceKey: 'ikke gyldig' },
    { provider: 'google-drive', fileId: A.fileId, resourceKey: '' },
    { provider: 'youtube', fileId: A.fileId },
  ])('avviser en ugyldig referanse %j', (source) => {
    expect(() => driveImageUrl(source as DriveFileReference, 400)).toThrow(TypeError)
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

  it('avviser en videofil, SVG og bilde-type uten bildebytes', () => {
    expect(classifyDriveImageResponse({ status: 200, contentType: 'video/mp4', bytes: MP4 }).kind).toBe('not-image')
    expect(classifyDriveImageResponse({ status: 200, contentType: 'image/svg+xml', bytes: SVG }).kind).toBe('not-image')
    expect(classifyDriveImageResponse({ status: 200, contentType: 'image/jpeg', bytes: HTML.slice(15) }).kind).toBe('not-image')
  })

  it('gir feil for en statuskode utenfor 2xx som ikke er HTML', () => {
    expect(classifyDriveImageResponse({ status: 403, contentType: 'application/json', bytes: new Uint8Array() })).toEqual({ kind: 'error', status: 403 })
  })
})

describe('distinctDriveImageRequests (prototype)', () => {
  it('teller én adresse per fil og trinn', () => {
    const natural = { width: 4000, height: 3000 }
    const uses = [
      { source: A, natural, occurrences: [panelAt(700, 525)] },
      { source: A, natural, occurrences: [panelAt(650, 487)] },
      { source: A, natural, occurrences: [panelAt(16, 12)] },
      { source: B, natural, occurrences: [panelAt(700, 525)] },
    ]
    expect(distinctDriveImageRequests(uses)).toBe(3)
  })
})
