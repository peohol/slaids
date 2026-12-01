/**
 * PROTOTYPE – nettlesersonde for bilder fra Google Drive (IMPLEMENTATION_PLAN.md § 26.1, etappe 2).
 *
 * Starter Chromium (Playwright) med en ren profil – ikke innlogget i Google –
 * og en lokal side på http://127.0.0.1 (annen opprinnelse enn Google). Måler:
 *
 *  A. `<img>` og `fetch` per adressevariant, med og uten `crossorigin` og
 *     `no-referrer`, også på en side med `Referrer-Policy: no-referrer` (som /s/);
 *  B. det samme med tredjeparts informasjonskapsler blokkert
 *     (`--test-third-party-cookie-phaseout`), kontrollert med en Drive-ramme;
 *  C. hvilke verter en CSP må tillate (img-src/connect-src), med omdirigeringer;
 *  D. mobil-emulering (bare brukeragent og skjerm; fortsatt Chromium);
 *  E. PNG-transparens etter hver adresse;
 *  F. hurtigbuffer og antall forespørsler for samme bilde i scene + filmstripe;
 *  G. PDF-rasterisering slik appen gjør den (html-to-image + jsPDF);
 *  H. skjermbilder for eieren.
 *
 *   NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeBrowser.mjs [skjermbildemappe]
 *
 * Skjermbildemappen er valgfri (standard: `<tmp>/slaids-drive-bilder`, utenfor
 * repoet). Resultatet skrives til results/browser.json.
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, devices } from 'playwright'
import { FILES } from './endpoints.mjs'
import { startServer } from './serve.mjs'

const here = dirname(fileURLToPath(import.meta.url))
// Skjermbilder holdes utenfor repoet: standard er en mappe under systemets tmp.
const shotDir = process.argv[2] ?? join(tmpdir(), 'slaids-drive-bilder')
mkdirSync(shotDir, { recursive: true })
const log = (line) => process.stdout.write(`${line}\n`)

const byKey = Object.fromEntries(FILES.map((f) => [f.key, f]))
const JPEG = byKey.jpeg.id
const PNG = byKey.png.id
const VIDEO = byKey.video.id
const MISSING = byKey.missing.id

/** Playwrights egen Chromium, eller en forhåndsinstallert (CHROMIUM_PATH eller skymiljøets /opt/pw-browsers/chromium). */
const fallbackChromium = process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium'
const executablePath = existsSync(fallbackChromium) ? fallbackChromium : undefined

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } : undefined

/**
 * Slik blokkeres tredjeparts informasjonskapsler: profilinnstillingen bak
 * «Blokker tredjeparts informasjonskapsler» i Chromes innstillinger
 * (`profile.cookie_controls_mode = 1`), skrevet i en ny, tom profil før start.
 * Bryteren `--test-third-party-cookie-phaseout` ble også prøvd, men hadde ingen
 * målbar virkning i denne Chromium-versjonen (rammen kunne fortsatt skrive en
 * informasjonskapsel), så den brukes ikke.
 */
const BLOCK_3PC_PREFERENCE = { profile: { cookie_controls_mode: 1, block_third_party_cookies: true } }

async function launchWithThirdPartyCookiesBlocked() {
  const userDataDir = mkdtempSync(join(tmpdir(), 'slaids-drive-3pc-'))
  mkdirSync(join(userDataDir, 'Default'), { recursive: true })
  writeFileSync(join(userDataDir, 'Default', 'Preferences'), JSON.stringify(BLOCK_3PC_PREFERENCE))
  const context = await chromium.launchPersistentContext(userDataDir, { proxy, executablePath })
  return { context, cleanup: () => rmSync(userDataDir, { recursive: true, force: true }) }
}

async function openBlank(context, origin, query = '') {
  const page = await context.newPage()
  await page.goto(`${origin}/blank.html${query}`)
  await page.waitForFunction(() => window.protoReady === true)
  return page
}

/**
 * Virker blokkeringen av tredjeparts informasjonskapsler? En Drive-ramme
 * (tredjepart for 127.0.0.1) prøver å skrive en informasjonskapsel med
 * `SameSite=None; Secure` og leser den tilbake. Google setter selv ingen
 * informasjonskapsler for en anonym bruker her, så dette er kontrollen på at
 * bryteren faktisk har virkning.
 */
