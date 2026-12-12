// @vitest-environment node
/**
 * The browser-test selection, held to what `docs/E2E_CI.md` says it is.
 *
 * The tags in the specs are the selection: `@pr` is the fixed core every pull
 * request runs, and `@omr-<område>` are the area groups a pull request runs on
 * top when it touches that area. The document lists every spec file with its
 * core and areas so a reviewer can see what a green check covers, and the
 * workflow runs the tags. Those drift apart silently, so this reads all of
 * them and fails when they disagree — or when a tag is misspelt, since a
 * misspelt tag is a test no selection would ever pick.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url))
const read = (path: string) => readFileSync(root(path), 'utf8')

const PR_TAG = '@pr'
const AREA_PREFIX = '@omr-'
/** Områdegruppene, i samme rekkefølge som i dokumentet og GitHub-sak #241. */
const AREAS = ['redigering', 'tema', 'presentasjon', 'deling', 'eksport', 'media', 'mobil', 'bibliotek']

interface Selection {
  core: boolean
  areas: string[]
}

function specFiles(): string[] {
  return readdirSync(root('e2e'))
    .filter((name) => name.endsWith('.spec.ts'))
    .sort()
}

/**
 * Every selection tag written in a spec, as a string literal. A tag can sit
 * on a test, on a describe, or in a variable a loop chooses from, so the
 * literals are read rather than the call sites.
 */
function tagsIn(file: string): string[] {
  const literals = read(`e2e/${file}`).matchAll(/['"`](@(?:pr|omr-)[^'"`]*)['"`]/g)
  return [...new Set([...literals].map((match) => match[1]))].sort()
}

function taggedSelection(file: string): Selection {
  const tags = tagsIn(file)
  return {
    core: tags.includes(PR_TAG),
    areas: AREAS.filter((area) => tags.includes(`${AREA_PREFIX}${area}`)),
  }
}

function documentedSelection(): Map<string, Selection> {
  const doc = read('docs/E2E_CI.md')
  const table = /<!-- e2e-utvalg:start -->([\s\S]*?)<!-- e2e-utvalg:end -->/.exec(doc)
  if (!table) throw new Error('docs/E2E_CI.md mangler tabellen over utvalget.')
  const rows = [...table[1].matchAll(/^\| `([^`]+\.spec\.ts)` \| ([^|]*) \| ([^|]*) \|/gm)]
  return new Map(
    rows.map(([, file, core, areas]) => [
      file,
      {
        core: core.trim() === 'ja',
        areas: areas.trim() === '–' ? [] : areas.split(',').map((area) => area.trim()),
      },
    ]),
  )
}

describe('utvalget av nettlesertestene', () => {
  it('dokumentet har én rad for hver testfil, og bare for dem', () => {
    expect([...documentedSelection().keys()].sort()).toEqual(specFiles())
  })

  it('kjernen og områdene i dokumentet er de samme som taggene i hver testfil', () => {
    const documented = documentedSelection()
    for (const file of specFiles()) {
      expect(documented.get(file), file).toEqual(taggedSelection(file))
    }
  })

  it('ingen tagg er ukjent, og hver område- og kjernetagg brukes', () => {
    const known = [PR_TAG, ...AREAS.map((area) => `${AREA_PREFIX}${area}`)]
    const used = new Set(specFiles().flatMap(tagsIn))
    expect([...used].filter((tag) => !known.includes(tag))).toEqual([])
    expect(known.filter((tag) => !used.has(tag))).toEqual([])
  })

  it('arbeidsflyten kjører utvalget med samme tag', () => {
    expect(read('.github/workflows/e2e.yml')).toContain(`--grep ${PR_TAG}`)
  })
})
