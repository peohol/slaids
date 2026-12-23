/**
 * Videoavspilling uten nett i ende-til-ende-testene (§ 26.1, 1A.5).
 *
 * Appen bygges med `VITE_VIDEO_PLAYER_ORIGIN` satt til en vert som ikke finnes.
 * Playwright svarer for den med vertssiden og skriptene fra det samme bygget,
 * for `https://www.youtube.com/iframe_api` med en falsk YouTube-spiller, og for
 * `https://player.vimeo.com/api/player.js` med en falsk Vimeo-spiller. Begge
 * melder bare hendelser. Google Drives spillerside (`/file/d/ID/preview`)
 * besvares med en falsk side, og alt annet hos Drive avbrytes. Slik prøves hele kjeden – ramme, sandkasse, kanal,
 * protokoll, feil og livssyklus – uten at noe når YouTube eller Vimeo.
 *
 * Det er ikke en prøve av ekte avspilling hos noen av dem, og testene påstår
 * ikke det.
 *
 * De falske spillerne velger oppførsel etter video-id-en:
 *  - `Embed150xyz` / Vimeo `403403403` melder at innebygging er nektet;
 *  - `BlockAuto01` / Vimeo `401401401` melder at nettleseren stoppet
 *    automatisk avspilling;
 *  - alle andre er klare og spiller når de blir bedt om det, og et trykk på den
 *    falske YouTube-spilleren spiller videoen ferdig.
 *  - Vimeo `404404404` finnes ikke (oEmbed svarer 404).
 * Den falske Vimeo-spilleren skriver valgene den fikk på elementet sitt
 * (`data-options`), så en test kan se adresse, nøkkel og innebyggingsvalg, og
 * går ellers Vimeo-SDK-ens vei via oEmbed og en indre ramme (se `FAKE_VIMEO_API`).
 */

import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import type { BrowserContext, Request } from '@playwright/test'

export const VIDEO_PLAYER_E2E_ORIGIN = 'https://video-player.e2e.invalid'

export const VIDEO_IDS = {
  playable: 'M7lc1UVf-VE',
  embedDenied: 'Embed150xyz',
  autoplayBlocked: 'BlockAuto01',
} as const

export const DRIVE_IDS = {
  playable: '1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu',
  /** Svarer med en feilside slik Google viser den i rammen – uten noen hendelse til Slaids. */
  blocked: '1BlockedDriveFileForE2eTesting0000',
  resourceKey: '0-AbCdEfGhIjKlMnOpQrStUv',
} as const

/** Drives spillerside for én fil, slik `DriveVideoFrame` rammer den inn. */
const DRIVE_PREVIEW_PAGES = /^https:\/\/drive\.google\.com\/file\/d\/[A-Za-z0-9_-]+\/preview(\?.*)?$/

export const VIMEO_IDS = {
  playable: '76979871',
  hash: '8272103f6e',
  embedDenied: '403403403',
  notFound: '404404404',
  autoplayBlocked: '401401401',
} as const

const VIMEO_API_URL = 'https://player.vimeo.com/api/player.js'
const VIMEO_OEMBED_URL = 'https://vimeo.com/api/oembed.json'
/** Adressene den falske spilleren rammer inn, slik Vimeos SDK gjør. */
const VIMEO_PLAYER_PAGES = /^https:\/\/player\.vimeo\.com\/video\/\d+(\?.*)?$/

/**
 * Den falske Vimeo-SDK-en går den samme veien som den ekte når den lager
 * spilleren fra en adresse: den slår opp videoen i Vimeos oEmbed (`fetch` fra
 * vertens sandkasse, under vertens CSP og henvisningsregel), svarer med den
 * samme feilteksten som SDK-en ved 404 og 403, og rammer inn adressen oEmbed
 * gir i en indre `iframe`. Avspillingen er fortsatt bare hendelser.
 */