async function thirdPartyCookieCheck(context, origin) {
  const page = await openBlank(context, origin)
  await page.evaluate((id) => {
    const frame = document.createElement('iframe')
    frame.src = `https://drive.google.com/file/d/${id}/preview`
    frame.width = '400'
    frame.height = '300'
    document.body.append(frame)
  }, JPEG)
  await page.waitForTimeout(5000)
  const frame = page.frames().find((f) => f.url().startsWith('https://drive.google.com/'))
  const inFrame = frame
    ? await frame.evaluate(async () => {
        document.cookie = 'slaids_probe=1; SameSite=None; Secure; Path=/'
        return { cookieWritable: document.cookie.includes('slaids_probe=1'), hasStorageAccess: await document.hasStorageAccess() }
      })
    : { error: 'Drive-rammen lastet ikke' }
  const cookies = await context.cookies()
  await page.close()
  return { ...inFrame, googleCookiesInJar: [...new Set(cookies.map((c) => `${c.domain}:${c.name}`))] }
}

async function matrix(page, ids) {
  const out = {}
  for (const [key, id] of Object.entries(ids)) out[key] = await page.evaluate((fileId) => window.proto.runMatrix(fileId), id)
  return out
}

function summarizeMatrix(label, result) {
  for (const [file, rows] of Object.entries(result)) {
    for (const row of rows) {
      const modes = Object.entries(row.img)
        .map(([mode, r]) => `${mode}:${r.loaded ? `${r.width}x${r.height}${r.canvas === 'lesbart' ? '' : '(tainted)'}` : 'FEIL'}`)
        .join(' | ')
      log(`  [${label}] ${file} ${row.name.padEnd(18)} ${modes} | fetch:${row.fetch.decoded ? `${row.fetch.decoded.width}x${row.fetch.decoded.height}` : row.fetch.error ?? row.fetch.contentType}`)
    }
  }
}

async function cspProbe(context, origin) {
  const lh3 = 'https://lh3.googleusercontent.com'
  const drive = 'https://drive.google.com'
  const usercontent = 'https://drive.usercontent.google.com'
  const policies = {
    'bare lh3': [lh3],
    'lh3 + drive': [lh3, drive],
    'lh3 + drive + usercontent': [lh3, drive, usercontent],
    'bare usercontent': [usercontent],
  }
  const urls = {
    'lh3-w1600': `${lh3}/d/${JPEG}=w1600`,
    'thumbnail-w1600': `${drive}/thumbnail?id=${JPEG}&sz=w1600`,
    'uc-export-view': `${drive}/uc?export=view&id=${JPEG}`,
    'usercontent-view': `${usercontent}/download?id=${JPEG}&export=view`,
  }
  const out = {}
  for (const [name, hosts] of Object.entries(policies)) {
    const csp = `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${hosts.join(' ')}; connect-src 'self' ${hosts.join(' ')}`
    const page = await openBlank(context, origin, `?csp=${encodeURIComponent(csp)}`)
    const rows = {}
    for (const [label, url] of Object.entries(urls)) {
      rows[label] = await page.evaluate(async (u) => {
        const before = window.cspViolations.length
        // Vanlig <img> (uten crossorigin), så CSP-en er det eneste som kan stoppe adresser som ellers vises.
        const img = await window.proto.testImg(u, { timeoutMs: 15000 })
        const fetched = await window.proto.testFetch(u)
        await new Promise((r) => setTimeout(r, 200))
        return { img: img.loaded, fetch: Boolean(fetched.decoded), violations: window.cspViolations.slice(before) }
      }, url)
    }
    out[name] = { csp, rows }
    log(`  [CSP ${name}] ${Object.entries(rows).map(([k, v]) => `${k}: img ${v.img ? 'ok' : 'blokkert'}, fetch ${v.fetch ? 'ok' : 'blokkert'}`).join(' ; ')}`)
    await page.close()
  }
  return out
}

