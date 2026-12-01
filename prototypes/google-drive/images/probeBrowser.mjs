/**
 * PROTOTYPE – nettlesersonde for bilder fra Google Drive (IMPLEMENTATION_PLAN.md § 26.1, etappe 2).
 *
 * Starter Chromium (Playwright) med en ren profil – ikke innlogget i Google –
 * og en lokal side på http://127.0.0.1 (annen opprinnelse enn Google). Måler:
 *
 *  A. `<img>` og `fetch` per adressevariant, med og uten `crossorigin` og
 *     `no-referrer`, også på en side med `Referrer-Policy: no-referrer` (som /s/);
 *     lenker tolkes med den validerte tolkeren, og forsøk kjøres med og uten
 *     delingsnøkkel når lenken har en;
 *  B. det samme med tredjeparts informasjonskapsler blokkert
 *     (Chromium-profilinnstilling), kontrollert med en Drive-ramme;
 *  C. hvilke verter en CSP må tillate (img-src/connect-src), med omdirigeringer;
 *  D. mobil-emulering (bare brukeragent og skjerm; fortsatt Chromium);
 *  E. PNG-transparens etter hver adresse;
 *  F. hurtigbuffer og antall forespørsler for samme bilde i scene + filmstripe;
 *  G. PDF-rasterisering slik appen gjør den (html-to-image + jsPDF), med
 *     sammenligning mot fasit og negative kontroller;
 *  H. den frittstående `kontroll.html` med testfilene;
 *  I. skjermbilder for eieren.
 *
 *   NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeBrowser.mjs [skjermbildemappe]
 *
 * Egen fil uten å endre kildekoden (bare matrise, PDF-prøve og kontrollsiden):
 *
 *   NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeBrowser.mjs --link 'https://drive.google.com/file/d/…' [skjermbildemappe]
 *   DRIVE_TEST_LINK='https://…' NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeBrowser.mjs
 *
 * Med egen fil skrives resultatet til `<tmp>/slaids-drive-egen-fil.json`, aldri
 * til repoet, og delingsnøkkelen skjules i alt som skrives. Profilen er ren og
 * ikke innlogget, så ingen Google-informasjonskapsler sendes; vil du prøve som
 * innlogget, bruk avkrysningen i `kontroll.html` i din egen nettleser.
 *
 * Skjermbildemappen er valgfri (standard: `<tmp>/slaids-drive-bilder`, utenfor
 * repoet). Resultatet for testfilene skrives til results/browser.json.
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, devices } from 'playwright'
import { FILES } from './endpoints.mjs'
import { startServer } from './serve.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const linkFlag = args.indexOf('--link')
const ownLink = linkFlag >= 0 ? args[linkFlag + 1] : process.env.DRIVE_TEST_LINK
const positional = args.filter((_, index) => linkFlag < 0 || (index !== linkFlag && index !== linkFlag + 1))
// Skjermbilder holdes utenfor repoet: standard er en mappe under systemets tmp.
const shotDir = positional[0] ?? join(tmpdir(), 'slaids-drive-bilder')
mkdirSync(shotDir, { recursive: true })
const log = (line) => process.stdout.write(`${line}\n`)

const byKey = Object.fromEntries(FILES.map((f) => [f.key, f]))
const JPEG = byKey.jpeg.id
const PNG = byKey.png.id
const VIDEO = byKey.video.id
const MISSING = byKey.missing.id
const viewLink = (id, extra = '') => `https://drive.google.com/file/d/${id}/view?usp=sharing${extra}`
/** En oppdiktet delingsnøkkel, så med/uten-nøkkel-forsøkene kjøres også for testfilene. */
const FAKE_KEY_SUFFIX = '&resourcekey=0-AbCdEfGhIjKlMnOpQrStUv'
const lh3 = (id, width = 1600) => `https://lh3.googleusercontent.com/d/${id}=w${width}`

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

/** Matrisen for hver lenke, tolket i siden med den validerte tolkeren. */
async function matrix(page, links) {
  const out = {}
  for (const [key, link] of Object.entries(links)) {
    out[key] = await page.evaluate((text) => {
      const parsed = window.proto.parseDriveLink(text)
      return parsed.ok ? window.proto.runMatrix(parsed.value) : { refused: parsed.message }
    }, link)
  }
  return out
}

