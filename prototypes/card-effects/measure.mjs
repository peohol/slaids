/**
 * Utprøvingen i § 14.3, etappe 1: kontroller og målinger mot prøvesiden, i
 * Chromium, WebKit (Safari) og Firefox via Playwright.
 *
 *   npm run build && npm run preview        # prøvesiden på http://localhost:4181
 *   node measure.mjs [utmappe] [--quick]    # i en annen terminal
 *
 * Miljøvariabler: LAB_URL (prøvesidens adresse), CHROMIUM_PATH (Chromium som
 * skal brukes i stedet for Playwrights egen), ENGINES (f.eks. "chromium,webkit")
 * og CHECKS (bare disse kontrollene, f.eks. "visibility,performance").
 *
 * Resultatet skrives som `results.json` og skjermbilder i utmappen. Tallene og
 * vurderingen står i `docs/CARD_SURFACE_EFFECTS_TRIAL.md`.
 */

import { chromium, firefox, webkit } from 'playwright'
import { decode } from 'fast-png'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const BASE = process.env.LAB_URL ?? 'http://localhost:4181/'
const OUT = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 'trial-results'
const QUICK = process.argv.includes('--quick')
const ENGINE_NAMES = (process.env.ENGINES ?? 'chromium,webkit,firefox').split(',')
const ENGINES = { chromium, webkit, firefox }
const CHECKS = process.env.CHECKS?.split(',')
const wanted = (check) => !CHECKS || CHECKS.includes(check)
const DESKTOP = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }
/** Pixel 7: 412 × 915 CSS-piksler, tetthet 2,625. */
const PHONE = { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true }

function launch(name) {
  const executablePath = name === 'chromium' ? process.env.CHROMIUM_PATH : undefined
  return ENGINES[name].launch(executablePath ? { executablePath } : {})
}

function query(settings) {
  const q = new URLSearchParams({ bare: '1', ...Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, String(v)])) })
  return `${BASE}?${q}`
}

async function openLab(browser, settings, device = DESKTOP) {
  const context = await browser.newContext(device)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(query(settings))
  await page.waitForFunction(() => window.__lab !== undefined)
  await page.evaluate(() => document.fonts.ready)
  // Mesh-stillbildet og bildet lastes asynkront.
  await page.waitForTimeout(900)
  return { page, context, errors }
}

function decodeShot(buffer) {
  const png = decode(buffer)
  const channels = png.channels
  return {
    width: png.width,
    height: png.height,
    at(x, y) {
      const i = (Math.round(y) * png.width + Math.round(x)) * channels
      return [png.data[i], png.data[i + 1], png.data[i + 2]]
    },
    data: png.data,
    channels,
  }
}

function difference(a, b) {
  let max = 0
  let over16 = 0
  const n = Math.min(a.data.length, b.data.length)
  for (let i = 0; i < n; i += a.channels) {
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]))
    if (d > max) max = d
    if (d > 16) over16++
  }
  return { max, over16, pixels: n / a.channels }
}

const colourDistance = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))

async function slideShot(page, name) {
  const buffer = await page.locator('.slide').screenshot()
  if (name) await writeFile(join(OUT, `${name}.png`), buffer)
  return decodeShot(buffer)
}

/* ------------------------------------------------------------------ *
 * Kontroller
 * ------------------------------------------------------------------ */

/**
 * Silhuett: en flate med lag ved 99,9 % dekkevne skal se ut som den
 * heldekkende. Avslører feil i fanens maske, klipp, hjørner og skygge, og at
 * innholdet ikke er blitt gjennomsiktig eller uskarpt.
 */
async function parity(browser, engine) {
  const results = []
  for (const style of ['joined', 'tab', 'floating']) {
    for (const align of ['left', 'center', 'right']) {
      for (const wide of [0, 1]) {
        const base = { bg: 'pattern', style, cards: 6, kinds: 'mixed', align, wide, scale: 1 }
        const shots = []
        for (const effect of [{ o: 1, to: 1, b: 0, tb: 0 }, { o: 0.999, to: 0.999, b: 0, tb: 0 }]) {
          const { page, context } = await openLab(browser, { ...base, ...effect })
          shots.push(await slideShot(page, wide && align === 'left' ? `${engine}-parity-${style}-${effect.o === 1 ? 'opaque' : 'layered'}` : undefined))
          await context.close()
        }
        results.push({ style, align, wide: Boolean(wide), ...difference(shots[0], shots[1]) })
      }
    }
  }
  return results
}

