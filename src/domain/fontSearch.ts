/**
 * Søk, filtrering og sortering i fontkatalogen (§ 15.6 B).
 *
 * Én regel for skriftvelgeren i editoren og for agentenes `list_fonts`, så et
 * søk etter «garamond» gir de samme familiene i samme rekkefølge begge steder.
 */

import { FONT_OPTIONS, isGuaranteedFont, type FontOption } from './fonts'

export const FONT_SORTS = ['popularity', 'alphabetical'] as const
export type FontSort = (typeof FONT_SORTS)[number]

/** Tegnsettet velgeren starter med: det norsk tekst trenger. */
export const DEFAULT_FONT_SUBSET = 'latin'

export interface FontQuery {
  /** Fritekst mot navnet; store/små bokstaver og aksenter spiller ingen rolle. */
  text?: string
  /** En av `FONT_CATEGORIES`, eller utelatt for alle. */
  category?: string
  /** Et tegnsett fonten må dekke (`latin`, `cyrillic` …), eller utelatt for alle. */
  subset?: string
  sort?: FontSort
  /** Bare fonter en agent kan velge; se `isGuaranteedFont`. */
  guaranteedOnly?: boolean
}

/** Kategoriene slik Google ordner dem, så de vanligste kommer først. */
const CATEGORY_ORDER = ['sans-serif', 'serif', 'display', 'handwriting', 'monospace']

function rank(order: readonly string[], value: string): number {
  const index = order.indexOf(value)
  return index === -1 ? order.length : index
}

/** Kategoriene katalogen faktisk har, i fast rekkefølge. */
export const FONT_CATEGORIES: readonly string[] = [
  ...new Set(FONT_OPTIONS.map((font) => font.category)),
].sort((a, b) => rank(CATEGORY_ORDER, a) - rank(CATEGORY_ORDER, b) || a.localeCompare(b))

/** Tegnsettene katalogen faktisk har, de som flest fonter dekker først. */
export const FONT_SUBSETS: readonly string[] = (() => {
  const counts = new Map<string, number>()
  for (const font of FONT_OPTIONS) {
    for (const subset of font.subsets) counts.set(subset, (counts.get(subset) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))
    .map(([subset]) => subset)
})()

/** Små bokstaver uten aksenter og skilletegn: «Playfair-Display» ~ «playfair display». */
export function normalizeFontSearch(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9æøå]+/g, ' ')
    .trim()
}

const searchKeys = new Map(FONT_OPTIONS.map((font) => [font.id, normalizeFontSearch(font.label)]))

function byPopularity(a: FontOption, b: FontOption): number {
  return (a.popularity ?? Infinity) - (b.popularity ?? Infinity) || byName(a, b)
}

function byName(a: FontOption, b: FontOption): number {
  return a.label.localeCompare(b.label, 'nb')
}

/**
 * Fontene som svarer til spørringen, sortert.
 *
 * Et fritekstsøk legger navn som *begynner* med teksten foran navn som bare
 * inneholder den, så «lato» finner Lato før Pirata One. Lokale fonter har ingen
 * popularitet og kommer sist i popularitetsrekkefølge.
 */
export function searchFonts(
  query: FontQuery,
  fonts: readonly FontOption[] = FONT_OPTIONS,
): FontOption[] {
  const text = normalizeFontSearch(query.text ?? '')
  const compare = query.sort === 'alphabetical' ? byName : byPopularity
  const matches = fonts.filter(
    (font) =>
      (!query.category || font.category === query.category) &&
      (!query.subset || font.subsets.includes(query.subset)) &&
      (!query.guaranteedOnly || isGuaranteedFont(font)) &&
      (!text || (searchKeys.get(font.id) ?? normalizeFontSearch(font.label)).includes(text)),
  )
  if (!text) return matches.sort(compare)
  const starts = (font: FontOption) =>
    (searchKeys.get(font.id) ?? normalizeFontSearch(font.label)).startsWith(text) ? 0 : 1
  return matches.sort((a, b) => starts(a) - starts(b) || compare(a, b))
}