const FAKE_VIMEO_API = `
(function () {
  function Player(element, options) {
    var id = (/video\\/(\\d+)/.exec(options.url) || [])[1]
    var handlers = {}
    var box = document.createElement('div')
    box.setAttribute('data-fake-vimeo', id)
    box.setAttribute('data-options', JSON.stringify(options))
    element.appendChild(box)
    function emit(name, data) { (handlers[name] || []).forEach(function (handler) { handler(data) }) }
    function named(name, message) { var error = new Error(message || name); error.name = name; return error }
    var query = new URLSearchParams({ url: options.url, dnt: options.dnt ? '1' : '0' })
    var ready = fetch('${VIMEO_OEMBED_URL}?' + query.toString()).then(function (response) {
      if (response.status === 404) throw new Error('“' + options.url + '” was not found.')
      if (response.status === 403) throw new Error('“' + options.url + '” is not embeddable.')
      return response.json()
    }).then(function (data) {
      var src = (/src="([^"]+)"/.exec(data.html) || [])[1]
      var frame = document.createElement('iframe')
      frame.setAttribute('data-fake-vimeo-frame', '')
      frame.allow = 'autoplay; fullscreen; picture-in-picture'
      return new Promise(function (resolve) {
        frame.onload = function () { resolve() }
        frame.src = src
        box.appendChild(frame)
      })
    })
    this.on = function (name, handler) { (handlers[name] = handlers[name] || []).push(handler) }
    this.ready = function () { return ready }
    this.play = function () {
      if (id === '${VIMEO_IDS.autoplayBlocked}') return Promise.reject(named('NotAllowedError'))
      emit('play'); emit('playing')
      return Promise.resolve()
    }
    this.pause = function () { emit('pause'); return Promise.resolve() }
    this.setCurrentTime = function (seconds) { return Promise.resolve(seconds) }
    this.destroy = function () { box.remove(); return Promise.resolve() }
  }
  window.Vimeo = { Player: Player }
})()
`

/** Svaret oEmbed gir for en video: 403 for nektet innebygging, 404 for en som ikke finnes. */
function fakeOEmbed(url: URL): { status: number; json?: unknown } {
  const video = url.searchParams.get('url') ?? ''
  const id = /video\/(\d+)/.exec(video)?.[1]
  if (id === VIMEO_IDS.embedDenied) return { status: 403 }
  if (id === undefined || id === VIMEO_IDS.notFound) return { status: 404 }
  const src = new URL(video)
  src.searchParams.set('dnt', url.searchParams.get('dnt') ?? '0')
  return { status: 200, json: { type: 'video', video_id: Number(id), html: `<iframe src="${src}"></iframe>` } }
}

const FAKE_IFRAME_API = `
(function () {
  function Player(element, options) {
    var id = options.videoId
    var events = options.events
    var box = document.createElement('div')
    box.setAttribute('data-fake-youtube', id)
    box.textContent = 'Falsk YouTube-spiller ' + id
    element.appendChild(box)
    box.onclick = function () { events.onStateChange({ data: 0 }) }
    this.playVideo = function () {
      if (id === '${VIDEO_IDS.autoplayBlocked}') { events.onAutoplayBlocked(); return }
      events.onStateChange({ data: 1 })
    }
    this.pauseVideo = function () { events.onStateChange({ data: 2 }) }
    this.mute = function () { box.setAttribute('data-muted', '') }
    this.destroy = function () { box.remove() }
    var self = this
    setTimeout(function () {
      if (id === '${VIDEO_IDS.embedDenied}') { events.onError({ data: 150 }); return }
      events.onReady()
    }, 20)
    return self
  }
  window.YT = { Player: Player }
  setTimeout(function () { if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady() }, 0)
})()
`

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

/** Det som nådde de falske vertene, så en test kan si hva som ble sendt – og ikke. */
export interface VideoTraffic {
  /** Hver forespørsel til en YouTube- eller Google-videovert, ekte eller falsk. */
  youtube: Request[]
  /** Hver forespørsel til en Vimeo-vert, ekte eller falsk. */
  vimeo: Request[]
  /** Hver forespørsel til en Google Drive-vert, ekte eller falsk. */
  drive: Request[]
  /** Forespørslene etter vertssiden, med `Referer` slik hver av dem hadde den. */
  hostPages: Request[]
}

