/**
 * Google Fonts-katalogen, slik Slaids kjenner den (§ 15.6 B).
 *
 * Dataene er generert av `scripts/update-font-catalogue.mjs` fra Google Fonts'
 * offentlige metadata og ligger i `fontCatalogue.json`. Én fil, så editoren,
 * delte dekk, den hodeløse rendreren, PDF-eksporten og agentene alltid er enige
 * om hvilke familier som finnes, hvilke vekter de har og hvor brede de er.
 * Katalogen oppdateres ved å kjøre skriptet på nytt; en henting som feiler,
 * lar den kjente katalogen stå.
 *
 * Denne modulen gjør bare radene om til oppslag. Hvilke fonter Slaids tilbyr,
 * og hvordan en lagret fontstabel tolkes, avgjøres i `fonts.ts`.
 */

import catalogue from './fontCatalogue.json' with { type: 'json' }

/** Én familie fra Google Fonts. */
export interface GoogleFamily {
  family: string
  /** Googles egen kategori: `sans-serif`, `serif`, `display`, `handwriting`, `monospace` … */
  category: string
  /** Plass på Googles popularitetsliste; 1 er mest brukt. */
  popularity: number
  /** Opprette vekter familien faktisk har, stigende. */
  weights: readonly number[]
  /** Tegnsettene Google deler familien i: `latin`, `latin-ext`, `cyrillic` … */
  subsets: readonly string[]
  /**
   * Gjennomsnittlig glyfbredde i forhold til skriftstørrelsen, målt i Chromium
   * med sikkerhetsmargin, eller `undefined` når familien mangler tegn i
   * prøveteksten (blant annet æ, ø og å). Se skriptet.
   */
  advance?: number
}

type Row = [string, string, number, number[], string[], number | null]

/** Når katalogen sist ble hentet fra Google (ÅÅÅÅ-MM-DD). */
export const FONT_CATALOGUE_UPDATED: string = catalogue.updated

export const GOOGLE_FAMILIES: readonly GoogleFamily[] = (catalogue.families as Row[]).map(
  ([family, category, popularity, weights, subsets, advance]) => ({
    family,
    category,
    popularity,
    weights,
    subsets,
    ...(advance === null ? {} : { advance }),
  }),
)

/** Vektene rendreren tegner med: brødtekst, halvfet og fet. */
export const FONT_WEIGHTS: readonly number[] = [400, 600, 700]

/**
 * Vektene som lastes for en familie: den nærmeste familien har til hver av
 * `FONT_WEIGHTS`, ved likt avstand den tyngste. En familie med bare 400 lastes
 * da med 400 alene, og nettleseren lager halvfet og fet selv, i stedet for at
 * Google avviser hele forespørselen for en vekt som ikke finnes.
 *
 * Samme regel står i `scripts/update-font-catalogue.mjs`, som måler bredden i
 * akkurat disse vektene.
 */
export function loadedWeights(available: readonly number[]): number[] {
  if (available.length === 0) return [...FONT_WEIGHTS]
  const chosen = FONT_WEIGHTS.map((target) =>
    available.reduce((best, weight) => {
      const distance = Math.abs(weight - target)
      const bestDistance = Math.abs(best - target)
      return distance < bestDistance || (distance === bestDistance && weight > best) ? weight : best
    }),
  )
  return [...new Set(chosen)].sort((a, b) => a - b)
}

/** «Roboto Slab» → «roboto-slab». Også font-id-ene for nye familier lages slik. */
export function fontSlug(family: string): string {
  return family
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}
