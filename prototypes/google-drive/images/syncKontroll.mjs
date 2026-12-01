/**
 * PROTOTYPE – kopierer `kontrollCore.mjs` inn i den frittstående `kontroll.html`.
 *
 * `kontroll.html` skal kunne åpnes i en vanlig nettleser uten byggesteg og uten
 * eksterne skript, så kjernen står inne i siden mellom markørene
 * `// ==== BEGIN kontrollCore.mjs ====` og `// ==== END kontrollCore.mjs ====`.
 * Kjør dette etter hver endring i kjernen; `kontrollCore.test.ts` feiler hvis
 * kopien er ulik.
 *
 *   node prototypes/google-drive/images/syncKontroll.mjs
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const BEGIN = '// ==== BEGIN kontrollCore.mjs ===='
const END = '// ==== END kontrollCore.mjs ===='

const core = readFileSync(join(here, 'kontrollCore.mjs'), 'utf8').trim()
const target = join(here, 'kontroll.html')
const html = readFileSync(target, 'utf8')
const start = html.indexOf(BEGIN)
const end = html.indexOf(END)
if (start < 0 || end < start) throw new Error('Fant ikke markørene i kontroll.html.')
writeFileSync(target, `${html.slice(0, start)}${core}${html.slice(end + END.length)}`)
process.stdout.write('kontroll.html er oppdatert.\n')
