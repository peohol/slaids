/**
 * Videoavspilling uten nett i ende-til-ende-testene (§ 26.1, 1A.5).
 *
 * Appen bygges med `VITE_VIDEO_PLAYER_ORIGIN` satt til en vert som ikke finnes.
 * Playwright svarer for den med vertssiden og skriptene fra det samme bygget,
 * og for `https://www.youtube.com/iframe_api` med en falsk spiller som bare
 * melder hendelser. Slik prøves hele kjeden – ramme, sandkasse, kanal,
 * protokoll, feil og livssyklus – uten at noe når YouTube.
 *
 * Det er ikke en prøve av ekte YouTube-avspilling, og testene påstår ikke det.
 *
 * Den falske spilleren velger oppførsel etter video-id-en:
 *  - `Embed150xyz` melder feil 150 (innebygging nektet) når den er klar;
 *  - `BlockAuto01` melder at nettleseren stoppet automatisk avspilling;
 *  - alle andre er klare og spiller når de blir bedt om det.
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

const FAKE_IFRAME_API = `
(function () {
  function Player(element, options) {
    var id = options.videoId
    var events = options.events
    var box = document.createElement('div')
    box.setAttribute('data-fake-youtube', id)
    box.textContent = 'Falsk YouTube-spiller ' + id
    element.appendChild(box)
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
  /** Forespørslene etter vertssiden, med `Referer` slik hver av dem hadde den. */
  hostPages: Request[]
}

const YOUTUBE_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com)$/

/**
 * Server avspillingsverten fra `distDir` og den falske API-klienten, og noter
 * hver forespørsel som ville ha gått til YouTube.
 */
export async function serveVideoHost(context: BrowserContext, distDir = 'dist'): Promise<VideoTraffic> {
  const traffic: VideoTraffic = { youtube: [], hostPages: [] }
  const root = normalize(distDir)

  context.on('request', (request) => {
    const host = new URL(request.url()).hostname
    if (YOUTUBE_HOSTS.test(host)) traffic.youtube.push(request)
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
  return traffic
}
