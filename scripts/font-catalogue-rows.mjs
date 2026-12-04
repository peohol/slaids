/**
 * Hvordan en ny henting av Google Fonts-katalogen slås sammen med den forrige
 * (`update-font-catalogue.mjs`). Rene funksjoner, så regelen kan testes uten
 * nett og uten nettleser.
 *
 * Tre ting holdes fra hverandre:
 *
 *  - **Metadata** (navn, kategori, popularitet, vekter, tegnsett) kommer fra
 *    Googles liste og er alltid den nye.
 *  - **Målingen** (glyfbredden, eller `null` når familien mangler tegn) kommer
 *    fra Chromium. En måling som *feilet* – nettet, en tidsfrist, en fil som
 *    ikke lastet – er ikke det samme som en familie uten tegnene: da beholdes
 *    forrige målte bredde, og en familie som aldri er målt, tas med uten.
 *  - **Familier som forsvant** fra Googles liste beholdes fra forrige katalog.
 *    Lagrede dekk og font-id-er peker på dem, og Google fortsetter som regel å
 *    levere filene. En familie fjernes bare ved å slette raden for hånd.
 *
 * Slik kan en delvis mislykket henting aldri fjerne en font eller en målt
 * bredde som var der før.
 */

/** Kolonnene i `fontCatalogue.json`: `[family, category, popularity, weights, subsets, advance]`. */
export const CATALOGUE_COLUMNS = ['family', 'category', 'popularity', 'weights', 'subsets', 'advance']

/**
 * Katalogens rader etter en ny henting.
 *
 * @param {{ family: string, category: string, popularity: number, weights: number[], subsets: string[] }[]} metadata
 * @param {Map<string, { advance: number | null } | { failed: string }>} measurements
 * @param {readonly (readonly [string, string, number, number[], string[], number | null])[] | null} previous
 */
export function mergeCatalogueRows(metadata, measurements, previous) {
  const before = new Map((previous ?? []).map((row) => [row[0], row]))
  const failed = []
  const rows = metadata.map((entry) => {
    const measured = measurements.get(entry.family)
    let advance
    if (measured && !('failed' in measured)) {
      advance = measured.advance
    } else {
      failed.push(entry.family)
      advance = before.get(entry.family)?.[5] ?? null
    }
    return [entry.family, entry.category, entry.popularity, entry.weights, entry.subsets, advance]
  })
  const listed = new Set(metadata.map((entry) => entry.family))
  const retained = (previous ?? []).filter((row) => !listed.has(row[0]))
  const merged = [...rows, ...retained].sort((a, b) => a[0].localeCompare(b[0], 'en'))
  return { rows: merged, failed, retained: retained.map((row) => row[0]) }
}

/**
 * Om hentingen er så dårlig at katalogen ikke bør skrives i det hele tatt:
 * feiler mer enn hver tiende måling, er det nettet eller Google, ikke
 * enkeltfamilier.
 */
export function measurementsTooBroken(failedCount, total) {
  return total > 0 && failedCount > total * 0.1
}
