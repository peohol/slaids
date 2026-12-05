import type { CitationStyle } from './references'

export interface UserSettings {
  /**
   * Henvisningsstilen en ny presentasjon starter med. Hver presentasjon lagrer
   * sitt eget valg (`DeckSource.citationStyle`), så en endring her rører ingen
   * presentasjon som allerede finnes.
   */
  citationStyle: CitationStyle
  /**
   * Temamalen nye presentasjoner starter i (§ 15.4), eller `null` når brukeren
   * ikke har valgt noen. Da gjelder standardtemaet.
   */
  defaultThemeTemplateId: string | null
  /** Skriftvelgerens favoritter (§ 15.6 B): font-id-er, i den rekkefølgen de ble lagt til. */
  favoriteFonts: readonly string[]
  /** Skriftene brukeren sist tok i bruk, nyeste først, høyst `RECENT_FONTS_MAX`. */
  recentFonts: readonly string[]
}

export const DEFAULT_USER_SETTINGS: Readonly<UserSettings> = {
  citationStyle: 'numbered',
  defaultThemeTemplateId: null,
  favoriteFonts: [],
  recentFonts: [],
}

export const RECENT_FONTS_MAX = 8
/** Nok til enhver rimelig samling, og en grense for hva en rad kan vokse til. */
export const FAVORITE_FONTS_MAX = 200

/**
 * En lagret liste av font-id-er, slik den kan stoles på: bare strenger, uten
 * dubletter, og høyst `max`. En id katalogen ikke (lenger) kjenner, beholdes –
 * velgeren viser den bare ikke – så en katalog som mister en familie en stund,
 * ikke sletter brukerens favoritt.
 */
export function normalizeFontIdList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return []
  const ids: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.length === 0 || entry.length > 100) continue
    if (!ids.includes(entry)) ids.push(entry)
    if (ids.length === max) break
  }
  return ids
}

/** `id` øverst i nylig brukte, og den eldste ut når listen er full. */
export function withRecentFont(recent: readonly string[], id: string): string[] {
  return [id, ...recent.filter((entry) => entry !== id)].slice(0, RECENT_FONTS_MAX)
}

/** `id` lagt til eller fjernet fra favorittene. */
export function toggledFavoriteFont(favorites: readonly string[], id: string): string[] {
  return favorites.includes(id)
    ? favorites.filter((entry) => entry !== id)
    : [...favorites, id].slice(-FAVORITE_FONTS_MAX)
}
