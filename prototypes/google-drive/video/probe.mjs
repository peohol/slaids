// PROTOTYPE – ikke produksjonskode (IMPLEMENTATION_PLAN.md § 26.1, etappe 2).
//
// Prøver Google Drive-video i headless Chromium med en ren profil (ikke
// innlogget i Google). Kjøres manuelt, krever nett, og plukkes ikke opp av
// Vitest (filen er ikke *.test.ts):
//
//   node prototypes/google-drive/video/probe.mjs            alle prøver
//   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/opt/pw-browsers/chromium node …   med en annen Chromium
//   ONLY=previewNoReferrer,directVideo node …                         bare noen prøver
//   node prototypes/google-drive/video/probe.mjs --serve    bare serverne, for manuell prøving
//
// Starter to lokale servere, så origin, avsender (Referer) og CSP oppfører seg
// som i Slaids:
//   APP     http://127.0.0.1:4810  appens origin; /s/<token> får Referrer-Policy: no-referrer
//   PLAYER  http://localhost:4811  en simulert avspillingsvert på en annen origin og et annet nettsted
//
// Resultatet skrives til results.json ved siden av skriptet, skjermbilder til
// SCREENSHOT_DIR (standard /mnt/project-files/google-drive/video/). Ingen
// informasjonskapselverdier lagres, bare navn og domene.
//
// Playwright leser rammene på tvers av origin for å måle avspillingen. Det kan
// bare testverktøyet; en ekte Slaids-side kan ikke se inn i Drives ramme.

import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, devices, request } from '@playwright/test'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..', '..', '..')
const PAGES = join(HERE, 'pages')
const APP_PORT = 4810
const PLAYER_PORT = 4811
const APP = `http://127.0.0.1:${APP_PORT}`
const PLAYER = `http://localhost:${PLAYER_PORT}`
/** Står i adressen til den simulerte delingssiden; skal aldri nå Google. */
const TOKEN = 'HEMMELIG-DELINGSTOKEN-4f9c2a'

/**
 * Testfilen: en offentlig («Alle med linken») mp4 på 3,25 MB som noen andre
 * har lagt ut på en offentlig nettside
 * (https://sites.dartmouth.edu/billtest/2020/04/03/test-of-video-on-google-drive).
 */
const VIDEO_ID = '1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu'
/** Ser ut som en id, men finnes ikke. */
const MISSING_ID = '1aB3cD4eF5gH6iJ7kL8mN9oP0qR1sT2uV'
/** En oppdiktet resourcekey: viser bare hva som skjer når en unødvendig nøkkel følger med. */
const BOGUS_RESOURCE_KEY = '0-AAAAAAAAAAAAAAAAAAAAAA'

const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || '/mnt/project-files/google-drive/video/'

/**
 * Som playwright.config.ts: `PLAYWRIGHT_CHROMIUM_EXECUTABLE` peker på en
 * forhåndsinstallert Chromium når den ikke er den Playwright-versjonen venter.
 * Sandkasserammer i egen prosess (IsolateSandboxedIframes) er slått av av samme
 * grunn som der: ellers når ikke Playwright inn i rammene i sandkassen for å
 * måle avspillingen. Sandkassen håndheves likevel av rendreren.
 */
const LAUNCH = {
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
  args: ['--disable-features=IsolateSandboxedIframes'],
}
const out = (text) => process.stdout.write(`${text}\n`)

/* ------------------------------------------------------------------ *
 * Servere
 * ------------------------------------------------------------------ */

/** CSP-en fra den ekte video-player.html, så verten prøves med dagens regler. */
function productionHostCsp() {
  const html = readFileSync(join(REPO, 'video-player.html'), 'utf8')
  const match = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)
  if (!match) throw new Error('Fant ikke CSP-en i video-player.html')
  return match[1]
}