/** Samme bilde i scene og filmstripe: hvor mange nettverksforespørsler, og fra hurtigbuffer ved ny visning? */
async function cacheProbe(context, origin) {
  const page = await openBlank(context, origin)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  const events = []
  cdp.on('Network.requestWillBeSent', (e) => events.push({ kind: 'request', url: e.request.url, id: e.requestId }))
  cdp.on('Network.responseReceived', (e) =>
    events.push({ kind: 'response', url: e.response.url, status: e.response.status, fromDiskCache: e.response.fromDiskCache, id: e.requestId }),
  )
  cdp.on('Network.requestServedFromCache', (e) => events.push({ kind: 'memory-or-cache', id: e.requestId }))
  const urls = {
    'lh3-w1600 (scene)': `https://lh3.googleusercontent.com/d/${JPEG}=w1600`,
    'lh3-w400 (filmstripe)': `https://lh3.googleusercontent.com/d/${JPEG}=w400`,
    'usercontent-view': `https://drive.usercontent.google.com/download?id=${JPEG}&export=view`,
  }
  const place = (list) =>
    page.evaluate(async (all) => {
      const stage = document.getElementById('stage')
      stage.replaceChildren()
      const loads = []
      for (const u of all) {
        for (let i = 0; i < 10; i += 1) {
          const img = new Image()
          img.crossOrigin = 'anonymous'
          img.src = u
          img.width = 40
          stage.append(img)
          loads.push(new Promise((r) => { img.onload = r; img.onerror = r }))
        }
      }
      await Promise.all(loads)
    }, list)
  const count = (from) => {
    const slice = events.slice(from)
    const out = {}
    for (const [label, url] of Object.entries(urls)) {
      const network = slice.filter((e) => e.kind === 'response' && e.url === url)
      out[label] = {
        imgElements: 10,
        networkResponses: network.length,
        statuses: network.map((e) => e.status),
        fromDiskCache: network.filter((e) => e.fromDiskCache).length,
      }
    }
    return out
  }
  await place(Object.values(urls))
  await page.waitForTimeout(500)
  const firstView = count(0)
  const mark = events.length
  // Ny navigering til siden (som å åpne presentasjonen igjen), ikke «last inn på nytt».
  await page.goto(`${origin}/blank.html`)
  await page.waitForFunction(() => window.protoReady === true)
  await place(Object.values(urls))
  await page.waitForTimeout(500)
  const afterReload = count(mark)
  await page.close()
  log(`  [hurtigbuffer] første visning ${JSON.stringify(firstView)}`)
  log(`  [hurtigbuffer] etter ny navigering ${JSON.stringify(afterReload)}`)
  return { firstView, afterReload }
}

async function rasterProbe(context, origin) {
  const page = await openBlank(context, origin)
  const cases = {
    'app-vei (fetch → data:) lh3 w1600': { mode: 'app', urls: [`https://lh3.googleusercontent.com/d/${JPEG}=w1600`, `https://lh3.googleusercontent.com/d/${PNG}=w1600`] },
    'app-vei (fetch → data:) usercontent': {
      mode: 'app',
      urls: [`https://drive.usercontent.google.com/download?id=${JPEG}&export=view`, `https://drive.usercontent.google.com/download?id=${PNG}&export=view`],
    },
    'direkte src lh3 w1600': { mode: 'direct', urls: [`https://lh3.googleusercontent.com/d/${JPEG}=w1600`, `https://lh3.googleusercontent.com/d/${PNG}=w1600`] },
    'direkte src thumbnail w1600': {
      mode: 'direct',
      urls: [`https://drive.google.com/thumbnail?id=${JPEG}&sz=w1600`, `https://drive.google.com/thumbnail?id=${PNG}&sz=w1600`],
    },
    'direkte src uc-export-view': { mode: 'direct', urls: [`https://drive.google.com/uc?export=view&id=${JPEG}`, `https://drive.google.com/uc?export=view&id=${PNG}`] },
    'app-vei, ugyldig id': { mode: 'app', urls: [`https://lh3.googleusercontent.com/d/${MISSING}=w1600`] },
    'direkte src, ugyldig id': { mode: 'direct', urls: [`https://lh3.googleusercontent.com/d/${MISSING}=w1600`] },
  }
  const out = {}
  for (const [label, input] of Object.entries(cases)) {
    const result = await page.evaluate(
      (arg) => window.proto.rasterize(document.getElementById('stage'), arg).catch((error) => ({ error: String(error.message ?? error) })),
      input,
    )
    if (label === 'app-vei (fetch → data:) lh3 w1600' && result.png) {
      writeFileSync(join(shotDir, '2-pdf-rasterisering.png'), Buffer.from(result.png.split(',')[1], 'base64'))
      writeFileSync(join(shotDir, '2-pdf-eksport-test.pdf'), Buffer.from(result.pdfDataUrl.split(',')[1], 'base64'))
    }
    delete result.png
    delete result.pdfDataUrl
    out[label] = result
    log(`  [PDF ${label}] ${result.error ? `FEIL: ${result.error}` : `bilder med: ${JSON.stringify(result.imagesPresent)} lesbart: ${result.canvas.readable} pdf: ${result.pdfBytes ?? '-'} B advarsler: ${result.warnings.length}`}`)
  }
  await page.close()
  return out
}

