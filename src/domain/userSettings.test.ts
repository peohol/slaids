import { describe, expect, it } from 'vitest'
import { RECENT_FONTS_MAX, normalizeFontIdList, toggledFavoriteFont, withRecentFont } from './userSettings'

describe('skriftvelgerens favoritter og nylig brukte', () => {
  it('stoler bare på en ryddet liste av id-er', () => {
    expect(normalizeFontIdList(null, 5)).toEqual([])
    expect(normalizeFontIdList(['inter', 3, '', 'inter', 'lato', 'roboto'], 2)).toEqual(['inter', 'lato'])
  })

  it('legger den sist brukte øverst, uten dubletter og med en øvre grense', () => {
    let recent: string[] = []
    for (let index = 0; index < RECENT_FONTS_MAX + 3; index += 1) recent = withRecentFont(recent, `f${index}`)
    expect(recent).toHaveLength(RECENT_FONTS_MAX)
    expect(withRecentFont(recent, recent[3])[0]).toBe(recent[3])
    expect(new Set(withRecentFont(recent, recent[3])).size).toBe(RECENT_FONTS_MAX)
  })

  it('legger til og fjerner en favoritt', () => {
    expect(toggledFavoriteFont(['inter'], 'lato')).toEqual(['inter', 'lato'])
    expect(toggledFavoriteFont(['inter', 'lato'], 'inter')).toEqual(['lato'])
  })
})
