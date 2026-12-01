/**
 * PROTOTYPE – nettleserdelen av bildeprototypen (IMPLEMENTATION_PLAN.md § 26.1, etappe 2).
 *
 * Kjører i en vanlig side på en annen opprinnelse enn Google (her
 * `http://127.0.0.1:<port>` fra `serve.mjs`/`probeBrowser.mjs`), slik Slaids gjør.
 * Lenker tolkes med den validerte tolkeren i `kontrollCore.mjs` (paritetstestet
 * mot `shared/driveLink.ts`), og delingsnøkkelen beholdes: forsøk som kan
 * påvirkes av den kjøres både med og uten nøkkel, og merkes.
 *
 * Standard for den foreslåtte løsningen er anonym CORS og `no-referrer` – også
 * for PDF-hentingen. Varianter som sender Google-informasjonskapsler (vanlig
 * `<img>` uten `crossorigin`) er merket «sender informasjonskapsler».
 *
 * Det som etterligner appen er CSS-en for bildepanelet (`object-fit: cover` +
 * `object-position` fra `focus`, som i `src/styles/slide.css` og
 * `ImagePanelView.tsx`) og PDF-veien (`html-to-image` `toCanvas` med
 * `pixelRatio: 2` og `jsPDF.addImage`, som i `src/ui/export/presentationPdf.tsx`).
 */

import {
  bytesToDataUrl,
  canvasReadable,
  expectedSamples,
  fetchImageBytes,
  judgeRegion,
  lh3Url,
  loadImage,
  redactUrl,
  sampleGrid,
  solidSamples,
  thumbnailUrl,
  usercontentUrl,
} from './kontrollCore.mjs'

export * from './kontrollCore.mjs'

/** Rammens farge bak bildet under PDF-prøven: tydelig forskjellig fra testbildene. */
export const FRAME_COLOR = [0, 180, 216]

/** `<img>`-variantene. `sendsCookies` sier om Google kan få brukerens informasjonskapsler. */
export const IMG_MODES = [
  { name: 'anonym CORS + no-referrer (standard)', options: { crossOrigin: 'anonymous', referrerPolicy: 'no-referrer' }, sendsCookies: false },
  { name: 'anonym CORS', options: { crossOrigin: 'anonymous', referrerPolicy: null }, sendsCookies: false },
  { name: 'vanlig <img> + no-referrer', options: { crossOrigin: null, referrerPolicy: 'no-referrer' }, sendsCookies: true },
  { name: 'vanlig <img>', options: { crossOrigin: null, referrerPolicy: null }, sendsCookies: true },
]

/** Adressene som prøves for en referanse; med og uten delingsnøkkel når lenken har en. */
export function candidateUrls(source) {
  const keyed = source.resourceKey !== undefined
  const variants = keyed ? [[true, ' (med nøkkel)'], [false, ' (uten nøkkel)']] : [[false, '']]
  const list = []
  for (const [includeKey, suffix] of variants) {
    list.push(
      { name: `lh3-w1600${suffix}`, url: lh3Url(source, 1600, { includeKey }), keyed: keyed ? includeKey : null },
      { name: `lh3-w400${suffix}`, url: lh3Url(source, 400, { includeKey }), keyed: keyed ? includeKey : null },
      { name: `thumbnail-w1600${suffix}`, url: thumbnailUrl(source, 1600, { includeKey }), keyed: keyed ? includeKey : null },
      { name: `usercontent-view${suffix}`, url: usercontentUrl(source, { includeKey }), keyed: keyed ? includeKey : null },
    )
  }
  list.push({ name: 'delingslenken (/view) som bilde', url: `https://drive.google.com/file/d/${source.fileId}/view`, keyed: null })
  return list
}

function publicImgResult(result) {
  const { img: _img, ...rest } = result
  return rest.state === 'decoded' ? { ...rest, canvasReadable: canvasReadable(result.img) } : rest
}

function publicFetchResult(result) {
  const { bytes: _bytes, ...rest } = result
  return rest
}

/** Hele adressematrisen for én referanse. Adresser i svaret har skjult nøkkel. */
export async function runMatrix(source, target) {
  const rows = []
  for (const candidate of candidateUrls(source)) {
    const row = { name: candidate.name, url: redactUrl(candidate.url), keyed: candidate.keyed, img: {}, fetch: publicFetchResult(await fetchImageBytes(candidate.url)) }
    for (const mode of IMG_MODES) row.img[mode.name] = publicImgResult(await loadImage(candidate.url, mode.options))
    rows.push(row)
  }
  if (target) renderMatrix(rows, target)
  return rows
}