function summarizeMatrix(label, result) {
  for (const [file, rows] of Object.entries(result)) {
    if (!Array.isArray(rows)) {
      log(`  [${label}] ${file}: avvist – ${rows.refused}`)
      continue
    }
    for (const row of rows) {
      const modes = Object.entries(row.img)
        .map(([mode, r]) => `${mode}:${r.state === 'decoded' ? `${r.width}x${r.height}${r.canvasReadable ? '' : '(tainted)'}` : r.state}`)
        .join(' | ')
      log(`  [${label}] ${file} ${row.name.padEnd(28)} ${modes} | fetch:${row.fetch.category}${row.fetch.status ? `(${row.fetch.status})` : ''}`)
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
        const img = await window.proto.loadImage(u, { crossOrigin: null, referrerPolicy: null, timeoutMs: 15000 })
        const fetched = await window.proto.fetchImageBytes(u)
        await new Promise((r) => setTimeout(r, 200))
        return { img: img.state === 'decoded', fetch: fetched.category === 'ok', violations: window.cspViolations.slice(before) }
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
          img.referrerPolicy = 'no-referrer'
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

const BIG = { width: 480, height: 410 }
const SMALL = { width: 260, height: 410 }
const TOP = { x: 0.5, y: 0.3 }
const LEFT = { x: 0, y: 0.5 }

/** Positive prøver, prøver som skal feile, og negative kontroller som *må* gi «ikke samsvar». */
function rasterCases() {
  return {
    'app: JPEG + PNG fra lh3': { kind: 'positive', mode: 'app', panels: [
      { label: 'JPEG', url: lh3(JPEG), expect: lh3(JPEG), frame: BIG, focus: TOP },
      { label: 'PNG', url: lh3(PNG), expect: lh3(PNG), frame: SMALL, focus: LEFT },
    ] },
    'direkte src: JPEG + PNG fra lh3': { kind: 'positive', mode: 'direct', panels: [
      { label: 'JPEG', url: lh3(JPEG), expect: lh3(JPEG), frame: BIG, focus: TOP },
      { label: 'PNG', url: lh3(PNG), expect: lh3(PNG), frame: SMALL, focus: LEFT },
    ] },
    'negativ: tom ramme der JPEG ventes': { kind: 'negative', mode: 'app', panels: [
      { label: 'tom ramme', empty: true, expect: lh3(JPEG), frame: BIG, focus: TOP },
    ] },
    'negativ: ukjent id der JPEG ventes': { kind: 'negative', mode: 'app', panels: [
      { label: 'ukjent id', url: lh3(MISSING), expect: lh3(JPEG), frame: BIG, focus: TOP },
    ] },
    'negativ: PNG der JPEG ventes': { kind: 'negative', mode: 'app', panels: [
      { label: 'feil bilde', url: lh3(PNG), expect: lh3(JPEG), frame: BIG, focus: TOP },
    ] },
    'negativ: JPEG med feil utsnitt': { kind: 'negative', mode: 'app', panels: [
      { label: 'feil utsnitt', url: lh3(JPEG), expect: lh3(JPEG), frame: { width: 480, height: 120 }, focus: { x: 0.5, y: 0 }, drawFocus: { x: 0.5, y: 1 } },
    ] },
    'app: usercontent (ventet feil)': { kind: 'failing', mode: 'app', panels: [
      { label: 'usercontent', url: `https://drive.usercontent.google.com/download?id=${JPEG}&export=view`, expect: lh3(JPEG), frame: BIG, focus: TOP },
    ] },
    'direkte src: thumbnail (ventet feil)': { kind: 'failing', mode: 'direct', panels: [
      { label: 'thumbnail', url: `https://drive.google.com/thumbnail?id=${JPEG}&sz=w1600`, expect: lh3(JPEG), frame: BIG, focus: TOP },
    ] },
    'direkte src: uc-export-view (ventet feil)': { kind: 'failing', mode: 'direct', panels: [
      { label: 'uc', url: `https://drive.google.com/uc?export=view&id=${JPEG}`, expect: lh3(JPEG), frame: BIG, focus: TOP },
    ] },
  }
}

async function runRaster(page, input) {
  // `drawFocus` lar en negativ kontroll tegne et annet utsnitt enn fasiten forventer.
  const panels = input.panels.map((p) => ({ ...p, focus: p.drawFocus ?? p.focus, expectFocus: p.focus }))
  return page.evaluate(
    (arg) => window.proto.rasterize(document.getElementById('stage'), arg).catch((error) => ({ error: String(error?.message ?? error), panels: [] })),
    { mode: input.mode, panels },
  )
}

async function rasterProbe(context, origin, cases = rasterCases(), { save = true } = {}) {
  const page = await openBlank(context, origin)
  const out = {}
  for (const [label, input] of Object.entries(cases)) {
    const result = await runRaster(page, input)
    if (save && label === 'app: JPEG + PNG fra lh3' && result.png) {
      writeFileSync(join(shotDir, '2-pdf-rasterisering.png'), Buffer.from(result.png.split(',')[1], 'base64'))
      writeFileSync(join(shotDir, '2-pdf-eksport-test.pdf'), Buffer.from(result.pdfDataUrl.split(',')[1], 'base64'))
    }
    delete result.png
    delete result.pdfDataUrl
    const verdicts = result.panels.map((p) => p.verdict)
    const passed =
      input.kind === 'positive'
        ? !result.error && verdicts.length > 0 && verdicts.every((v) => v === 'match') && result.pdf?.embedsCanvasImage === true
        : verdicts.length > 0
          ? verdicts.every((v) => v !== 'match') || Boolean(result.error)
          : Boolean(result.error)
    out[label] = { kind: input.kind, passed, ...result }
    const detail = result.error
      ? `FEIL: ${result.error}`
      : result.panels.map((p) => `${p.label}: ${p.verdict}${p.difference !== undefined ? ` (avvik ${p.difference.toFixed(1)}, skille ${p.distinctness.toFixed(1)})` : ''}${p.fetch ? ` henting=${p.fetch.category}` : ''} dekoding=${p.decode}`).join(' ; ')
    log(`  [PDF ${input.kind} ${passed ? 'OK' : 'IKKE OK'}] ${label}: ${detail}${result.pdf ? ` | pdf ${result.pdf.bytes} B, bilde i PDF: ${result.pdf.embedsCanvasImage}` : ''}`)
  }
  await page.close()
  return out
}

/** Den frittstående kontrollsiden med testfilene (og eventuelt egen lenke). */
async function kontrollProbe(context, origin, links, screenshotName) {
  const out = {}
  for (const [key, link] of Object.entries(links)) {
    const page = await context.newPage()
    await page.setViewportSize({ width: 1000, height: 900 })
    await page.goto(`${origin}/kontroll.html`)
    await page.fill('#link', link)
    await page.click('button[type=submit]')
    await page.waitForFunction(() => document.getElementById('results').dataset.state === 'done' || document.getElementById('ref').querySelector('.bad'), null, { timeout: 120000 })
    out[key] = await page.evaluate(() => ({
      reference: document.getElementById('ref').innerText,
      cards: [...document.querySelectorAll('#results .card')].map((card) => ({
        title: card.querySelector('h3').innerText,
        rows: Object.fromEntries([...card.querySelectorAll('dt')].map((dt) => [dt.innerText, dt.nextElementSibling.innerText])),
      })),
    }))
    for (const card of out[key].cards) log(`  [kontroll ${key}] ${card.title}: ${['Visning', 'Lerret', 'Henting', 'PDF-lik kontroll', 'Negativ kontroll'].map((k) => `${k}=${card.rows[k] ?? '-'}`).join(' | ')}`)
    if (screenshotName && key === Object.keys(links)[0]) await page.screenshot({ path: join(shotDir, screenshotName), fullPage: true })
    await page.close()
  }
  return out
}

/** Skjul delingsnøkler i alt som skrives til disk. */
function redactDeep(value) {
  return JSON.parse(JSON.stringify(value).replace(/(resourcekey=)[^&"#\\]*/gi, '$1<skjult>'))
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
      await new Promise((r) => setTimeout(r, 0))
      row.append(
        panel({ src: lh3(jpeg), width: 480, height: 270, label: 'Bred sone 16:9 – utsnitt midt' }),
        panel({ src: lh3(jpeg), width: 200, height: 270, focus: { x: 0, y: 0.5 }, label: 'Smal sone – venstre kant' }),
        panel({ src: lh3(jpeg), width: 270, height: 150, focus: { x: 0.5, y: 1 }, label: 'Lav sone – nederst' }),
      )
      const row2 = document.createElement('div')
      row2.className = 'row'
      row2.style.marginTop = '20px'
      row2.append(
        panel({ src: lh3(png), width: 480, height: 160, focus: { x: 0.5, y: 0.5 }, label: 'PNG 3:2 i lav, bred sone – midt' }),
        panel({ src: lh3(png), width: 240, height: 160, label: 'PNG i 3:2-sone – ingen beskjæring' }),
        panel({ src: lh3(png), width: 160, height: 160, focus: { x: 1, y: 0.5 }, label: 'Kvadrat – høyre' }),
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
        panel({ src: `https://lh3.googleusercontent.com/d/${missing}=w1600`, width: 300, height: 200, label: 'Fil som ikke finnes (lh3)' }),
        panel({ src: `https://drive.usercontent.google.com/download?id=${video}&export=view`, width: 300, height: 200, label: 'Videofil via usercontent' }),
        panel({ src: `https://lh3.googleusercontent.com/d/${video}=w1600`, width: 300, height: 200, label: 'Videofil via lh3: stillbilde!' }),
        panel({ src: `https://drive.google.com/file/d/${jpeg}/view?usp=sharing`, width: 300, height: 200, label: 'Delingslenken (/view) som bilde', crossOrigin: null }),
      )
      wrap.append(row)
      await new Promise((r) => setTimeout(r, 6000))
    },
    { missing: MISSING, video: VIDEO, jpeg: JPEG },
  )
  await page.locator('#out').screenshot({ path: join(shotDir, '3-feilsituasjoner.png') })
  await page.close()

  // 4. Selve prototypesiden etter en kjøring med JPEG-lenken.
  const proto = await context.newPage()
  await proto.setViewportSize({ width: 1280, height: 900 })
  await proto.goto(`${origin}/`)
  await proto.fill('#link', `https://drive.google.com/file/d/${JPEG}/view?usp=sharing`)
  await proto.click('button[type=submit]')
  await proto.waitForFunction(() => document.getElementById('raster').textContent.length > 0, null, { timeout: 180000 })
  await proto.screenshot({ path: join(shotDir, '4-prototypeside.png'), fullPage: true })
  await proto.close()
}

/** Egen fil: bare matrise, PDF-prøve og kontrollsiden; resultat utenfor repoet, nøkler skjult. */
async function ownFile(link) {
  const { server, origin } = await startServer()
  const browser = await chromium.launch({ proxy, executablePath })
  const context = await browser.newContext({ deviceScaleFactor: 2 })
  const results = { tool: 'probeBrowser.mjs --link', startedAt: new Date().toISOString(), link: redactDeep({ link }).link, cookies: 'ren profil: ingen Google-informasjonskapsler sendes' }
  const page = await openBlank(context, origin)
  const parsed = await page.evaluate((text) => window.proto.parseDriveLink(text), link)
  if (!parsed.ok) {
    log(`Lenken ble avvist: ${parsed.message}`)
  } else {
    log('Matrise')
    results.matrix = await matrix(page, { egen: link })
    summarizeMatrix('egen', results.matrix)
    log('PDF-prøve (forventer at bildet står i panelet)')
    const url = await page.evaluate((source) => window.proto.lh3Url(source, 1600), parsed.value)
    results.raster = await rasterProbe(context, origin, {
      'egen fil: app-vei': { kind: 'positive', mode: 'app', panels: [{ label: 'egen', url, expect: url, frame: BIG, focus: TOP }] },
      'egen fil: tom ramme (negativ)': { kind: 'negative', mode: 'app', panels: [{ label: 'tom ramme', empty: true, expect: url, frame: BIG, focus: TOP }] },
    }, { save: false })
    log('Kontrollsiden')
    results.kontroll = await kontrollProbe(context, origin, { egen: link }, '5-kontrollside-egen-fil.png')
  }
  await browser.close()
  server.close()
  const target = join(tmpdir(), 'slaids-drive-egen-fil.json')
  writeFileSync(target, `${JSON.stringify(redactDeep(results), null, 2)}\n`)
  log(`Skrev ${target} (utenfor repoet, delingsnøkkel skjult); skjermbilde i ${shotDir}`)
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
  const LINKS = {
    jpeg: viewLink(JPEG),
    'jpeg + falsk nøkkel': viewLink(JPEG, FAKE_KEY_SUFFIX),
    png: viewLink(PNG),
    video: viewLink(VIDEO),
    missing: viewLink(MISSING),
  }

  log('A. Adressematrise (ren profil)')
  const page = await openBlank(context, origin)
  results.matrix = await matrix(page, LINKS)
  summarizeMatrix('standard', results.matrix)
  await page.close()

  log('A2. Side med Referrer-Policy: no-referrer (som /s/)')
  const noRef = await openBlank(context, origin, '?rp=no-referrer')
  results.matrixNoReferrerPage = await matrix(noRef, { jpeg: LINKS.jpeg })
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
    'lh3-w1600': lh3(PNG, 1600),
    'lh3-w400': lh3(PNG, 400),
  })) {
    results.alpha[label] = await alphaPage.evaluate((u) => window.proto.alphaShare(u).catch((e) => ({ error: e.message })), url)
  }
  log(`  ${JSON.stringify(results.alpha)}`)
  await alphaPage.close()

  log('F. Hurtigbuffer og antall forespørsler')
  results.cache = await cacheProbe(context, origin)

  log('G. PDF-rasterisering med fasit og negative kontroller')
  results.raster = await rasterProbe(context, origin)

  log('H. Kontrollsiden (kontroll.html)')
  results.kontroll = await kontrollProbe(context, origin, { 'jpeg + falsk nøkkel': LINKS['jpeg + falsk nøkkel'], png: LINKS.png, video: LINKS.video, missing: LINKS.missing }, '5-kontrollside.png')

  log('I. Skjermbilder')
  await screenshots(context, origin)
  await context.close()
  await browser.close()

  log('B. Tredjeparts informasjonskapsler blokkert')
  const { context: blockedContext, cleanup } = await launchWithThirdPartyCookiesBlocked()
  results.thirdPartyCookies.blocked = await thirdPartyCookieCheck(blockedContext, origin)
  const blockedPage = await openBlank(blockedContext, origin)
  results.matrixThirdPartyCookiesBlocked = await matrix(blockedPage, { jpeg: LINKS.jpeg, png: LINKS.png })
  summarizeMatrix('3PC blokkert', results.matrixThirdPartyCookiesBlocked)
  await blockedPage.close()
  const cases = rasterCases()
  results.rasterThirdPartyCookiesBlocked = await rasterProbe(blockedContext, origin, {
    'app: JPEG + PNG fra lh3': cases['app: JPEG + PNG fra lh3'],
    'negativ: tom ramme der JPEG ventes': cases['negativ: tom ramme der JPEG ventes'],
  }, { save: false })
  log(`  3PC: ${JSON.stringify(results.thirdPartyCookies)}`)
  await blockedContext.close()
  cleanup()

  log('D. Mobil-emulering (iPhone-brukeragent i Chromium)')
  const mobile = await chromium.launch({ proxy, executablePath })
  const mobileContext = await mobile.newContext({ ...devices['iPhone 13'] })
  const mobilePage = await openBlank(mobileContext, origin)
  results.matrixMobileEmulation = await matrix(mobilePage, { jpeg: LINKS.jpeg })
  summarizeMatrix('mobil-UA', results.matrixMobileEmulation)
  await mobile.close()

  server.close()
  const target = join(here, 'results', 'browser.json')
  writeFileSync(target, `${JSON.stringify(redactDeep(results), null, 2)}\n`)
  log(`Skrev ${target}; skjermbilder i ${shotDir}`)
}

await (ownLink ? ownFile(ownLink) : main())
