/**
 * Hvor en video kan spilles inne i Slaids (§ 26.1, etappe 3): YouTube og Vimeo
 * der avspillingsverten finnes, Google Drive overalt unntatt på telefon, og
 * hver med sin minste flate.
 */

import { describe, expect, it } from 'vitest'
import { DRIVE_CONTROL_BAR_PX, holdsPlayer, isPhoneDevice, notPlayableNote, notPlayableReason } from './videoPlayers'

const DRIVE = { provider: 'google-drive', fileId: '1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu' } as const
const YOUTUBE = { provider: 'youtube', videoId: 'M7lc1UVf-VE' } as const

function device(coarse: boolean, width: number, height: number) {
  return {
    matchMedia: (query: string) => ({ matches: query === '(pointer: coarse)' && coarse }) as MediaQueryList,
    screen: { width, height } as Screen,
  }
}

describe('telefon eller ikke', () => {
  it.each([
    ['telefon på høykant', device(true, 412, 915), true],
    ['telefon på tvers', device(true, 915, 412), true],
    ['nettbrett', device(true, 820, 1180), false],
    ['PC med smalt vindu', device(false, 1920, 1080), false],
    ['PC med berøringsskjerm', device(true, 1920, 1080), false],
  ])('%s', (_name, win, phone) => {
    expect(isPhoneDevice(win)).toBe(phone)
  })
})

describe('hvor videoen kan spilles', () => {
  it('YouTube og Vimeo trenger avspillingsverten, men bryr seg ikke om telefon', () => {
    expect(notPlayableReason(YOUTUBE, 'https://video.slaids.no', true)).toBeNull()
    expect(notPlayableReason(YOUTUBE, null, false)).toBe('no-host')
    expect(notPlayableNote('no-host', 'youtube')).toBeNull()
  })

  it('Google Drive spilles uten verten, men ikke på telefon', () => {
    expect(notPlayableReason(DRIVE, null, false)).toBeNull()
    expect(notPlayableReason(DRIVE, 'https://video.slaids.no', true)).toBe('phone')
    expect(notPlayableNote('phone', 'google-drive')).toContain('På telefon åpnes den i Google Drive')
  })

  it('hver leverandør har sin minste flate', () => {
    expect(holdsPlayer({ width: 240, height: 220 }, 'youtube')).toBe(true)
    expect(holdsPlayer({ width: 240, height: 220 }, 'google-drive')).toBe(false)
    // Drives spiller (320 × 300) og Slaids' linje under den.
    expect(holdsPlayer({ width: 320, height: 300 }, 'google-drive')).toBe(false)
    expect(holdsPlayer({ width: 320, height: 300 + DRIVE_CONTROL_BAR_PX }, 'google-drive')).toBe(true)
    expect(holdsPlayer(null, 'vimeo')).toBe(false)
  })
})