async function screenshots(context, origin) {
  // 1. Beskjæring og utsnitt: samme bilde i soner med ulikt format.
  const page = await openBlank(context, origin)
  await page.setViewportSize({ width: 1100, height: 900 })
  await page.evaluate(
    async ({ jpeg, png }) => {
      const { panel } = window.proto
      document.body.style.padding = '24px'
      document.body.style.background = '#eef0f4'
      const wrap = document.getElementById('out')
      wrap.innerHTML = `<h1 style="font:600 22px system-ui;margin:0 0 4px">Bilde rett fra Google Drive, beskåret som i Slaids</h1>
        <p style="font:14px system-ui;margin:0 0 16px;color:#4a5263">Ingen kopi i Slaids: nettleseren henter bildet fra Google (lh3-adressen, =w1600). Rammen bestemmer formen, utsnittet (focus) hvilken del som vises.</p>`
      const row = document.createElement('div')
      row.className = 'row'
      const lh3 = (id) => `https://lh3.googleusercontent.com/d/${id}=w1600`
      row.append(
        panel({ url: lh3(jpeg), width: 480, height: 270, label: 'Bred sone 16:9 – utsnitt midt' }),
        panel({ url: lh3(jpeg), width: 200, height: 270, focus: { x: 0, y: 0.5 }, label: 'Smal sone – venstre kant' }),
        panel({ url: lh3(jpeg), width: 270, height: 150, focus: { x: 0.5, y: 1 }, label: 'Lav sone – nederst' }),
      )
      const row2 = document.createElement('div')
      row2.className = 'row'
      row2.style.marginTop = '20px'
      row2.append(
        panel({ url: lh3(png), width: 480, height: 160, focus: { x: 0.5, y: 0.5 }, label: 'PNG 3:2 i lav, bred sone – midt' }),
        panel({ url: lh3(png), width: 240, height: 160, label: 'PNG i 3:2-sone – ingen beskjæring' }),
        panel({ url: lh3(png), width: 160, height: 160, focus: { x: 1, y: 0.5 }, label: 'Kvadrat – høyre' }),
      )
      wrap.style.paddingBottom = '12px'
      wrap.append(row, row2)
      await Promise.all([...wrap.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r }))))
    },
    { jpeg: JPEG, png: PNG },
  )
  await page.locator('#out').screenshot({ path: join(shotDir, '1-bildeutsnitt-fra-drive.png') })

  // 3. Feilsituasjoner.
  await page.evaluate(
    async ({ missing, video, jpeg }) => {
      const { panel } = window.proto
      const wrap = document.getElementById('out')
      wrap.innerHTML = `<h1 style="font:600 22px system-ui;margin:0 0 4px">Hva skjer når lenken ikke er et brukbart bilde?</h1>
        <p style="font:14px system-ui;margin:0 0 16px;color:#4a5263">Røde felt: nettleseren fikk ikke et bilde. Feltet med videoen viser at lh3-adressen gir et stillbilde fra en video – nettleseren kan ikke se forskjell.</p>`
      const row = document.createElement('div')
      row.className = 'row'
      row.append(
        panel({ url: `https://lh3.googleusercontent.com/d/${missing}=w1600`, width: 300, height: 200, label: 'Fil som ikke finnes (lh3)' }),
        panel({ url: `https://drive.usercontent.google.com/download?id=${video}&export=view`, width: 300, height: 200, label: 'Videofil via usercontent' }),
        panel({ url: `https://lh3.googleusercontent.com/d/${video}=w1600`, width: 300, height: 200, label: 'Videofil via lh3: stillbilde!' }),
        panel({ url: `https://drive.google.com/file/d/${jpeg}/view?usp=sharing`, width: 300, height: 200, label: 'Delingslenken (/view) som bilde', crossOrigin: null }),
      )
      wrap.append(row)
      await new Promise((r) => setTimeout(r, 6000))
    },
    { missing: MISSING, video: VIDEO, jpeg: JPEG },
  )
  await page.locator('#out').screenshot({ path: join(shotDir, '3-feilsituasjoner.png') })
  await page.close()

  // 4. Selve prototypesiden etter en kjøring med PNG-lenken.
  const proto = await context.newPage()
  await proto.setViewportSize({ width: 1280, height: 900 })
  await proto.goto(`${origin}/`)
  await proto.fill('#link', `https://drive.google.com/file/d/${JPEG}/view?usp=sharing`)
  await proto.click('button[type=submit]')
  await proto.waitForFunction(() => document.getElementById('raster').textContent.length > 0, null, { timeout: 120000 })
  await proto.screenshot({ path: join(shotDir, '4-prototypeside.png'), fullPage: true })
  await proto.close()
}

