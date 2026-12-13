import { afterEach, describe, expect, it } from 'vitest'
import {
  ALL_PRESENTATIONS,
  forgetLibrary,
  recallLibrary,
  rememberLibrary,
  rememberLibraryScroll,
  visibleScope,
  type LibrarySnapshot,
} from './libraryMemory'

const folders = [
  { id: 'f1', name: 'Kurs', createdAt: '2026-12-01T00:00:00.000Z' },
  { id: 'f2', name: 'Foredrag', createdAt: '2026-12-02T00:00:00.000Z' },
]

const snapshot: LibrarySnapshot = {
  summaries: [],
  folders,
  trashed: [],
  scope: { kind: 'folder', id: 'f2' },
  scrollTop: 0,
}

afterEach(forgetLibrary)

describe('bibliotekets minne', () => {
  it('gir det som ble vist tilbake bare til brukeren det ble vist for', () => {
    rememberLibrary('anna', snapshot)
    expect(recallLibrary('anna')).toEqual(snapshot)
    expect(recallLibrary('per')).toBeNull()
    expect(recallLibrary(null)).toBeNull()
    forgetLibrary()
    expect(recallLibrary('anna')).toBeNull()
  })

  it('husker rulleposisjonen, men ikke for en annen bruker', () => {
    rememberLibrary('anna', snapshot)
    rememberLibraryScroll('anna', 640)
    rememberLibraryScroll('per', 80)
    expect(recallLibrary('anna')?.scrollTop).toBe(640)
    expect(recallLibrary('per')).toBeNull()
  })
})

describe('visibleScope', () => {
  it('beholder en mappe som finnes, og alt som ikke er en mappe', () => {
    expect(visibleScope({ kind: 'folder', id: 'f1' }, folders)).toEqual({ kind: 'folder', id: 'f1' })
    expect(visibleScope({ kind: 'trash' }, [])).toEqual({ kind: 'trash' })
    expect(visibleScope(ALL_PRESENTATIONS, folders)).toBe(ALL_PRESENTATIONS)
  })

  it('gir «Alle» for en mappe som er slettet', () => {
    expect(visibleScope({ kind: 'folder', id: 'f3' }, folders)).toBe(ALL_PRESENTATIONS)
    expect(visibleScope({ kind: 'folder', id: 'f1' }, [])).toBe(ALL_PRESENTATIONS)
  })
})