function renderMatrix(rows, target) {
  const head = IMG_MODES.map((m) => `<th>${m.name}<br><small>${m.sendsCookies ? 'sender informasjonskapsler' : 'ingen informasjonskapsler'}</small></th>`).join('')
  const cell = (r) => {
    if (r.state !== 'decoded') return `<td class="bad">✘ ${r.state}</td>`
    return `<td class="ok">✔ ${r.width}×${r.height}${r.canvasReadable ? '' : ' (lerret blokkert)'}</td>`
  }
  const body = rows
    .map((r) => {
      const fetchCell = r.fetch.category === 'ok' ? `<td class="ok">✔ ${r.fetch.mimeType}</td>` : `<td class="bad">✘ ${r.fetch.category}${r.fetch.status ? ` (${r.fetch.status})` : ''}</td>`
      return `<tr><td>${r.name}</td>${IMG_MODES.map((m) => cell(r.img[m.name])).join('')}${fetchCell}</tr>`
    })
    .join('')
  target.innerHTML = `<table><thead><tr><th>Adresse</th>${head}<th>fetch (anonym CORS + no-referrer)</th></tr></thead><tbody>${body}</tbody></table>`
}

/** Et bildepanel med samme CSS-regler som appens `PanelImage`. `src: null` gir en tom ramme. */
export function panel({ src, focus = { x: 0.5, y: 0.5 }, width, height, label, crossOrigin = 'anonymous', referrerPolicy = 'no-referrer', broken = false }) {
  const box = document.createElement('figure')
  box.className = 'demo-panel'
  box.style.width = `${width}px`
  box.style.height = `${height}px`
  const frame = document.createElement('div')
  frame.className = 'image-panel__frame'
  if (broken) {
    frame.classList.add('is-broken')
    frame.dataset.message = 'Bildet kunne ikke hentes fra Google Drive'
  }
  if (src && !broken) {
    const img = document.createElement('img')
    img.className = 'image-panel__img'
    if (crossOrigin) img.crossOrigin = crossOrigin
    if (referrerPolicy) img.referrerPolicy = referrerPolicy
    img.style.objectPosition = `${focus.x * 100}% ${focus.y * 100}%`
    img.alt = ''
    img.addEventListener('error', () => {
      frame.classList.add('is-broken')
      frame.dataset.message = 'Bildet kunne ikke hentes fra Google Drive'
    })
    img.src = src
    frame.append(img)
  }
  box.append(frame)
  if (label) {
    const caption = document.createElement('figcaption')
    caption.textContent = label
    box.append(caption)
  }
  return box
}

/** Venter til hvert bilde er dekodet eller har feilet, og sier hvilket. */
async function decodeStates(root) {
  return Promise.all(
    [...root.querySelectorAll('img')].map(async (img) => {
      if (!img.complete) {
        await new Promise((resolve) => {
          img.addEventListener('load', resolve, { once: true })
          img.addEventListener('error', resolve, { once: true })
        })
      }
      try {
        await img.decode()
        return img.naturalWidth > 0 ? 'decoded' : 'decode-error'
      } catch {
        return img.complete && img.naturalWidth === 0 ? 'load-error' : 'decode-error'
      }
    }),
  )
}

const STAGE = { width: 800, height: 450, padding: 20, gap: 20 }

/**
 * PDF-rasterisering som i appen, med kontroll av resultatet.
 *
 * `panels`: `{ url, frame: {width,height}, focus, expect, expectFocus, empty }`.
 * `expect` er adressen til bildet som *skal* stå i panelet (hentes anonymt og
 * tegnes med `expectFocus`, ellers `focus`, som fasit); `empty: true` tegner en
 * tom ramme (negativ kontroll).
 * `mode`:
 *  - `app`: bytene hentes først (anonym CORS, no-referrer, tidsavbrudd,
 *    størrelsesgrense, bytesjekk) og blir `data:`-adresser, som i
 *    `presentationPdf.tsx`; en henting som feiler gir en synlig plassholder;
 *  - `direct`: `<img src>` peker rett på Google (uten `crossorigin`, som
 *    appens `PanelImage`), og html-to-image må hente selv.
 *
 * Resultatet sammenlignes område for område med fasiten etter at lerretet er
 * gjort om til PNG og dekodet igjen – altså det rasteriserte resultatet selv.
 */