/**
 * Fanen bak et gjennomsiktig innhold: ingen mørkere eller ekstra uskarp stripe
 * der fanen går ned bak innholdet. På ensfarget bakgrunn skal innholdet ha
 * samme farge rett under fanen som ved siden av den.
 */
async function tabStripe(browser) {
  const results = []
  // Bakgrunnen er ensfarget og en annen farge enn fanen, så en fane som synes
  // gjennom innholdet, gir et stort avvik. Også en heldekkende fane over
  // gjennomsiktig innhold prøves.
  for (const [o, b, to, tb] of [
    [0.5, 0, 0.7, 0],
    [0.5, 20, 0.7, 20],
    [0, 20, 0.5, 20],
    [0.5, 0, 1, 0],
    [0, 20, 1, 0],
  ]) {
    const { page, context } = await openLab(browser, { bg: 'color', style: 'tab', cards: 4, kinds: 'titled', align: 'center', o, b, to, tb, scale: 1 })
    const geometry = await page.evaluate(() => {
      const slide = document.querySelector('.slide').getBoundingClientRect()
      const card = document.querySelector('.zone-content--titled')
      const header = card.querySelector('.card-header').getBoundingClientRect()
      const body = card.querySelector('.card-body').getBoundingClientRect()
      return {
        under: { x: header.left + header.width / 2 - slide.left, y: body.top + 7 - slide.top },
        beside: { x: body.left + 24 - slide.left, y: body.top + 7 - slide.top },
      }
    })
    const shot = await slideShot(page)
    const under = shot.at(geometry.under.x, geometry.under.y)
    const beside = shot.at(geometry.beside.x, geometry.beside.y)
    results.push({ cardOpacity: o, cardBlur: b, titleOpacity: to, titleBlur: tb, under, beside, distance: colourDistance(under, beside) })
    await context.close()
  }
  return results
}

/**
 * Ingen forfader til et filterlag skal være en «backdrop root» (opasitet,
 * filter, maske, klipp, blandingsmodus, `will-change`), ellers ser filteret
 * ikke slidens bakgrunn. Gjelder like mye på dybde 1 som på dybde 7.
 */
async function backdropRoots(browser) {
  const { page, context } = await openLab(browser, { bg: 'mesh', style: 'tab', cards: 8, layout: 'chain', kinds: 'mixed', o: 0.5, b: 16, to: 0.5, tb: 16 })
  const found = await page.evaluate(() => {
    const roots = []
    const layers = [...document.querySelectorAll('.surface-layer--filter')]
    for (const layer of layers) {
      for (let node = layer.parentElement; node && node !== document.documentElement; node = node.parentElement) {
        const s = getComputedStyle(node)
        const reasons = [
          Number(s.opacity) < 1 && 'opacity',
          s.filter !== 'none' && 'filter',
          s.backdropFilter && s.backdropFilter !== 'none' && 'backdrop-filter',
          s.maskImage && s.maskImage !== 'none' && 'mask',
          s.clipPath !== 'none' && 'clip-path',
          s.mixBlendMode !== 'normal' && 'mix-blend-mode',
          /opacity|filter|mask|clip-path/.test(s.willChange) && 'will-change',
        ].filter(Boolean)
        if (reasons.length) roots.push({ node: node.className, reasons })
      }
    }
    return { layers: layers.length, roots }
  })
  await context.close()
  return found
}

/** En forminsket sone deler radiusen på sin egen skala. */
async function zoneScale(browser) {
  const { page, context } = await openLab(browser, { bg: 'pattern', style: 'joined', cards: 4, kinds: 'untitled', long: 1, o: 0.4, b: 20, scale: 1 })
  const cards = await page.evaluate(() =>
    [...document.querySelectorAll('.zone-fit__inner')].map((inner) => {
      const layer = inner.querySelector('.surface-layer--filter')
      const scale = Number(getComputedStyle(inner).getPropertyValue('--slaids-zone-scale') || 1)
      const filter = layer ? getComputedStyle(layer).backdropFilter || getComputedStyle(layer).webkitBackdropFilter : null
      return { scale, filter }
    }),
  )
  await context.close()
  return cards
}

