// @vitest-environment node
/**
 * Stilarkene må kunne leses hele.
 *
 * En klammeparentes som mangler etter en sammenslåing, gir verken typefeil,
 * lintfeil eller byggfeil: nettleseren leser bare reglene etter den som en del
 * av regelen før, og oppsett et helt annet sted i appen blir stille feil. Denne
 * testen leser hvert stilark med PostCSS (som Vite selv bruker) og feiler på
 * slike brudd, med filnavn og linje.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'

const src = fileURLToPath(new URL('../src', import.meta.url))

const stylesheets = (readdirSync(src, { recursive: true }) as string[])
  .filter((path) => path.endsWith('.css'))
  .sort()

describe('stilarkene', () => {
  it('finnes', () => {
    expect(stylesheets.length).toBeGreaterThan(0)
  })

  it.each(stylesheets)('%s har hele regler', (path) => {
    expect(() => postcss.parse(readFileSync(`${src}/${path}`, 'utf8'), { from: path })).not.toThrow()
  })

  it('fanger en regel som mangler avsluttende klammeparentes', () => {
    expect(() => postcss.parse('.a {\n  color: red;\n\n.b {\n  color: blue;\n}\n')).toThrow(/Unclosed block/)
  })
})
