/**
 * PROTOTYPE – ikke produksjonskode (IMPLEMENTATION_PLAN.md § 26.1, etappe 2, bilder).
 *
 * HTTP-sonder mot Google Drive uten nettleser, uten innlogging og uten
 * API-nøkkel. Svarer på: hvilke adresser gir selve bildet, med hvilke
 * CORS-/CORP-hoder og hurtigbufferregler, via hvilke omdirigeringer (vertene
 * CSP må tillate), om bytene er originalen eller en omkoding, og hva som kommer
 * tilbake for en ugyldig id, en videofil og Drive API uten nøkkel.
 *
 * Kjøres manuelt (ikke en vitest-test, den går mot nettet):
 *
 *   NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeHttp.mjs
 *
 * `NODE_USE_ENV_PROXY=1` trengs bare der utgående trafikk går via
 * `HTTPS_PROXY` (som i skymiljøet). Resultatet skrives til
 * `results/http.json` ved siden av skriptet.
 *
 * Strengt avgrenset diagnose, ikke en henteløsning:
 *  - bare de kontrollerte, offentlige testfilene i `endpoints.mjs` (ingen
 *    egne filer, ingen vilkårlige adresser);
 *  - bare vertene i `ALLOWED_HOSTS`, også etter omdirigering; omdirigeringer
 *    følges for hånd, høyst `MAX_REDIRECTS`, og en omdirigering til en annen
 *    vert stopper sonden;
 *  - tidsavbrudd per forespørsel og et tak på hvor mange byte som leses.
 */

import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FILES, endpointsFor } from './endpoints.mjs'
import { describeBytes } from './bytes.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const log = (line) => process.stdout.write(`${line}\n`)

/** Hodene som avgjør nettleserbruk; resten kastes for å holde JSON-en lesbar. */
const KEPT_HEADERS = [
  'content-type',
  'content-length',
  'content-disposition',
  'cache-control',
  'expires',
  'etag',
  'last-modified',
  'access-control-allow-origin',
  'access-control-expose-headers',
  'cross-origin-resource-policy',
  'cross-origin-embedder-policy',
  'x-frame-options',
  'content-security-policy',
  'location',
  'set-cookie',
]

function keptHeaders(headers) {
  const out = {}
  for (const name of KEPT_HEADERS) {
    const value = name === 'set-cookie' ? headers.getSetCookie?.().map((c) => c.split(';')[0].split('=')[0]) : headers.get(name)
    if (value !== null && value !== undefined && !(Array.isArray(value) && value.length === 0)) {
      out[name] = name === 'content-security-policy' ? String(value).slice(0, 160) : value
    }
  }
  return out
}

/** Følger omdirigeringer selv, så hver vert i kjeden blir registrert. */
/** Vertene sonden får kontakte. Alt annet, også som omdirigeringsmål, avvises. */
const ALLOWED_HOSTS = new Set([
  'drive.google.com',
  'drive.usercontent.google.com',
  'lh3.googleusercontent.com',
  'www.googleapis.com',
])
const MAX_REDIRECTS = 3
const TIMEOUT_MS = 20000
/** Nok for testfilene (videoen er 3,3 MB); mer leses aldri. */
const MAX_BYTES = 5 * 1024 * 1024

function allowedUrl(text) {
  const url = new URL(text)
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error(`Vert ikke tillatt for sonden: ${url.protocol}//${url.host}`)
  }
  return url.toString()
}

/** Les høyst `MAX_BYTES`; resten avbrytes. */
async function readCapped(response, controller) {
  const reader = response.body?.getReader()
  if (!reader) return { bytes: new Uint8Array(), truncated: false }
  const chunks = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (total + value.length > MAX_BYTES) {
      chunks.push(value.subarray(0, MAX_BYTES - total))
      total = MAX_BYTES
      controller.abort()
      return { bytes: concat(chunks, total), truncated: true }
    }
    chunks.push(value)
    total += value.length
  }
  return { bytes: concat(chunks, total), truncated: false }
}