/** Rå HTML: følger uskarpheten en transform på en forfader, og henter den piksler utenfor elementet? */
async function engineBasics(browser, engine) {
  const context = await browser.newContext({ viewport: { width: 900, height: 700 } })
  const page = await context.newPage()
  const half = 'linear-gradient(90deg, #000 0 50%, #fff 50%)'
  const stripes = 'repeating-linear-gradient(90deg, #000 0 8px, #fff 8px 16px)'
  await page.setContent(`
    <style>body{margin:0} .box{position:absolute} .f{position:absolute;backdrop-filter:blur(var(--r));-webkit-backdrop-filter:blur(var(--r))}</style>
    <div class="box" id="a" style="left:0;top:0;width:400px;height:200px;background:${stripes}">
      <div class="f" style="--r:6px;left:100px;top:50px;width:200px;height:100px"></div>
    </div>
    <div class="box" id="b" style="left:0;top:220px;width:800px;height:400px;background:repeating-linear-gradient(90deg, #000 0 16px, #fff 16px 32px);transform:scale(.5);transform-origin:0 0">
      <div class="f" style="--r:12px;left:200px;top:100px;width:400px;height:200px"></div>
    </div>
    <div class="box" id="c" style="left:450px;top:0;width:400px;height:200px;background:${half}">
      <div class="f" style="--r:20px;left:210px;top:40px;width:180px;height:120px"></div>
    </div>`)
  await page.waitForTimeout(300)
  const shot = decodeShot(await page.screenshot())
  // Tegner motoren i det hele tatt bakgrunnsuskarphet? Midt i A er stripene ellers rent svarte og hvite.
  const middle = Array.from({ length: 16 }, (_, i) => shot.at(150 + i, 100)[0])
  const rendered = middle.some((v) => v > 20 && v < 235)
  // A og B skal være like inne i flaten hvis radiusen følger transformen (B er
  // tegnet i halv størrelse med dobbel radius). Kantene holdes utenfor.
  // Medianen tas med: hodeløs Chromium med programvare-GPU tegner en smal
  // mørk skjøt midt i den transformerte flaten og forskyver stripene litt til
  // høyre for den (se rapporten), så største avvik alene sier lite om radiusen.
  const distances = []
  for (let y = 75; y < 125; y += 1)
    for (let x = 125; x < 275; x += 1) distances.push(colourDistance(shot.at(x, y), shot.at(x, y + 220)))
  distances.sort((a, b) => a - b)
  const scaled = {
    maxDifference: distances.at(-1),
    medianDifference: distances[Math.floor(distances.length / 2)],
    shareOver8: Number((distances.filter((d) => d > 8).length / distances.length).toFixed(3)),
  }
  // C: filteret står på den hvite halvdelen, 10 px fra den svarte. Grått innenfor kanten = piksler hentet utenfor.
  const edge = shot.at(450 + 212, 100)
  await writeFile(join(OUT, `${engine}-engine-basics.png`), await page.screenshot())
  await context.close()
  return {
    backdropFilterRendered: rendered,
    blurFollowsTransform: rendered ? scaled : null,
    edgeSample: rendered ? { colourInsideEdge: edge, samplesOutside: edge[0] < 245 } : null,
  }
}

/**
 * Hvor mye uskarpheten faktisk synes: gjennomsnittlig og største forskjell
 * innenfor kortene mellom radius r og 0, med fyllet helt gjennomsiktig. Bare
 * pikslene innenfor kortenes rektangler (minus 2 px langs kanten) telles, så
 * den uendrede bakgrunnen mellom kortene ikke trekker snittet ned. Bak et kort
 * er det bare slidens bakgrunn, så dette avhenger av bakgrunnen.
 */