const YOUTUBE_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com)$/
const VIMEO_HOSTS = /(^|\.)(vimeo\.com|vimeocdn\.com)$/
const DRIVE_HOSTS = /^(drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com)$/

/**
 * Server avspillingsverten fra `distDir` og den falske API-klienten, og noter
 * hver forespørsel som ville ha gått til YouTube.
 */
export async function serveVideoHost(context: BrowserContext, distDir = 'dist'): Promise<VideoTraffic> {
  const traffic: VideoTraffic = { youtube: [], vimeo: [], drive: [], hostPages: [] }
  const root = normalize(distDir)

  context.on('request', (request) => {
    const host = new URL(request.url()).hostname
    if (YOUTUBE_HOSTS.test(host)) traffic.youtube.push(request)
    if (VIMEO_HOSTS.test(host)) traffic.vimeo.push(request)
    if (DRIVE_HOSTS.test(host)) traffic.drive.push(request)
  })

  await context.route(`${VIDEO_PLAYER_E2E_ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname
    const file = normalize(join(root, path))
    if (!file.startsWith(root) || path === '/') return route.fulfill({ status: 404, body: '' })
    if (path.endsWith('.html')) traffic.hostPages.push(route.request())
    try {
      const body = await readFile(file)
      return route.fulfill({
        status: 200,
        body,
        headers: { 'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream' },
      })
    } catch {
      return route.fulfill({ status: 404, body: '' })
    }
  })

  await context.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({ status: 200, body: FAKE_IFRAME_API, headers: { 'content-type': 'text/javascript' } }),
  )
  // Ingenting annet når YouTube: en forespørsel hit er en feil testen ser.
  await context.route(/https:\/\/([a-z0-9-]+\.)*(youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com)\/.*/, (route) =>
    route.request().url() === 'https://www.youtube.com/iframe_api' ? route.fallback() : route.abort(),
  )
  // Ingenting annet når Vimeo: alt som ikke er SDK-en, oEmbed eller en
  // spillerside, avbrytes, så en test ser det. Registrert først, så de
  // smalere rutene under får forespørselen før den.
  await context.route(/https:\/\/([a-z0-9-]+\.)*(vimeo\.com|vimeocdn\.com)\/.*/, (route) => route.abort())
  await context.route(VIMEO_API_URL, (route) =>
    route.fulfill({ status: 200, body: FAKE_VIMEO_API, headers: { 'content-type': 'text/javascript' } }),
  )
  await context.route(/^https:\/\/vimeo\.com\/api\/oembed\.json\?/, (route) => {
    const { status, json } = fakeOEmbed(new URL(route.request().url()))
    return route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } })
  })
  await context.route(VIMEO_PLAYER_PAGES, (route) =>
    route.fulfill({
      status: 200,
      body: '<!doctype html><title>Falsk Vimeo-spiller</title><p>Falsk Vimeo-spiller</p>',
      headers: { 'content-type': 'text/html; charset=utf-8' },
    }),
  )
  // Google Drive: bare spillersiden besvares, med en falsk side; alt annet avbrytes.
  await context.route(/https:\/\/(drive|docs|drive\.usercontent)\.google\.com\/.*/, (route) => route.abort())
  await context.route(DRIVE_PREVIEW_PAGES, (route) =>
    route.fulfill({
      status: 200,
      body: route.request().url().includes(DRIVE_IDS.blocked)
        ? '<!doctype html><title>Feil</title><p>Falsk Drive-feilside: Du trenger tilgang</p>'
        : '<!doctype html><title>Falsk Drive-spiller</title><p>Falsk Drive-spiller</p>',
      headers: { 'content-type': 'text/html; charset=utf-8' },
    }),
  )
  return traffic
}