async function main() {
  const startedAt = new Date().toISOString()
  const { server, origin } = await startServer()
  const results = { tool: 'prototypes/google-drive/images/probeBrowser.mjs', startedAt, origin }

  const browser = await chromium.launch({ proxy, executablePath })
  results.environment = {
    chromium: browser.version(),
    headless: true,
    profile: 'ren, midlertidig profil uten Google-innlogging',
    proxy: Boolean(proxy),
    note: 'Skymiljø, datasenter-IP via egress-proxy. Siden serveres fra http://127.0.0.1 (annen opprinnelse enn Google).',
  }
  const context = await browser.newContext({ deviceScaleFactor: 2 })

  log('A. Adressematrise (ren profil)')
  const page = await openBlank(context, origin)
  results.matrix = await matrix(page, { jpeg: JPEG, png: PNG, video: VIDEO, missing: MISSING })
  summarizeMatrix('standard', results.matrix)
  await page.close()

  log('A2. Side med Referrer-Policy: no-referrer (som /s/)')
  const noRef = await openBlank(context, origin, '?rp=no-referrer')
  results.matrixNoReferrerPage = await matrix(noRef, { jpeg: JPEG })
  summarizeMatrix('side no-referrer', results.matrixNoReferrerPage)
  await noRef.close()

  results.thirdPartyCookies = { method: 'Chromium-profilinnstilling profile.cookie_controls_mode = 1', normal: await thirdPartyCookieCheck(context, origin) }

  log('C. CSP')
  results.csp = await cspProbe(context, origin)

  log('E. PNG-transparens')
  const alphaPage = await openBlank(context, origin)
  results.alpha = {}
  for (const [label, url] of Object.entries({
    'usercontent-view (original)': `https://drive.usercontent.google.com/download?id=${PNG}&export=view`,
    'lh3-w1600': `https://lh3.googleusercontent.com/d/${PNG}=w1600`,
    'lh3-w400': `https://lh3.googleusercontent.com/d/${PNG}=w400`,
  })) {
    results.alpha[label] = await alphaPage.evaluate((u) => window.proto.alphaShare(u).catch((e) => ({ error: e.message })), url)
  }
  log(`  ${JSON.stringify(results.alpha)}`)
  await alphaPage.close()

  log('F. Hurtigbuffer og antall forespørsler')
  results.cache = await cacheProbe(context, origin)

  log('G. PDF-rasterisering')
  results.raster = await rasterProbe(context, origin)

  log('H. Skjermbilder')
  await screenshots(context, origin)
  await context.close()
  await browser.close()

  log('B. Tredjeparts informasjonskapsler blokkert')
  const { context: blockedContext, cleanup } = await launchWithThirdPartyCookiesBlocked()
  results.thirdPartyCookies.blocked = await thirdPartyCookieCheck(blockedContext, origin)
  const blockedPage = await openBlank(blockedContext, origin)
  results.matrixThirdPartyCookiesBlocked = await matrix(blockedPage, { jpeg: JPEG, png: PNG })
  summarizeMatrix('3PC blokkert', results.matrixThirdPartyCookiesBlocked)
  const blockedRaster = await blockedPage.evaluate(
    (arg) => window.proto.rasterize(document.getElementById('stage'), arg).catch((error) => ({ error: String(error) })),
    { mode: 'app', urls: [`https://lh3.googleusercontent.com/d/${JPEG}=w1600`] },
  )
  results.rasterThirdPartyCookiesBlocked = { imagesPresent: blockedRaster.imagesPresent, error: blockedRaster.error }
  log(`  3PC: ${JSON.stringify(results.thirdPartyCookies)} raster: ${JSON.stringify(results.rasterThirdPartyCookiesBlocked)}`)
  await blockedContext.close()
  cleanup()

  log('D. Mobil-emulering (iPhone-brukeragent i Chromium)')
  const mobile = await chromium.launch({ proxy, executablePath })
  const mobileContext = await mobile.newContext({ ...devices['iPhone 13'] })
  const mobilePage = await openBlank(mobileContext, origin)
  results.matrixMobileEmulation = await matrix(mobilePage, { jpeg: JPEG })
  summarizeMatrix('mobil-UA', results.matrixMobileEmulation)
  await mobile.close()

  server.close()
  const target = join(here, 'results', 'browser.json')
  writeFileSync(target, `${JSON.stringify(results, null, 2)}\n`)
  log(`Skrev ${target}; skjermbilder i ${shotDir}`)
}

await main()
