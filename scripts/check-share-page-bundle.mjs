/**
 * Sjekker at den bygde delingssiden virker i vanlig Node før den rulles ut,
 * slik `check-agent-bundle.mjs` gjør for agent-API-et.
 *
 * Kjører hele veien med en delingstjeneste som svarer lokalt: bundelen må la
 * seg laste, siden må være den nettopp bygde appen, og tittelen må havne i den.
 * Det siste ville sviktet i stillhet om `index.html` endret form.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const bundle = resolve(process.cwd(), 'src/server/generated/sharePage.js')
const appPage = readFileSync(resolve(process.cwd(), 'dist/index.html'), 'utf8')

const { serveSharePage, withLinkPreview } = await import(pathToFileURL(bundle).href).catch((error) =>
  fail(`Bundelen kunne ikke lastes av Node:\n${error?.stack ?? error}`),
)

const response = await serveSharePage(new Request('https://slaids.test/api/share-page'))
if (response.status !== 200 || (await response.text()) !== appPage) {
  fail('Uten en gyldig delingslenke skal svaret være appens egen side, uendret.')
}

const preview = withLinkPreview(appPage, 'Prøvetittel', 'Prøvebeskrivelse')
for (const [what, expected] of [
  ['tittelen', '<title>Prøvetittel – Slaids</title>'],
  ['korttittelen', '<meta property="og:title" content="Prøvetittel" />'],
]) {
  if (!preview.includes(expected)) fail(`Den bygde siden fikk ikke ${what} satt inn.`)
}
for (const tag of [/<title>/g, /<meta name="description"/g]) {
  if (preview.match(tag)?.length !== 1) fail(`Den bygde siden har ikke nøyaktig én ${tag.source}.`)
}

console.log('Delingssiden lastes av Node og får tittelen satt inn.')

function fail(message) {
  console.error(`\nDelingssiden er ikke klar til utrulling.\n${message}\n`)
  process.exit(1)
}