async function visibility(browser) {
  const results = []
  for (const bg of ['mesh', 'pattern']) {
    const base = { bg, style: 'joined', cards: 4, kinds: 'untitled', o: 0, to: 0, scale: 1 }
    const shots = {}
    let rects = []
    for (const r of [0, 8, 16, 24, 32, 40]) {
      const { page, context } = await openLab(browser, { ...base, b: r, tb: r })
      // Teksten skjules, så bare flaten sammenlignes.
      await page.addStyleTag({ content: '.subfields { visibility: hidden }' })
      if (r === 0) rects = await cardRects(page)
      shots[r] = await slideShot(page, bg === 'mesh' && r % 16 === 0 ? `visibility-${bg}-${r}` : undefined)
      await context.close()
    }
    for (const r of [8, 16, 24, 32, 40]) {
      const sharp = regionDifference(shots[0], shots[r], rects)
      const vs40 = regionDifference(shots[r], shots[40], rects)
      results.push({ bg, radius: r, meanVsSharp: sharp.mean, maxVsSharp: sharp.max, maxVs40: vs40.max, pixels: sharp.pixels })
    }
  }
  return results
}

/** Kortenes rektangler i slidens skjermbilde, 2 px inn fra kanten. */
async function cardRects(page) {
  return page.evaluate(() => {
    const slide = document.querySelector('.slide').getBoundingClientRect()
    return [...document.querySelectorAll('.zone-content--card')].map((card) => {
      const box = card.getBoundingClientRect()
      return {
        left: Math.ceil(box.left - slide.left) + 2,
        top: Math.ceil(box.top - slide.top) + 2,
        right: Math.floor(box.right - slide.left) - 2,
        bottom: Math.floor(box.bottom - slide.top) - 2,
      }
    })
  })
}

/** Gjennomsnittlig og største fargeavstand mellom to skjermbilder innenfor `rects`. */
function regionDifference(a, b, rects) {
  let sum = 0
  let max = 0
  let pixels = 0
  for (const { left, top, right, bottom } of rects)
    for (let y = Math.max(0, top); y < Math.min(a.height, bottom); y += 1)
      for (let x = Math.max(0, left); x < Math.min(a.width, right); x += 1) {
        const d = colourDistance(a.at(x, y), b.at(x, y))
        sum += d
        pixels += 1
        if (d > max) max = d
      }
  return { mean: Number((sum / Math.max(1, pixels)).toFixed(2)), max, pixels }
}

/* ------------------------------------------------------------------ *
 * Ytelse
 * ------------------------------------------------------------------ */

/** CPU-tid (s) og minne (MB) for alle prosesser under denne. */
async function processUsage() {
  const ticks = 100
  const pids = (await readdir('/proc')).filter((name) => /^\d+$/.test(name))
  const stats = new Map()
  for (const pid of pids) {
    try {
      const stat = await readFile(`/proc/${pid}/stat`, 'utf8')
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
      stats.set(Number(pid), { ppid: Number(fields[1]), cpu: (Number(fields[11]) + Number(fields[12])) / ticks, rss: Number(fields[21]) * 4096 })
    } catch {
      // Prosessen er borte.
    }
  }
  const mine = new Set([process.pid])
  let grew = true
  while (grew) {
    grew = false
    for (const [pid, s] of stats) {
      if (!mine.has(pid) && mine.has(s.ppid)) {
        mine.add(pid)
        grew = true
      }
    }
  }
  mine.delete(process.pid)
  let cpu = 0
  let rss = 0
  for (const pid of mine) {
    cpu += stats.get(pid).cpu
    rss += stats.get(pid).rss
  }
  return { cpu, rssMb: rss / 1e6 }
}

const EFFECTS = {
  heldekkende: { o: 1, to: 1, b: 0, tb: 0 },
  gjennomsiktig: { o: 0.6, to: 0.7, b: 0, tb: 0 },
  'uskarp 8': { o: 0.6, to: 0.7, b: 8, tb: 8 },
  'uskarp 16': { o: 0.6, to: 0.7, b: 16, tb: 16 },
  'uskarp 40': { o: 0.6, to: 0.7, b: 40, tb: 40 },
}

