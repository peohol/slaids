/**
 * Bygger Slaids' felles Google Fonts-katalog: `src/domain/fontCatalogue.json`.
 *
 * Kjør med `npm run fonts:update`. Skriptet
 *
 *  1. henter Google Fonts' offentlige metadata (samme kilde som
 *     fonts.google.com bruker, uten nøkkel),
 *  2. laster hver familie i Chromium med bare tegnene i en fast prøvetekst
 *     (`&text=`, noen få kilobyte per familie), og
 *  3. måler den gjennomsnittlige glyfbredden i de vektene Slaids faktisk laster,
 *     og om familien har alle tegnene i prøveteksten – også æ, ø og å.
 *
 * Bredden er det tallet den hodeløse fit-estimatoren bruker
 * (`advanceRatioFor`). Den lagres med en sikkerhetsmargin (`ADVANCE_MARGIN`):
 * et for bredt estimat får agenten til å korte ned tekst som ville fått plass,
 * et for smalt ville latt tekst bli skjult. Margen er valgt slik at den
 * kuraterte katalogens håndsatte verdier stort sett ligger innenfor.
 *
 * En familie som mangler tegn i prøveteksten, tas med uten bredde (`null`):
 * den kan velges i editoren, der Slaids måler den ekte teksten, men aldri av en
 * agent. En måling som feiler (nett, tidsfrist), fjerner ingenting: familien
 * beholder forrige målte bredde, og familier som forsvant fra Googles liste,
 * beholdes (`font-catalogue-rows.mjs`). Feiler mer enn hver tiende måling,
 * skrives ingenting.
 *
 * Miljø: `PLAYWRIGHT_CHROMIUM_EXECUTABLE` peker på en annen Chromium enn
 * Playwrights egen; `FONT_CATALOGUE_LIMIT` måler bare de første N familiene
 * (for utprøving).
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { CATALOGUE_COLUMNS, measurementsTooBroken, mergeCatalogueRows } from './font-catalogue-rows.mjs'

const METADATA_URL = 'https://fonts.google.com/metadata/fonts'
const CSS_URL = 'https://fonts.googleapis.com/css2'
const OUTPUT = resolve(process.cwd(), 'src/domain/fontCatalogue.json')

/** Vanlig presentasjonstekst på norsk og engelsk, med tall og æøå. */
const SAMPLE =
  'Slaids lager presentasjoner med matematisk sonelayout. Både ærlige øyeblikk og små detaljer får plass, når teksten er kort og tydelig. ÆØÅ The quick brown fox jumps over the lazy dog 0123456789.'

/** Vektene rendreren bruker; se `FONT_WEIGHTS` i `src/domain/fonts.ts`. */
const TARGET_WEIGHTS = [400, 600, 700]
const ADVANCE_MARGIN = 1.1
const CONCURRENCY = 8
const TIMEOUT_MS = 20_000
const MEASURE_PX = 100

/** En moderne nettleser, så Google svarer med woff2 slik appen får. */
const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** «Sans Serif» → «sans-serif». Kategoriene er Googles egne, ikke en liste her. */
const slug = (value) =>
  value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** Oppretthengende vekter i familien, sortert. Kursiv («400i») lastes ikke. */
function uprightWeights(family) {
  return Object.keys(family.fonts)
    .filter((key) => /^\d+$/.test(key))
    .map(Number)
    .sort((a, b) => a - b)
}

/** Samme regel som `loadedWeights` i `src/domain/fontCatalogue.ts`. */
function loadedWeights(weights) {
  const chosen = TARGET_WEIGHTS.map((target) =>
    weights.reduce((best, weight) => {
      const distance = Math.abs(weight - target)
      const bestDistance = Math.abs(best - target)
      return distance < bestDistance || (distance === bestDistance && weight > best) ? weight : best
    }),
  )
  return [...new Set(chosen)].sort((a, b) => a - b)
}