function concat(chunks, total) {
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

/** Følger omdirigeringer selv, bare til tillatte verter, så hver vert i kjeden blir registrert. */
async function fetchChain(url, init = {}) {
  const hops = []
  let current = allowedUrl(url)
  for (let i = 0; i <= MAX_REDIRECTS; i += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const started = Date.now()
      const response = await fetch(current, { ...init, redirect: 'manual', signal: controller.signal })
      const hop = {
        url: current,
        host: new URL(current).host,
        status: response.status,
        ms: Date.now() - started,
        headers: keptHeaders(response.headers),
      }
      hops.push(hop)
      const location = response.headers.get('location')
      if (response.status >= 300 && response.status < 400 && location) {
        controller.abort()
        current = allowedUrl(new URL(location, current).toString())
        continue
      }
      const { bytes, truncated } = await readCapped(response, controller)
      return { hops, final: { ...hop, truncated }, bytes }
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(`Flere enn ${MAX_REDIRECTS} omdirigeringer`)
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function probeEndpoint(file, endpoint) {
  try {
    const { hops, final, bytes } = await fetchChain(endpoint.url, endpoint.init)
    const body = describeBytes(bytes)
    return {
      endpoint: endpoint.name,
      documented: endpoint.documented,
      url: endpoint.url,
      hosts: [...new Set(hops.map((h) => h.host))],
      redirects: hops.slice(0, -1).map((h) => `${h.status} ${h.host}`),
      status: final.status,
      headers: final.headers,
      byteLength: bytes.length,
      truncated: final.truncated,
      sha256: bytes.length > 0 ? sha256(bytes) : null,
      body,
      ms: hops.reduce((sum, h) => sum + h.ms, 0),
    }
  } catch (error) {
    return { endpoint: endpoint.name, url: endpoint.url, error: String(error?.cause?.message ?? error?.message ?? error) }
  }
}

/** Et lite, avgrenset knippe forespørsler: 48 stykker, 4 om gangen. Ikke en lasttest. */
async function burst(file) {
  const widths = [100, 120, 160, 200, 240, 300, 320, 400, 480, 500, 600, 640]
  const urls = []
  for (let round = 0; round < 4; round += 1) {
    for (const w of widths) urls.push(`https://lh3.googleusercontent.com/d/${file.id}=w${w + round}`)
  }
  const statuses = {}
  let index = 0
  const started = Date.now()
  async function worker() {
    while (index < urls.length) {
      const url = urls[index]
      index += 1
      try {
        const { final } = await fetchChain(url)
        statuses[final.status] = (statuses[final.status] ?? 0) + 1
      } catch (error) {
        statuses[String(error?.message)] = (statuses[String(error?.message)] ?? 0) + 1
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  return { requests: urls.length, concurrency: 4, statuses, totalMs: Date.now() - started }
}

/**
 * Svarer Google annerledes på hodene en nettleser sender? Nettleseren legger
 * alltid ved `Sec-Fetch-*` (fetch metadata); en serverhenting gjør det ikke.
 * Her etterlignes nettleserens hoder for et bilde og et `fetch` fra en annen
 * nettside, uten informasjonskapsler.
 */
const FETCH_METADATA_VARIANTS = {
  'ingen Sec-Fetch (som serverhenting/curl)': {},
  'nettleser: <img> fra annen nettside': { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'image' },
  'nettleser: fetch/crossorigin fra annen nettside': {
    'Sec-Fetch-Site': 'cross-site',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Dest': 'empty',
    Origin: 'https://slaids.example',
  },
  'nettleser: samme nettsted (google.com)': { 'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'image' },
  'nettleser: åpnet direkte i fanen': { 'Sec-Fetch-Site': 'none', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' },
}

async function fetchMetadataProbe(file) {
  const urls = {
    'uc-export-view': `https://drive.google.com/uc?export=view&id=${file.id}`,
    'usercontent-view': `https://drive.usercontent.google.com/download?id=${file.id}&export=view`,
    'thumbnail-w1000': `https://drive.google.com/thumbnail?id=${file.id}&sz=w1000`,
    'lh3-w1600': `https://lh3.googleusercontent.com/d/${file.id}=w1600`,
  }
  const out = {}
  for (const [variant, headers] of Object.entries(FETCH_METADATA_VARIANTS)) {
    out[variant] = {}
    for (const [name, url] of Object.entries(urls)) {
      const { hops, final } = await fetchChain(url, { headers })
      out[variant][name] = {
        chain: hops.map((h) => `${h.status} ${h.host}${h.headers['access-control-allow-origin'] ? ' (ACAO)' : ''}`),
        status: final.status,
        contentType: final.headers['content-type'] ?? null,
      }
    }
    log(`  ${variant}: ${Object.entries(out[variant]).map(([k, v]) => `${k}=${v.chain.join('>')}`).join(' ; ')}`)
  }
  return out
}

async function main() {
  const startedAt = new Date().toISOString()
  const results = []
  for (const file of FILES) {
    log(`== ${file.label} (${file.id})`)
    const rows = []
    for (const endpoint of endpointsFor(file)) {
      const row = await probeEndpoint(file, endpoint)
      rows.push(row)
      const b = row.body
      log(
        `  ${endpoint.name.padEnd(26)} ${String(row.status ?? 'ERR').padEnd(4)} ${(row.headers?.['content-type'] ?? row.error ?? '').slice(0, 40).padEnd(40)} ` +
          `${b?.format ?? ''} ${b?.width ? `${b.width}x${b.height}` : ''} ${row.byteLength ?? ''}B via ${row.hosts?.join(' > ') ?? ''}`,
      )
    }
    // Er bytene originalen? Sammenlign mot nedlastingen fra drive.usercontent.
    // Bare meningsfylt når nedlastingen faktisk er et bilde.
    const original = rows.find((r) => r.endpoint === 'usercontent-download')
    const originalIsImage = original?.status === 200 && ['jpeg', 'png', 'webp', 'gif'].includes(original.body?.format)
    for (const row of rows) {
      if (originalIsImage && row !== original && row.sha256) row.identicalToOriginal = row.sha256 === original.sha256
    }
    results.push({ file, rows })
  }

  log('== fetch metadata (Sec-Fetch-*), JPEG')
  const fetchMetadata = await fetchMetadataProbe(FILES[0])

  log('== knippe mot lh3 (48 forespørsler, 4 samtidig)')
  const burstResult = await burst(FILES[0])
  log(`  ${JSON.stringify(burstResult)}`)

  const out = {
    tool: 'prototypes/google-drive/images/probeHttp.mjs',
    startedAt,
    limits: { allowedHosts: [...ALLOWED_HOSTS], maxRedirects: MAX_REDIRECTS, timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES },
    environment: {
      node: process.version,
      viaProxy: Boolean(process.env.HTTPS_PROXY) && process.env.NODE_USE_ENV_PROXY === '1',
      note: 'Skymiljø uten Google-innlogging. Utgående trafikk via en egress-proxy (datasenter-IP), så Google kan svare annerledes enn til en vanlig hjemmeforbindelse.',
    },
    results,
    fetchMetadata,
    burst: burstResult,
  }
  const target = join(here, 'results', 'http.json')
  mkdirSync(dirname(target), { recursive: true })
  // Delingsnøkler skal aldri ligge i innsjekkede resultater, heller ikke falske.
  writeFileSync(target, `${JSON.stringify(out, null, 2).replace(/(resourcekey=)[^&"#\\]*/gi, '$1<skjult>')}\n`)
  log(`Skrev ${target}`)
}

await main()