async function perfRun(browser, engine, settings, device, throttle) {
  const { page, context } = await openLab(browser, settings, device)
  if (throttle && engine === 'chromium') {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle })
  }
  await page.evaluate(() => window.__lab.measure(1200))
  const before = await processUsage()
  const started = Date.now()
  const frames = await page.evaluate((ms) => window.__lab.measure(ms), QUICK ? 2000 : 4000)
  const after = await processUsage()
  const wall = (Date.now() - started) / 1000
  const meta = await page.evaluate(() => ({
    animator: window.__lab.animator,
    filters: document.querySelectorAll('.surface-layer--filter').length,
    animatedFills: document.querySelectorAll('.lab-fill-canvas').length,
    cards: document.querySelectorAll('.zone-content--card').length,
  }))
  await context.close()
  return {
    ...meta,
    fps: Number(frames.fps.toFixed(1)),
    p95Ms: Number(frames.p95Ms.toFixed(1)),
    longFrames: frames.longFrames,
    cpuCores: Number(((after.cpu - before.cpu) / wall).toFixed(2)),
    rssMb: Math.round(after.rssMb),
  }
}

/**
 * Animerte kortfyll: uskarphet av og på med samme dekkevne, samme fyll og like
 * mange animerte lerreter. Den heldekkende er referansen uten lag; den har
 * også et animert fyll, men intet filter.
 */
async function animatedFills(browser, engine) {
  const runs = []
  for (const effect of ['heldekkende', 'gjennomsiktig', 'uskarp 16']) {
    const settings = { bg: 'mesh-animated', style: 'tab', cards: 12, kinds: 'untitled', acards: 1, ...EFFECTS[effect] }
    runs.push({ device: 'pc', bg: 'animert + animerte kortfyll', cards: 12, effect, ...(await perfRun(browser, engine, settings, DESKTOP)) })
  }
  return runs
}

async function performance(browser, engine) {
  const runs = []
  const counts = [4, 12, 24, 48]
  const effects = Object.keys(EFFECTS)
  for (const cards of counts) {
    for (const effect of effects) {
      const settings = { bg: 'mesh-animated', style: 'tab', cards, kinds: 'mixed', ...EFFECTS[effect] }
      runs.push({ device: 'pc', bg: 'animert', cards, effect, ...(await perfRun(browser, engine, settings, DESKTOP)) })
    }
  }
  if (engine === 'chromium') {
    for (const effect of ['heldekkende', 'uskarp 16']) {
      const settings = { bg: 'mesh', style: 'tab', cards: 24, kinds: 'mixed', ...EFFECTS[effect] }
      runs.push({ device: 'pc', bg: 'statisk', cards: 24, effect, ...(await perfRun(browser, engine, settings, DESKTOP)) })
    }
    for (const cards of [4, 12, 24]) {
      for (const effect of ['heldekkende', 'uskarp 16', 'uskarp 40']) {
        const settings = { bg: 'mesh-animated', style: 'tab', cards, kinds: 'mixed', ...EFFECTS[effect] }
        runs.push({ device: 'telefon (4× tregere CPU)', bg: 'animert', cards, effect, ...(await perfRun(browser, engine, settings, PHONE, 4)) })
      }
    }
  }
  return runs
}

/* ------------------------------------------------------------------ */

await mkdir(OUT, { recursive: true })
const results = { date: new Date().toISOString(), lab: BASE, engines: {} }
for (const engine of ENGINE_NAMES) {
  const browser = await launch(engine)
  process.stdout.write(`${engine} ${browser.version()}\n`)
  const r = { version: browser.version() }
  r.engineBasics = await engineBasics(browser, engine)
  if (wanted('backdropRoots')) r.backdropRoots = await backdropRoots(browser)
  if (wanted('zoneScale')) r.zoneScale = await zoneScale(browser)
  if (wanted('tabStripe')) r.tabStripe = await tabStripe(browser)
  if (wanted('parity')) r.parity = await parity(browser, engine)
  // Ytelse og synlighet måles bare der motoren faktisk tegner uskarpheten.
  if (r.engineBasics.backdropFilterRendered) {
    if (wanted('visibility')) r.visibility = await visibility(browser)
    if (wanted('performance')) r.performance = await performance(browser, engine)
    if (wanted('animatedFills')) r.animatedFills = await animatedFills(browser, engine)
  }
  results.engines[engine] = r
  await browser.close()
  await writeFile(join(OUT, 'results.json'), JSON.stringify(results, null, 2))
  process.stdout.write(`${JSON.stringify(r, null, 1).slice(0, 4000)}\n`)
}
