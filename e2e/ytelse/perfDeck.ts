/**
 * Dekket ytelsen måles på (`docs/KEYFRAMES_QA.md`, «Ytelse»): 60 sider, og på
 * den ene i midten 30 tilstander – utgangstilstanden og 29 trinn.
 *
 * Det er et dokument fra skjema v31, der trinnene fortsatt finnes. Innlastingen
 * gjør dem om til like mange nøkkelbilder, så samme dekk brukes før og etter.
 * `perfDeck.v31.json` har én slide av hvert slag, og sidene er kopier av dem;
 * ingenting her bygger på appens typer for trinn.
 */

import { readFileSync } from 'node:fs'
import type { ArchivedDeck } from '../deckArchive'
import { IMAGE_FILES } from '../deckParts'

export const PERF_PAGES = 60
/** Tilstandene på den ene sliden: utgangstilstanden og trinnene. */
export const PERF_STATES = 30
/** Den første tilstanden (nummerert fra 0) med en overgang på 2 sekunder, det lengste et trinn kunne ha. De før bruker 300 ms. */
export const FIRST_LONG_STATE = 10
/** Siden med tilstandene, 1-basert. */
export const PERF_STATES_PAGE = 30
/** Hver tjuende side er en inndeling. */
const PAGES_PER_SECTION = 20

export const PERF_FILES = IMAGE_FILES

/** Kopien av en slide fra malen: egne id-er, og `#` i teksten byttet med `label`. */
function copyOf(slide: object, page: number, label: number): object {
  const json = JSON.stringify(slide)
    .replace(/"id":"([^"]+)"/g, `"id":"$1-${page}"`)
    .replaceAll('#"', `${label}"`)
    .replaceAll('#.', `${label}.`)
  return JSON.parse(json) as object
}

/** Trinn som bytter hvilket innhold som er fremhevet, så hvert trinn endrer alle elementene. */
function withStates(slide: object): object {
  const targets = [...JSON.stringify(slide).matchAll(/"id":"(c_[^"]+)"/g)].map(([, id]) => id)
  return {
    ...slide,
    presentationSteps: {
      steps: Array.from({ length: PERF_STATES - 1 }, (_, index) => ({
        id: `st-ytelse-${index + 1}`,
        actions: [{ kind: 'highlight', targets: [targets[index % targets.length]], durationMs: index + 1 < FIRST_LONG_STATE ? 300 : 2000 }],
      })),
    },
  }
}

export function buildPerfDeck(): ArchivedDeck & { slides: object[] } {
  const template = JSON.parse(readFileSync(new URL('./perfDeck.v31.json', import.meta.url), 'utf8')) as ArchivedDeck & { slides: object[] }
  const [cover, section, content] = template.slides
  const rest = Array.from({ length: PERF_PAGES - 1 }, (_, index) => {
    const page = index + 2
    if (page % PAGES_PER_SECTION === 0) return copyOf(section, page, page / PAGES_PER_SECTION)
    const slide = copyOf(content, page, page)
    return page === PERF_STATES_PAGE ? withStates(slide) : slide
  })
  return { ...template, slides: [cover, ...rest] }
}
