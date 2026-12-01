/**
 * PROTOTYPE – en liten lokal webserver for bildeprototypen.
 *
 * Serverer `prototype.html`/`prototype.mjs` og to biblioteker fra
 * `node_modules` (html-to-image og jsPDF, samme versjoner som appen) på
 * `http://127.0.0.1:<port>`, altså en annen opprinnelse enn Google, slik
 * Slaids er. `/blank.html` er en tom side som laster prototypen og kan få
 * `Content-Security-Policy` og `Referrer-Policy` fra spørringen (`?csp=…&rp=…`),
 * så sonden kan prøve hvilke verter en CSP må tillate. Bare for lokal testing:
 * serveren lytter kun på 127.0.0.1.
 *
 *   node prototypes/google-drive/images/serve.mjs      # åpne adressen som skrives ut
 */

import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..', '..')

const FILES = {
  '/prototype.html': [join(here, 'prototype.html'), 'text/html; charset=utf-8'],
  '/prototype.mjs': [join(here, 'prototype.mjs'), 'text/javascript; charset=utf-8'],
  '/kontrollCore.mjs': [join(here, 'kontrollCore.mjs'), 'text/javascript; charset=utf-8'],
  '/kontroll.html': [join(here, 'kontroll.html'), 'text/html; charset=utf-8'],
  '/vendor/html-to-image.js': [join(root, 'node_modules/html-to-image/dist/html-to-image.js'), 'text/javascript; charset=utf-8'],
  '/vendor/jspdf.umd.min.js': [join(root, 'node_modules/jspdf/dist/jspdf.umd.min.js'), 'text/javascript; charset=utf-8'],
}

const BLANK = `<!doctype html><html lang="no"><head><meta charset="UTF-8"><title>Prøveside</title>
<script src="/vendor/html-to-image.js"></script><script src="/vendor/jspdf.umd.min.js"></script>
<link rel="stylesheet" href="/prototype.css">
</head><body><div id="out"></div><div id="stage"></div>
<script type="module">
import * as proto from './prototype.mjs'
window.proto = proto
window.cspViolations = []
document.addEventListener('securitypolicyviolation', (e) => window.cspViolations.push({ directive: e.effectiveDirective, blocked: e.blockedURI }))
window.protoReady = true
</script></body></html>`

/** CSS-en fra prototype.html, så de tomme prøvesidene tegner panelene likt. */
function prototypeCss() {
  const html = readFileSync(join(here, 'prototype.html'), 'utf8')
  return /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? ''
}

export function startServer(port = 0) {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/' || url.pathname === '/blank.html') {
      const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
      const csp = url.searchParams.get('csp')
      const rp = url.searchParams.get('rp')
      if (csp) headers['content-security-policy'] = csp
      if (rp) headers['referrer-policy'] = rp
      response.writeHead(200, headers)
      response.end(url.pathname === '/' ? readFileSync(FILES['/prototype.html'][0]) : BLANK)
      return
    }
    if (url.pathname === '/prototype.css') {
      response.writeHead(200, { 'content-type': 'text/css; charset=utf-8' })
      response.end(prototypeCss())
      return
    }
    const file = FILES[url.pathname]
    if (!file) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      response.end('Finnes ikke')
      return
    }
    response.writeHead(200, { 'content-type': file[1], 'cache-control': 'no-store' })
    response.end(readFileSync(file[0]))
  })
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const address = server.address()
      resolve({ server, origin: `http://127.0.0.1:${address.port}` })
    })
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { origin } = await startServer(Number(process.env.PORT ?? 8787))
  process.stdout.write(`Prototype: ${origin}/  (Ctrl+C for å stoppe)\n`)
}