async function fetchWithTimeout(url, init = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function sampleCss(family, weights) {
  const name = encodeURIComponent(family).replace(/%20/g, '+')
  const axis = weights.length === 1 && weights[0] === 400 ? '' : `:wght@${weights.join(';')}`
  const url = `${CSS_URL}?family=${name}${axis}&text=${encodeURIComponent(SAMPLE)}`
  const response = await fetchWithTimeout(url, { headers: { 'user-agent': BROWSER_UA } })
  if (!response.ok) throw new Error(`css2 svarte ${response.status}`)
  return response.text()
}

/**
 * Bredde per tegn i hver vekt, og om alle tegnene kom fra familien selv.
 *
 * Dekningen avgjøres ved å måle med to ulike reservefonter: kommer ett eneste
 * tegn fra reservefonten, blir de to breddene ulike.
 */
async function measure(page, family, weights, css) {
  await page.setContent(`<style>${css}</style>`)
  return page.evaluate(
    async ({ family, weights, sample, px }) => {
      const canvas = document.createElement('canvas').getContext('2d')
      const result = { advances: [], covered: true, loaded: true }
      for (const weight of weights) {
        const spec = `${weight} ${px}px "${family}"`
        await document.fonts.load(spec, sample)
        if (!document.fonts.check(spec, sample)) result.loaded = false
        canvas.font = `${spec}, monospace`
        const mono = canvas.measureText(sample).width
        canvas.font = `${spec}, serif`
        const serif = canvas.measureText(sample).width
        if (Math.abs(mono - serif) > 0.01) result.covered = false
        result.advances.push(mono / px / [...sample].length)
      }
      return result
    },
    { family, weights, sample: SAMPLE, px: MEASURE_PX },
  )
}

/** Det Google sier om familien, uten måling. */
function metadataOf(family) {
  return {
    family: family.family,
    category: slug(family.category),
    popularity: family.popularity,
    weights: uprightWeights(family),
    subsets: family.subsets.filter((subset) => subset !== 'menu'),
  }
}

/** Bredden, `null` når familien mangler tegn, eller `{ failed }` når målingen ikke kunne gjøres. */
async function measureFamily(page, entry) {
  try {
    const loads = loadedWeights(entry.weights)
    const css = await sampleCss(entry.family, loads)
    const measured = await measure(page, entry.family, loads, css)
    if (!measured.loaded) return { failed: 'lastet ikke i Chromium' }
    const advance = measured.covered
      ? Math.ceil(Math.max(...measured.advances) * ADVANCE_MARGIN * 100) / 100
      : null
    return { advance }
  } catch (error) {
    return { failed: error.message }
  }
}

async function main() {
  const response = await fetchWithTimeout(METADATA_URL)
  if (!response.ok) throw new Error(`Metadata svarte ${response.status}`)
  const metadata = await response.json()
  const limit = Number(process.env.FONT_CATALOGUE_LIMIT) || Infinity
  const families = metadata.familyMetadataList
    .slice()
    .sort((a, b) => a.family.localeCompare(b.family, 'en'))
    .slice(0, limit)
    .map(metadataOf)
    // En familie uten oppretthengende vekter kan ikke lastes som tekstfont.
    .filter((entry) => entry.weights.length > 0)

  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?.trim()
  const browser = await chromium.launch(executablePath ? { executablePath } : {})
  const measurements = new Map()
  let next = 0
  let done = 0
  async function worker() {
    const page = await browser.newPage()
    while (next < families.length) {
      const entry = families[next++]
      const measured = await measureFamily(page, entry)
      if ('failed' in measured) console.warn(`Kunne ikke måle ${entry.family}: ${measured.failed}`)
      measurements.set(entry.family, measured)
      done += 1
      if (done % 100 === 0) console.log(`${done}/${families.length}`)
    }
    await page.close()
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  await browser.close()

  const previous = (() => {
    try {
      return JSON.parse(readFileSync(OUTPUT, 'utf8'))
    } catch {
      return null
    }
  })()
  const { rows: kept, failed, retained } = mergeCatalogueRows(families, measurements, previous?.families ?? null)
  // Mange feil på én gang er nettet eller Google, ikke enkeltfamilier. Da
  // beholdes den kjente katalogen uendret.
  if (measurementsTooBroken(failed.length, families.length)) {
    throw new Error(
      `${failed.length} av ${families.length} familier kunne ikke måles. Katalogen er ikke endret.`,
    )
  }
  /** Noen få navn er nok til å se hva som skjedde; resten er et tall. */
  const some = (names) => names.slice(0, 20).join(', ') + (names.length > 20 ? ` og ${names.length - 20} til` : '')
  if (failed.length > 0) console.warn(`${failed.length} familier beholdt forrige måling: ${some(failed)}`)
  if (retained.length > 0) {
    console.warn(`${retained.length} familier beholdt fra forrige katalog (ikke i Googles liste): ${some(retained)}`)
  }

  const body = [
    '{',
    `  "source": ${JSON.stringify(METADATA_URL)},`,
    `  "updated": ${JSON.stringify(new Date().toISOString().slice(0, 10))},`,
    `  "sample": ${JSON.stringify(SAMPLE)},`,
    `  "advanceMargin": ${ADVANCE_MARGIN},`,
    `  "columns": ${JSON.stringify(CATALOGUE_COLUMNS).replace(/,/g, ', ')},`,
    '  "families": [',
    kept.map((row) => `    ${JSON.stringify(row)}`).join(',\n'),
    '  ]',
    '}',
    '',
  ].join('\n')
  writeFileSync(OUTPUT, body)
  const measured = kept.filter((row) => row[5] !== null).length
  console.log(`Skrev ${kept.length} familier (${measured} med målt bredde) til ${OUTPUT}`)
}

await main()