/** Den samme CSP-en med Drive lagt til i frame-src, og ingenting annet endret. */
function withDriveFrameSrc(csp) {
  return csp.replace(/frame-src ([^;]+)/, (_, sources) => `frame-src ${sources} https://drive.google.com`)
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8' }

function sendPage(res, name, headers = {}) {
  const ext = name.slice(name.lastIndexOf('.'))
  res.writeHead(200, { 'content-type': TYPES[ext], 'cache-control': 'no-store', ...headers })
  res.end(readFileSync(join(PAGES, name)))
}

function startServers() {
  const csp = { dagens: productionHostCsp() }
  csp.drive = withDriveFrameSrc(csp.dagens)

  const app = createServer((req, res) => {
    const url = new URL(req.url, APP)
    if (url.pathname === '/app') return sendPage(res, 'app.html')
    // Som vercel.json for /s/:path*.
    if (url.pathname.startsWith('/s/')) {
      return sendPage(res, 'app.html', { 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' })
    }
    if (url.pathname === '/direct.html' || url.pathname === '/direct.mjs') return sendPage(res, url.pathname.slice(1))
    if (url.pathname === '/cookie-control') {
      res.writeHead(200, { 'content-type': 'text/html' })
      return res.end(`<!doctype html><iframe src="${PLAYER}/set-cookie"></iframe>`)
    }
    res.writeHead(404).end()
  })

  const player = createServer((req, res) => {
    const url = new URL(req.url, PLAYER)
    if (url.pathname === '/host.html') {
      const variant = url.searchParams.get('csp') === 'dagens' ? 'dagens' : 'drive'
      // Som vercel.json for /video-player.html, pluss CSP-en fra video-player.html.
      return sendPage(res, 'host.html', {
        'content-security-policy': csp[variant],
        'referrer-policy': 'strict-origin',
        'x-robots-tag': 'noindex, nofollow',
        'x-content-type-options': 'nosniff',
        'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      })
    }
    if (url.pathname === '/host.mjs') return sendPage(res, 'host.mjs')
    // Kontroll for blokkerte tredjeparts informasjonskapsler.
    if (url.pathname === '/set-cookie') {
      res.writeHead(200, {
        'content-type': 'text/html',
        'set-cookie': 'probe3pc=1; SameSite=None; Secure; Path=/',
      })
      return res.end('ok')
    }
    res.writeHead(404).end()
  })

  return Promise.all([
    new Promise((resolve) => app.listen(APP_PORT, '127.0.0.1', resolve)),
    new Promise((resolve) => player.listen(PLAYER_PORT, 'localhost', resolve)),
  ]).then(() => ({ csp, close: () => Promise.all([app.close(), player.close()]) }))
}

/* ------------------------------------------------------------------ *
 * Måling
 * ------------------------------------------------------------------ */

const hostOf = (url) => {
  try {
    return new URL(url).host
  } catch {
    return url.slice(0, 40)
  }
}
const isLocal = (url) => /^https?:\/\/(127\.0\.0\.1|localhost):/.test(url) || !/^https?:/.test(url)

/** Følger med på all trafikk fra én side (alle rammer). */
function recordTraffic(page) {
  const log = { requests: [], responses: [], failed: [], console: [] }
  page.on('request', (request) => {
    log.requests.push({ url: request.url(), host: hostOf(request.url()), type: request.resourceType(), request })
  })
  page.on('response', async (response) => {
    const headers = await response.headersArray().catch(() => [])
    const pick = (name) => headers.find((h) => h.name.toLowerCase() === name)?.value
    log.responses.push({
      url: response.url(),
      host: hostOf(response.url()),
      status: response.status(),
      type: response.request().resourceType(),
      // Bare navn og domene, aldri verdien.
      setCookies: headers
        .filter((h) => h.name.toLowerCase() === 'set-cookie')
        .map((h) => `${h.value.split('=')[0]} ${(/domain=([^;]+)/i.exec(h.value) ?? [])[1] ?? '(vertsbundet)'}`),
      headers: {
        contentType: pick('content-type'),
        acceptRanges: pick('accept-ranges'),
        contentRange: pick('content-range'),
        corp: pick('cross-origin-resource-policy'),
        acao: pick('access-control-allow-origin'),
        xFrameOptions: pick('x-frame-options'),
        frameAncestors: headers
          .filter((h) => h.name.toLowerCase() === 'content-security-policy' && /frame-ancestors/.test(h.value))
          .map((h) => h.value)
          .join(' | ') || undefined,
      },
    })
  })
  page.on('requestfailed', (request) => {
    log.failed.push({ url: request.url().slice(0, 160), error: request.failure()?.errorText })
  })
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') log.console.push(message.text().slice(0, 300))
  })
  return log
}

/** Vertene som er kontaktet, med antall, fra og med indeks `from`. */
function hostsSince(log, from = 0) {
  const counts = {}
  for (const { url, host } of log.requests.slice(from)) {
    if (isLocal(url)) continue
    counts[host] = (counts[host] ?? 0) + 1
  }
  return counts
}

/** Om delingstokenet har nådd noen utenfor de lokale serverne, i adresse eller hoder. */
async function tokenLeaks(log) {
  const leaks = []
  for (const { url, request } of log.requests) {
    if (isLocal(url)) continue
    const headers = await request.allHeaders().catch(() => ({}))
    if (url.includes(TOKEN) || Object.values(headers).some((v) => String(v).includes(TOKEN))) leaks.push(url.slice(0, 120))
  }
  return leaks
}

/** Avsenderen (Referer) som ble sendt med forespørselen etter Drives forhåndsvisning. */
async function refererFor(log, pattern) {
  const entry = log.requests.find((r) => pattern.test(r.url) && r.type === 'document')
  if (!entry) return { found: false }
  const headers = await entry.request.allHeaders().catch(() => ({}))
  return { found: true, referer: headers.referer ?? null }
}

/** Det første video-elementet i en ramme, med rammens vert. */
async function videoState(page) {
  for (const frame of page.frames()) {
    if (frame.isDetached()) continue
    const state = await frame
      .evaluate(() => {
        const v = document.querySelector('video')
        return v
          ? { t: v.currentTime, paused: v.paused, muted: v.muted, duration: v.duration, ended: v.ended, readyState: v.readyState }
          : null
      })
      .catch(() => null)
    if (state) return { frameHost: hostOf(frame.url()), ...state }
  }
  return null
}

/**
 * Hvor stor Drives indre spillerramme er i forhold til Drive-rammen Slaids lager.
 * Er den indre større, klippes bildet og kontrollene av.
 */
async function playerGeometry(page) {
  const drive = page.frames().find((f) => !f.isDetached() && /drive\.google\.com\/file\/d\/.+\/preview/.test(f.url()))
  if (!drive) return null
  return drive
    .evaluate(() => {
      // Den største rammen er spilleren; Drive har også en liten skjult ramme utenfor skjermen.
      const inner = [...document.querySelectorAll('iframe')]
        .map((f) => f.getBoundingClientRect())
        .sort((a, b) => b.width * b.height - a.width * a.height)[0]
      return {
        driveFrame: [innerWidth, innerHeight],
        innerPlayer: inner ? [Math.round(inner.width), Math.round(inner.height)] : null,
        clipped: inner ? inner.width > innerWidth + 1 || inner.height > innerHeight + 1 : null,
      }
    })
    .catch(() => null)
}

async function waitFor(check, timeout = 15000, interval = 250) {
  const end = Date.now() + timeout
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > end) return null
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Drives forhåndsvisningsramme, når den har vist enten en spiller eller en feilside. */
async function drivePreviewFrame(page, timeout = 20000) {
  return waitFor(async () => {
    const frame = page.frames().find((f) => !f.isDetached() && /drive\.google\.com\/file\/d\/.+\/preview/.test(f.url()))
    if (!frame) return null
    const ready = await frame
      .evaluate(() => {
        const text = document.body?.innerText ?? ''
        return document.querySelector('[aria-label^="Play"]') || /Sorry|unable to open|access|tilgang/i.test(text) ? text.slice(0, 400) : null
      })
      .catch(() => null)
    return ready !== null ? { frame, text: ready } : null
  }, timeout)
}

/** Sonens midtpunkt på siden. */
async function zoneCenter(page) {
  const box = await page.locator('#zone').boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}

async function shot(page, name) {
  try {
    mkdirSync(SCREENSHOT_DIR, { recursive: true })
    const path = join(SCREENSHOT_DIR, name)
    await page.screenshot({ path })
    return path
  } catch (error) {
    return `ikke lagret: ${error.message}`
  }
}

/**
 * Spiller av med et klikk (eller trykk) midt i sonen, og venter på at tiden går.
 *
 * Drives avspillingsknapp står i HTML-en før spillerens skript er klare, og et
 * klikk i den første tiden kan bli borte. Da prøves det igjen, høyst tre ganger,
 * og antallet klikk rapporteres – en seer opplever det samme som et klikk som
 * ikke virker første gang.
 */
async function clickPlay(page, { tap = false } = {}) {
  const { x, y } = await zoneCenter(page)
  const startedAt = Date.now()
  let clicks = 0
  let started = null
  // Et nytt klikk bare når det forrige ikke ga noen reaksjon; ellers kunne det pause.
  while (!started && clicks < 3) {
    clicks += 1
    if (tap) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    started = await waitFor(async () => {
      const state = await videoState(page)
      return state && (!state.paused || state.readyState > 0) ? state : null
    }, 7000)
  }
  const playing = started
    ? await waitFor(async () => {
        const state = await videoState(page)
        return state && !state.paused && state.t > 1 ? state : null
      }, 20000)
    : null
  return {
    playing: Boolean(playing),
    clicks,
    msToPlaying: playing ? Date.now() - startedAt : null,
    state: playing ?? (await videoState(page)),
  }
}

/* ------------------------------------------------------------------ *
 * Prøvene
 * ------------------------------------------------------------------ */

const appUrl = (params, path = `/s/${TOKEN}`) => `${APP}${path}?${new URLSearchParams(params)}`

/** Last Drives spiller i en side, spill av, og mål. */
async function previewScenario(context, params, { path, screenshots = {}, tap = false, keepPage = false } = {}) {
  const page = await context.newPage()
  const log = recordTraffic(page)
  await page.goto(appUrl(params, path))
  const preview = await drivePreviewFrame(page)
  const before = { hosts: hostsSince(log), requestCount: log.requests.length }
  const result = {
    previewLoaded: Boolean(preview),
    previewText: preview?.text.slice(0, 200) ?? null,
    previewResponse: log.responses.find((r) => /\/preview/.test(r.url) && r.type === 'document') ?? null,
    referer: await refererFor(log, /drive\.google\.com\/file\/d\/.+\/preview/),
    hostsBeforePlay: before.hosts,
  }
  if (preview && !/Sorry|unable/i.test(preview.text)) {
    await sleep(2000)
    const play = await clickPlay(page, { tap })
    result.playing = play.playing
    result.clicksNeeded = play.clicks
    result.msToPlaying = play.msToPlaying
    result.videoAfterPlay = play.state
    result.hostsAfterPlay = hostsSince(log, before.requestCount)
    result.geometry = await playerGeometry(page)
    if (screenshots.playing) {
      const { x, y } = await zoneCenter(page)
      await page.mouse.move(x, y + 20)
      await sleep(400)
      result.screenshotPlaying = await shot(page, screenshots.playing)
    }
  }
  result.tokenLeaks = await tokenLeaks(log)
  result.setCookies = [...new Set(log.responses.flatMap((r) => r.setCookies.map((c) => `${c} (fra ${r.host})`)))]
  result.storedCookies = (await context.cookies()).map((c) => `${c.name}@${c.domain}${c.partitionKey ? ' (partisjonert)' : ''}`)
  result.iframeEvents = await page.evaluate(() => window.probe?.events ?? []).catch(() => [])
  result.failedRequests = log.failed.slice(0, 10)
  result.consoleErrors = log.console.filter((t) => /Refused|blocked|CSP|Content Security/i.test(t)).slice(0, 5)
  // Bildet «før avspilling» tas i en egen side: etter et skjermbilde i headless
  // Chromium nådde ikke det neste museklikket Drives spiller (prøvd flere ganger;
  // en svakhet i testoppsettet, ikke i Drive).
  if (screenshots.before) {
    const still = await context.newPage()
    await still.goto(appUrl(params, path))
    await drivePreviewFrame(still)
    await sleep(1500)
    result.screenshotBefore = await shot(still, screenshots.before)
    await still.close()
  }
  if (keepPage) return { result, page, log }
  await page.close()
  return { result }
}

/**
 * Drives egne kontroller, styrt slik en seer gjør det: musa over spilleren og
 * et klikk på knappens plass på skjermen. (Tastatursnarveiene virket ikke i
 * headless-prøven, og et klikk via elementet traff ikke alltid den synlige
 * knappen; derfor koordinater, som en ekte mus.)
 */
async function controlsScenario(page) {
  const preview = await drivePreviewFrame(page)
  const frame = preview.frame
  const zone = (await zoneCenter(page)).box
  const result = {}
  const reveal = async () => {
    await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2 + 30)
    await page.mouse.move(zone.x + zone.width / 2 + 5, zone.y + zone.height / 2 + 35)
    await sleep(400)
  }
  const visibleControls = () =>
    frame.evaluate(() =>
      [...document.querySelectorAll('button[aria-label], input[aria-label], [role="button"][aria-label]')]
        .map((e) => ({ label: e.getAttribute('aria-label'), rect: e.getBoundingClientRect().toJSON() }))
        .filter((e) => e.rect.width > 0 && e.rect.height > 0),
    )
  await reveal()
  const controls = await visibleControls()
  result.visibleLabels = [...new Set(controls.map((c) => c.label))]
  const press = async (prefix, label, { at = 0.5 } = {}) => {
    await reveal()
    const target = (await visibleControls()).find((c) => c.label.startsWith(prefix))
    if (!target) return { label, clicked: false, error: 'ikke synlig' }
    const before = await videoState(page)
    await page.mouse.click(zone.x + target.rect.x + target.rect.width * at, zone.y + target.rect.y + target.rect.height / 2)
    await sleep(1200)
    return { label, clicked: true, before, after: await videoState(page) }
  }
  result.forward10 = await press('Fast forward', 'Spol 10 s frem')
  result.seekSlider75 = await press('Seek slider', 'Klikk på 75 % av tidslinjen', { at: 0.75 })
  result.mute = await press('Mute', 'Lyd av')
  result.unmute = await press('Unmute', 'Lyd på')
  result.pause = await press('Pause', 'Pause')
  result.play = await press('Play', 'Spill av igjen')
  const fullscreen = await press('Full screen', 'Fullskjerm')
  result.fullscreen = {
    ...fullscreen,
    driveFrameFullscreen: await frame.evaluate(() => document.fullscreenElement?.tagName ?? null).catch(() => null),
    appFullscreenElement: await page.evaluate(() => document.fullscreenElement?.tagName ?? null),
  }
  await page.evaluate(() => document.exitFullscreen?.().catch(() => {}))
  await frame.evaluate(() => document.exitFullscreen?.().catch(() => {})).catch(() => {})
  await sleep(500)
  return result
}

/** Skjult fane, fjerning av rammen og ny montering. */
async function lifecycleScenario(context, page, log) {
  const result = {}
  const playing = await videoState(page)
  if (!playing || playing.paused) await clickPlay(page)
  // Skjult fane: en annen fane foran.
  const other = await context.newPage()
  await other.goto('about:blank')
  await other.bringToFront()
  await sleep(300)
  const hiddenBefore = await videoState(page)
  const visibility = await page.evaluate(() => document.visibilityState)
  await sleep(4000)
  const hiddenAfter = await videoState(page)
  result.hiddenTab = {
    visibilityState: visibility,
    before: hiddenBefore,
    after: hiddenAfter,
    keptPlaying: Boolean(hiddenAfter && !hiddenAfter.paused && hiddenAfter.t > (hiddenBefore?.t ?? 0) + 2),
    // Headless Chromium lar ofte siden være «visible» selv bak en annen fane; da sier målingen ingenting.
    valid: visibility === 'hidden',
  }
  await page.bringToFront()
  await other.close()
  // Sliden forlates: rammen fjernes.
  const beforeUnmount = await videoState(page)
  await page.evaluate(() => window.probe.unmount())
  const requestsAtUnmount = log.requests.length
  await sleep(4000)
  result.unmount = {
    before: beforeUnmount,
    framesLeft: page.frames().filter((f) => !f.isDetached() && /google/.test(f.url())).map((f) => hostOf(f.url())),
    videoAfter: await videoState(page),
    requestsAfterUnmount: hostsSince(log, requestsAtUnmount),
  }
  // Tilbake til sliden: ny ramme.
  await page.evaluate(() => window.probe.mount())
  const preview = await drivePreviewFrame(page)
  await sleep(3000)
  result.remount = {
    previewLoaded: Boolean(preview),
    video: await videoState(page),
    note: 'Ny ramme: Drive viser forhåndsbildet igjen og starter ikke av seg selv; posisjonen er glemt.',
  }
  return result
}

/** Udokumenterte parametre: starter den selv, og hvor starter den? */
async function paramScenario(browser) {
  const variants = ['ingen', 'autoplay-query', 't-query', 't-hash', 'start-query', 'mute-query']
  const results = {}
  for (const variant of variants) {
    const context = await browser.newContext({ viewport: { width: 900, height: 500 } })
    const page = await context.newPage()
    const params = { mode: 'preview', id: VIDEO_ID, rp: 'no-referrer' }
    if (variant !== 'ingen') params.param = variant
    await page.goto(appUrl(params))
    const preview = await drivePreviewFrame(page)
    await sleep(5000)
    const withoutClick = await videoState(page)
    const play = preview ? await clickPlay(page) : { playing: false, clicks: 0, state: null }
    results[variant] = {
      previewUrl: (await page.evaluate(() => window.probe.events.find((e) => e.type === 'mount')?.detail)) ?? null,
      startedWithoutClick: Boolean(withoutClick && !withoutClick.paused),
      videoWithoutClick: withoutClick,
      clicksNeeded: play.clicks,
      afterClick: play.state,
    }
    await context.close()
  }
  return results
}

/** Et vanlig <video> mot Drives nedlastingsadresser. */
async function directScenario(browser) {
  const results = {}
  for (const src of ['usercontent-view', 'uc-view', 'uc-download', 'api-nokey']) {
    for (const co of ['none', 'anonymous']) {
      const context = await browser.newContext({ viewport: { width: 700, height: 500 } })
      const page = await context.newPage()
      const log = recordTraffic(page)
      await page.goto(`${APP}/direct.html?${new URLSearchParams({ id: VIDEO_ID, src, co })}`)
      const settled = await waitFor(
        () => page.evaluate(() => window.probe.events.find((e) => e.type === 'loadedmetadata' || e.type === 'error') ?? null),
        15000,
      )
      const entry = { settled: settled?.type ?? 'tidsavbrudd', detail: settled?.detail ?? null }
      if (settled?.type === 'loadedmetadata') {
        const before = log.responses.length
        entry.play = await page.evaluate(async () => {
          const v = window.probe.video
          v.muted = true
          try {
            await v.play()
          } catch (error) {
            return `avvist: ${error.name}`
          }
          await new Promise((r) => setTimeout(r, 1500))
          v.currentTime = 60
          await new Promise((r) => {
            v.addEventListener('seeked', r, { once: true })
            setTimeout(r, 8000)
          })
          await new Promise((r) => setTimeout(r, 1000))
          return { t: v.currentTime, paused: v.paused, duration: v.duration, size: `${v.videoWidth}x${v.videoHeight}` }
        })
        entry.mediaResponsesAfterSeek = log.responses
          .slice(before)
          .filter((r) => r.type === 'media')
          .map((r) => ({ status: r.status, contentRange: r.headers.contentRange }))
      }
      entry.mediaResponses = log.responses
        .filter((r) => r.type === 'media' || /googleapis|usercontent|\/uc\?/.test(r.url))
        .slice(0, 4)
        .map((r) => ({ host: r.host, status: r.status, ...r.headers }))
      entry.failed = log.failed.slice(0, 4)
      entry.console = log.console.slice(0, 3)
      results[`${src}|crossorigin=${co}`] = entry
      await context.close()
    }
  }
  return results
}

/** Drive API v3 uten nøkkel, fra appens origin. */
async function apiScenario(browser) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(`${APP}/app?mode=none`)
  const result = await page.evaluate(async (id) => {
    const fetchJson = async (url) => {
      try {
        const response = await fetch(url)
        const text = await response.text()
        let message = text.slice(0, 200)
        try {
          message = JSON.parse(text).error?.message ?? message
        } catch {
          // ikke JSON
        }
        return { status: response.status, message }
      } catch (error) {
        return { status: null, message: String(error) }
      }
    }
    return {
      metadata: await fetchJson(`https://www.googleapis.com/drive/v3/files/${id}?fields=id,name,mimeType,size`),
      media: await fetchJson(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`),
    }
  }, VIDEO_ID)
  await context.close()
  return result
}

/**
 * Hvorfor <video> ikke får filen: de samme adressene hentet utenfor
 * nettleseren, uten og med hodene en nettleser sender for et video-element på
 * et annet nettsted (`Sec-Fetch-Site: cross-site`). Hodene er nøyaktig de
 * Chromium selv sendte i directVideo; ingenting forkledes som Google.
 * Pluss hodene som avgjør om sidene kan rammes inn.
 */
async function headerScenario() {
  const api = await request.newContext()
  const crossSiteVideo = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'video' }
  const pick = (response) => {
    const h = response.headers()
    return {
      status: response.status(),
      contentType: h['content-type'],
      contentRange: h['content-range'],
      acceptRanges: h['accept-ranges'],
      acao: h['access-control-allow-origin'],
      corp: h['cross-origin-resource-policy'],
      xFrameOptions: h['x-frame-options'],
      frameAncestors: /frame-ancestors[^;,]*/.exec(h['content-security-policy'] ?? '')?.[0],
    }
  }
  const media = `https://drive.usercontent.google.com/download?id=${VIDEO_ID}&export=view`
  const result = {
    usercontentNoFetchMetadata: pick(await api.get(media, { headers: { Range: 'bytes=0-99' } })),
    usercontentRangeMiddle: pick(await api.get(media, { headers: { Range: 'bytes=1000000-1000099' } })),
    usercontentCrossSiteVideo: pick(await api.get(media, { headers: { Range: 'bytes=0-', ...crossSiteVideo } })),
    ucViewRedirect: pick(await api.get(`https://drive.google.com/uc?export=view&id=${VIDEO_ID}`, { maxRedirects: 0 })),
    preview: pick(await api.get(`https://drive.google.com/file/d/${VIDEO_ID}/preview`)),
    view: pick(await api.get(`https://drive.google.com/file/d/${VIDEO_ID}/view`)),
    missingPreview: pick(await api.get(`https://drive.google.com/file/d/${MISSING_ID}/preview`)),
    missingUsercontent: pick(await api.get(`https://drive.usercontent.google.com/download?id=${MISSING_ID}&export=view`, { maxRedirects: 0 })),
  }
  await api.dispose()
  return result
}

/** Kontroll: blokkerer profilen faktisk tredjeparts informasjonskapsler? */
async function thirdPartyCookieControl(context) {
  const page = await context.newPage()
  await page.goto(`${APP}/cookie-control`)
  await sleep(1500)
  const stored = (await context.cookies(PLAYER)).some((c) => c.name === 'probe3pc')
  await page.close()
  return { thirdPartyCookieStored: stored }
}

/** En profil der «Blokker tredjeparts informasjonskapsler» er slått på (Chromes egen innstilling). */
async function blockingContext(options) {
  const dir = mkdtempSync(join(tmpdir(), 'drive-3pc-'))
  mkdirSync(join(dir, 'Default'))
  // cookie_controls_mode 1 = «Blokker tredjeparts informasjonskapsler» i chrome://settings/cookies.
  writeFileSync(join(dir, 'Default', 'Preferences'), JSON.stringify({ profile: { cookie_controls_mode: 1 } }))
  return chromium.launchPersistentContext(dir, { ...LAUNCH, ...options })
}

/* ------------------------------------------------------------------ *
 * Kjøring
 * ------------------------------------------------------------------ */

async function main() {
  const servers = await startServers()
  if (process.argv.includes('--serve')) {
    out(`Appen:  ${APP}/s/${TOKEN}?mode=preview&id=${VIDEO_ID}`)
    out(`Verten: ${APP}/s/${TOKEN}?mode=host&id=${VIDEO_ID}`)
    out(`Video:  ${APP}/direct.html?src=usercontent-view&co=anonymous&id=${VIDEO_ID}`)
    out('Ctrl+C avslutter.')
    return
  }

  const browser = await chromium.launch(LAUNCH)
  const desktop = { viewport: { width: 900, height: 500 }, deviceScaleFactor: 2 }
  const results = {
    generatedAt: new Date().toISOString(),
    environment: {
      browser: `Chromium ${browser.version()} (Playwright, headless, ren profil uten Google-innlogging)`,
      node: process.version,
      network: 'Skymiljø (datasenter) via utgående proxy',
    },
    testFile: { id: VIDEO_ID, note: 'Offentlig mp4 (3,25 MB) som tilhører noen andre' },
    hostCsp: servers.csp,
  }
  // ONLY=navn1,navn2 kjører bare de navngitte prøvene.
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null
  const step = async (name, run) => {
    if (only && !only.includes(name)) return
    out(`… ${name}`)
    try {
      results[name] = await run()
    } catch (error) {
      results[name] = { failed: error.message.split('\n')[0] }
    }
  }

  await step('codecs', async () => {
    const page = await browser.newPage()
    const codecs = await page.evaluate(() => {
      const v = document.createElement('video')
      return {
        'video/mp4; codecs="avc1.42E01E, mp4a.40.2"': v.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'),
        'video/webm; codecs="vp9, opus"': v.canPlayType('video/webm; codecs="vp9, opus"'),
        'video/mp4; codecs="hvc1"': v.canPlayType('video/mp4; codecs="hvc1"'),
      }
    })
    await page.close()
    return codecs
  })

  await step('placeholderOnly', async () => {
    const page = await browser.newPage()
    const log = recordTraffic(page)
    await page.goto(appUrl({ mode: 'none', id: VIDEO_ID }))
    await sleep(1500)
    await page.close()
    return { externalHosts: hostsSince(log) }
  })

  await step('previewNoReferrer', async () => {
    const context = await browser.newContext(desktop)
    const { result, page, log } = await previewScenario(
      context,
      { mode: 'preview', id: VIDEO_ID, rp: 'no-referrer' },
      { screenshots: { before: '01-drive-spiller-for-avspilling.png', playing: '02-drive-spiller-med-kontroller.png' }, keepPage: true },
    )
    if (result.playing) result.controls = await controlsScenario(page)
    result.lifecycle = await lifecycleScenario(context, page, log)
    await context.close()
    return result
  })

  await step('previewStrictOriginWhenCrossOrigin', async () => {
    const context = await browser.newContext(desktop)
    const { result } = await previewScenario(context, { mode: 'preview', id: VIDEO_ID, rp: 'strict-origin-when-cross-origin' })
    await context.close()
    return result
  })

  await step('previewSandboxed', async () => {
    const context = await browser.newContext(desktop)
    const { result } = await previewScenario(context, { mode: 'preview', id: VIDEO_ID, rp: 'no-referrer', sandbox: '1' })
    await context.close()
    return result
  })

  await step('previewBogusResourceKey', async () => {
    const context = await browser.newContext(desktop)
    const { result } = await previewScenario(context, { mode: 'preview', id: VIDEO_ID, rp: 'no-referrer', rk: BOGUS_RESOURCE_KEY })
    await context.close()
    return result
  })

  await step('hostWithDriveCsp', async () => {
    const context = await browser.newContext(desktop)
    const { result } = await previewScenario(context, { mode: 'host', id: VIDEO_ID, csp: 'drive', player: PLAYER })
    await context.close()
    return result
  })

  await step('hostWithTodaysCsp', async () => {
    const context = await browser.newContext(desktop)
    const page = await context.newPage()
    const log = recordTraffic(page)
    await page.goto(appUrl({ mode: 'host', id: VIDEO_ID, csp: 'dagens', player: PLAYER }))
    await sleep(5000)
    const result = {
      driveContacted: log.requests.some((r) => r.host === 'drive.google.com'),
      externalHosts: hostsSince(log),
      consoleErrors: log.console.filter((t) => /Content Security|frame-src|Refused/i.test(t)).slice(0, 3),
      screenshot: await shot(page, '08-vert-med-dagens-csp-blokkerer-drive.png'),
    }
    await context.close()
    return result
  })

  await step('thirdPartyCookiesDefaultProfile', async () => {
    const context = await browser.newContext(desktop)
    const control = await thirdPartyCookieControl(context)
    await context.close()
    return control
  })

  await step('thirdPartyCookiesBlocked', async () => {
    const context = await blockingContext(desktop)
    const control = await thirdPartyCookieControl(context)
    const { result } = await previewScenario(context, { mode: 'preview', id: VIDEO_ID, rp: 'no-referrer' })
    await context.close()
    return { control, ...result }
  })

  await step('missingFile', async () => {
    const context = await browser.newContext(desktop)
    const { result } = await previewScenario(
      context,
      { mode: 'preview', id: MISSING_ID, rp: 'no-referrer' },
      { screenshots: { before: '03-fil-finnes-ikke.png' } },
    )
    await context.close()
    return result
  })

  await step('smallZone', async () => {
    const context = await browser.newContext(desktop)
    const { result } = await previewScenario(
      context,
      { mode: 'preview', id: VIDEO_ID, rp: 'no-referrer', w: '240', h: '135' },
      { screenshots: { playing: '07-liten-sone-240x135.png' } },
    )
    await context.close()
    return result
  })

  await step('mobile', async () => {
    const pixel = devices['Pixel 7']
    const iphone = devices['iPhone 14']
    const cases = {
      'Pixel 7 stående': { options: pixel, file: '04-mobil-pixel7-staende.png' },
      'Pixel 7 liggende': {
        options: { ...pixel, viewport: { width: pixel.viewport.height, height: pixel.viewport.width } },
        file: '05-mobil-pixel7-liggende.png',
      },
      // Bare størrelse, skjermtetthet og berøring: ikke Safaris brukeragent, for dette er fortsatt Chromium.
      'iPhone 14-størrelse (Chromium)': {
        options: { viewport: iphone.viewport, deviceScaleFactor: iphone.deviceScaleFactor, isMobile: true, hasTouch: true },
        file: '06-iphone-storrelse-chromium.png',
      },
    }
    const output = {}
    for (const [name, { options, file }] of Object.entries(cases)) {
      const context = await browser.newContext(options)
      // Den største 16:9-flaten som får plass på skjermen, som en videoslide.
      const width = Math.min(options.viewport.width, Math.floor((options.viewport.height * 16) / 9))
      const height = Math.round((width * 9) / 16)
      const { result } = await previewScenario(
        context,
        { mode: 'preview', id: VIDEO_ID, rp: 'no-referrer', w: String(width), h: String(height) },
        { screenshots: { playing: file }, tap: true },
      )
      output[name] = { viewport: options.viewport, userAgent: options.userAgent ?? 'Chromiums egen', ...result }
      await context.close()
    }
    return output
  })

  await step('undocumentedParams', () => paramScenario(browser))
  await step('directVideo', () => directScenario(browser))
  await step('driveApiWithoutKey', () => apiScenario(browser))
  await step('headers', () => headerScenario())

  await browser.close()
  await servers.close()
  const file = join(HERE, 'results.json')
  // Med ONLY flettes de nye prøvene inn i de forrige resultatene.
  let previous = {}
  if (only) {
    try {
      previous = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      previous = {}
    }
  }
  writeFileSync(file, `${JSON.stringify({ ...previous, ...results }, null, 2)}\n`)
  out(`Ferdig: ${file}`)
}

main().catch((error) => {
  process.stderr.write(`${error.stack}\n`)
  process.exit(1)
})