export async function rasterize(stage, { mode, panels }) {
  const { toCanvas } = window.htmlToImage
  stage.replaceChildren()
  Object.assign(stage.style, { position: 'relative', width: `${STAGE.width}px`, height: `${STAGE.height}px`, padding: '0', display: 'block', background: '#ffffff' })
  const layout = []
  let x = STAGE.padding
  for (const spec of panels) {
    const entry = { spec, rect: { x, y: STAGE.padding, width: spec.frame.width, height: spec.frame.height }, fetch: null }
    let src = null
    let broken = false
    if (!spec.empty) {
      if (mode === 'app') {
        const fetched = await fetchImageBytes(spec.url)
        entry.fetch = publicFetchResult(fetched)
        if (fetched.category === 'ok') src = bytesToDataUrl(fetched.bytes, fetched.mimeType)
        else broken = true
      } else {
        src = spec.url
      }
    }
    entry.hasImg = Boolean(src) && !broken
    // Som appens `PanelImage`: ingen crossorigin- eller referrer-attributt på <img>.
    // I `app` er kilden en `data:`-adresse; i `direct` må html-to-image hente selv.
    const element = panel({ src, broken, width: spec.frame.width, height: spec.frame.height, focus: spec.focus, crossOrigin: null, referrerPolicy: null })
    Object.assign(element.style, { position: 'absolute', left: `${x}px`, top: `${STAGE.padding}px`, boxShadow: 'none' })
    element.querySelector('.image-panel__frame').style.background = `rgb(${FRAME_COLOR.join(',')})`
    element.querySelector('.image-panel__frame').style.borderRadius = '0'
    stage.append(element)
    layout.push(entry)
    x += spec.frame.width + STAGE.gap
  }
  const decoded = await decodeStates(stage)
  let imgIndex = 0
  for (const entry of layout) {
    entry.decode = entry.hasImg ? decoded[imgIndex++] : 'no-image'
  }

  const result = { mode, panels: [] }
  let canvas
  try {
    canvas = await toCanvas(stage, { width: STAGE.width, height: STAGE.height, pixelRatio: 2, backgroundColor: '#ffffff' })
  } catch (error) {
    result.error = error instanceof Event ? `html-to-image: et bilde lastet ikke (${error.type})` : String(error?.message ?? error)
    result.panels = layout.map((entry) => ({ label: entry.spec.label, fetch: entry.fetch, decode: entry.decode, verdict: 'not-rendered' }))
    return result
  }

  // Verifiser selve resultatet: lerretet → PNG → dekodet bilde → nytt lerret.
  let png
  try {
    png = canvas.toDataURL('image/png')
    result.canvas = { width: canvas.width, height: canvas.height, readable: true }
  } catch {
    result.canvas = { width: canvas.width, height: canvas.height, readable: false }
    result.panels = layout.map((entry) => ({ label: entry.spec.label, verdict: 'unreadable' }))
    return result
  }
  const output = await loadImage(png, { crossOrigin: null, referrerPolicy: null })
  const check = document.createElement('canvas')
  check.width = canvas.width
  check.height = canvas.height
  const checkCtx = check.getContext('2d')
  if (output.state === 'decoded') checkCtx.drawImage(output.img, 0, 0)
  result.outputDecoded = output.state === 'decoded'

  for (const entry of layout) {
    const row = { label: entry.spec.label, fetch: entry.fetch, decode: entry.decode, verdict: 'no-expectation' }
    if (entry.spec.expect && result.outputDecoded) {
      const expectedBytes = await fetchImageBytes(entry.spec.expect)
      if (expectedBytes.category === 'ok') {
        const expected = await expectedSamples(expectedBytes.bytes, expectedBytes.mimeType, entry.spec.frame, entry.spec.expectFocus ?? entry.spec.focus, 2)
        const rect = { x: entry.rect.x * 2, y: entry.rect.y * 2, width: entry.rect.width * 2, height: entry.rect.height * 2 }
        Object.assign(row, judgeRegion(sampleGrid(checkCtx, rect), expected, solidSamples(FRAME_COLOR)))
      } else {
        row.verdict = 'expectation-unavailable'
      }
    }
    result.panels.push(row)
  }

  const { jsPDF } = window.jspdf
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'px', format: [STAGE.width, STAGE.height], hotfixes: ['px_scaling'], compress: true })
  pdf.addImage(canvas, 'PNG', 0, 0, STAGE.width, STAGE.height, undefined, 'FAST')
  const pdfText = pdf.output()
  result.pdf = {
    bytes: pdfText.length,
    embedsCanvasImage: /\/Subtype \/Image/.test(pdfText) && pdfText.includes(`/Width ${canvas.width}`) && pdfText.includes(`/Height ${canvas.height}`),
  }
  result.png = png
  result.pdfDataUrl = `data:application/pdf;base64,${btoa(pdfText)}`
  return result
}

/** Kort, ærlig status for prøvesiden: tom liste eller manglende fasit er «ukjent», aldri «ok». */
export function rasterSummary(result) {
  if (result.error) return `Rasteriseringen feilet: ${result.error}`
  const checked = result.panels.filter((p) => p.verdict === 'match' || p.verdict === 'mismatch' || p.verdict === 'inconclusive')
  if (checked.length === 0) return 'Ukjent: ingen paneler kunne sammenlignes med fasit.'
  if (checked.every((p) => p.verdict === 'match')) return `Bildet står riktig i det rasteriserte resultatet (${checked.length} av ${result.panels.length} paneler kontrollert); PDF ${result.pdf?.bytes ?? '?'} byte.`
  return `Avvik: ${checked.map((p) => `${p.label ?? 'panel'}: ${p.verdict}`).join(', ')}.`
}

/** Andel piksler med alfa under 255, lest via et lesbart lerret (anonym CORS, no-referrer). */
export async function alphaShare(url) {
  const loaded = await loadImage(url)
  if (loaded.state !== 'decoded') return { state: loaded.state }
  const canvas = document.createElement('canvas')
  canvas.width = loaded.width
  canvas.height = loaded.height
  const context = canvas.getContext('2d')
  context.drawImage(loaded.img, 0, 0)
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data
  let transparent = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) transparent += 1
  return { state: loaded.state, width: canvas.width, height: canvas.height, transparentShare: transparent / (data.length / 4) }
}
