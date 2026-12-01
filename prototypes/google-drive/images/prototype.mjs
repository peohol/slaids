/**
 * PROTOTYPE – nettleserdelen av bildeprototypen (IMPLEMENTATION_PLAN.md § 26.1, etappe 2).
 *
 * Kjører i en vanlig side på en annen opprinnelse enn Google (her
 * `http://127.0.0.1:<port>` fra `probeBrowser.mjs`), slik Slaids gjør. Hver
 * funksjon svarer på ett spørsmål og returnerer rene data, så sonden kan kalle
 * den via `page.evaluate` og samme kode kan brukes for hånd i `prototype.html`.
 *
 * Bevisst uavhengig av appens kildekode: siden lastes uten byggesteg. Det som
 * etterligner appen er CSS-en for bildepanelet (`object-fit: cover` +
 * `object-position` fra `focus`, som i `src/styles/slide.css` og
 * `ImagePanelView.tsx`) og PDF-veien (`html-to-image` `toCanvas` med
 * `pixelRatio: 2` og `jsPDF.addImage`, som i `src/ui/export/presentationPdf.tsx`).
 */

/** Plukk fil-id-en ut av en Drive-lenke. Forenklet; den ekte tolkningen er `shared/driveLink.ts`. */
export function extractId(text) {
  const match = /\/d\/([A-Za-z0-9_-]{20,100})|[?&]id=([A-Za-z0-9_-]{20,100})/.exec(String(text))
  return match ? (match[1] ?? match[2]) : null
}

/** Adressevariantene som testes. Alle unntatt API-et er udokumenterte. */
export function candidateUrls(id, width = 1600) {
  return {
    'uc-export-view': `https://drive.google.com/uc?export=view&id=${id}`,
    'usercontent-view': `https://drive.usercontent.google.com/download?id=${id}&export=view`,
    [`thumbnail-w${width}`]: `https://drive.google.com/thumbnail?id=${id}&sz=w${width}`,
    'lh3-plain': `https://lh3.googleusercontent.com/d/${id}`,
    [`lh3-w${width}`]: `https://lh3.googleusercontent.com/d/${id}=w${width}`,
    'lh3-w400': `https://lh3.googleusercontent.com/d/${id}=w400`,
    'view-link-as-img': `https://drive.google.com/file/d/${id}/view?usp=sharing`,
  }
}

/** Om et lerret kan leses tilbake (ikke «tainted»), som PDF-eksporten krever. */
function canvasReadable(img) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(64, img.naturalWidth || 1)
  canvas.height = Math.min(64, img.naturalHeight || 1)
  const context = canvas.getContext('2d')
  try {
    context.drawImage(img, 0, 0, canvas.width, canvas.height)
    canvas.toDataURL()
    return 'lesbart'
  } catch (error) {
    return `blokkert (${error.name})`
  }
}

/** Last én adresse i et `<img>` med valgt CORS- og referrer-modus. */
export function testImg(url, { crossOrigin = null, referrerPolicy = null, timeoutMs = 20000 } = {}) {
  return new Promise((resolve) => {
    const img = new Image()
    if (crossOrigin) img.crossOrigin = crossOrigin
    if (referrerPolicy) img.referrerPolicy = referrerPolicy
    const started = performance.now()
    const timer = setTimeout(() => resolve({ loaded: false, error: 'tidsavbrudd' }), timeoutMs)
    img.onload = () => {
      clearTimeout(timer)
      resolve({
        loaded: true,
        width: img.naturalWidth,
        height: img.naturalHeight,
        ms: Math.round(performance.now() - started),
        canvas: canvasReadable(img),
      })
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve({ loaded: false, error: 'onerror', ms: Math.round(performance.now() - started) })
    }
    img.src = url
  })
}

/** `fetch` med CORS: får siden selve bytene, og kan nettleseren dekode dem som bilde? */
export async function testFetch(url, { referrerPolicy } = {}) {
  try {
    const response = await fetch(url, { mode: 'cors', credentials: 'omit', ...(referrerPolicy ? { referrerPolicy } : {}) })
    const blob = await response.blob()
    const result = {
      ok: response.ok,
      status: response.status,
      redirected: response.redirected,
      finalHost: new URL(response.url).host,
      contentType: response.headers.get('content-type'),
      bytes: blob.size,
    }
    try {
      const bitmap = await createImageBitmap(blob)
      result.decoded = { width: bitmap.width, height: bitmap.height }
      bitmap.close()
    } catch (error) {
      result.decoded = null
      result.decodeError = error.name
    }
    return result
  } catch (error) {
    return { ok: false, error: `${error.name}: ${error.message}` }
  }
}

/** Andel piksler med alfa under 255, lest via et lesbart lerret (PNG-transparens bevart?). */
export async function alphaShare(url) {
  const img = await new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('onerror'))
    image.src = url
  })
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const context = canvas.getContext('2d')
  context.drawImage(img, 0, 0)
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data
  let transparent = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) transparent += 1
  return { width: canvas.width, height: canvas.height, transparentShare: transparent / (data.length / 4) }
}

/** `data:`-adresse av bytene, slik PDF-eksporten gjør med lagrede filer i dag. */
export async function fetchAsDataUrl(url) {
  const response = await fetch(url, { mode: 'cors', credentials: 'omit' })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const type = response.headers.get('content-type') ?? ''
  if (!type.startsWith('image/')) throw new Error(`Ikke et bilde: ${type}`)
  const blob = await response.blob()
  return await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** Et bildepanel med samme CSS-regler som appens `PanelImage`. */
export function panel({ url, focus = { x: 0.5, y: 0.5 }, width, height, label, crossOrigin = 'anonymous' }) {
  const box = document.createElement('figure')
  box.className = 'demo-panel'
  box.style.width = `${width}px`
  box.style.height = `${height}px`
  const frame = document.createElement('div')
  frame.className = 'image-panel__frame'
  const img = document.createElement('img')
  img.className = 'image-panel__img'
  if (crossOrigin) img.crossOrigin = crossOrigin
  img.style.objectPosition = `${focus.x * 100}% ${focus.y * 100}%`
  img.alt = ''
  img.onerror = () => {
    frame.classList.add('is-broken')
    frame.dataset.message = 'Bildet kunne ikke hentes fra Google Drive'
  }
  img.src = url
  frame.append(img)
  box.append(frame)
  if (label) {
    const caption = document.createElement('figcaption')
    caption.textContent = label
    box.append(caption)
  }
  return box
}

function waitForImages(root) {
  return Promise.all(
    [...root.querySelectorAll('img')].map((img) => {
      if (img.complete) return Promise.resolve()
      return new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true })
        img.addEventListener('error', resolve, { once: true })
      })
    }),
  )
}

/**
 * PDF-rasterisering som i appen: en «slide» med to bildepaneler tegnes med
 * html-to-image til et lerret med `pixelRatio: 2`, og lerretet legges i en PDF
 * med jsPDF. `mode`:
 *  - `app`: bytene hentes først med `fetch` og blir `data:`-adresser, slik
 *    `presentationPdf.tsx` gjør med lagrede filer;
 *  - `direct`: `<img src>` peker rett på Drive, og html-to-image må hente selv.
 * Svarer om bildet faktisk står i resultatet (piksel ulik magenta bakgrunn).
 */
export async function rasterize(stage, { mode, urls }) {
  const { toCanvas } = window.htmlToImage
  stage.replaceChildren()
  const sources = []
  for (const url of urls) sources.push(mode === 'app' ? await fetchAsDataUrl(url) : url)
  const width = 800
  const height = 450
  stage.style.width = `${width}px`
  stage.style.height = `${height}px`
  // Som appens `PanelImage`: ingen crossorigin-attributt på <img>.
  stage.append(
    panel({ url: sources[0], width: 480, height: 410, focus: { x: 0.5, y: 0.3 }, label: null, crossOrigin: null }),
    panel({ url: sources[1] ?? sources[0], width: 260, height: 410, focus: { x: 0, y: 0.5 }, label: null, crossOrigin: null }),
  )
  await waitForImages(stage)
  const warnings = []
  const originalWarn = console.warn
  console.warn = (...args) => warnings.push(args.join(' '))
  let canvas
  try {
    canvas = await toCanvas(stage, { width, height, pixelRatio: 2, backgroundColor: '#ff00ff' })
  } catch (error) {
    // html-to-image avviser med selve `error`-hendelsen når et bilde ikke kan lastes.
    throw new Error(error instanceof Event ? `html-to-image: et bilde lastet ikke (${error.type})` : String(error?.message ?? error), { cause: error })
  } finally {
    console.warn = originalWarn
  }
  const context = canvas.getContext('2d')
  let readable = true
  let samples = []
  try {
    // Midten av hvert panel, i lerretets piksler (pixelRatio 2).
    samples = [
      [20 + 240, 20 + 205],
      [20 + 480 + 20 + 130, 20 + 205],
    ].map(([x, y]) => [...context.getImageData(x * 2, y * 2, 1, 1).data])
  } catch (_error) {
    readable = false
  }
  const isMagenta = (p) => p[0] > 240 && p[1] < 20 && p[2] > 240
  const result = {
    mode,
    canvas: { width: canvas.width, height: canvas.height, readable },
    imagesPresent: samples.map((p) => !isMagenta(p)),
    samples,
    warnings,
  }
  if (readable) {
    result.png = canvas.toDataURL('image/png')
    const { jsPDF } = window.jspdf
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'px', format: [width, height], hotfixes: ['px_scaling'], compress: true })
    pdf.addImage(canvas, 'PNG', 0, 0, width, height, undefined, 'FAST')
    const blob = pdf.output('blob')
    result.pdfBytes = blob.size
    result.pdfDataUrl = await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.readAsDataURL(blob)
    })
  }
  return result
}

/** Kjør hele adressematrisen for én id og vis den som tabell i `target`. */
export async function runMatrix(id, target) {
  const modes = [
    ['vanlig <img>', {}],
    ['crossorigin', { crossOrigin: 'anonymous' }],
    ['no-referrer', { referrerPolicy: 'no-referrer' }],
    ['crossorigin + no-referrer', { crossOrigin: 'anonymous', referrerPolicy: 'no-referrer' }],
  ]
  const rows = []
  for (const [name, url] of Object.entries(candidateUrls(id))) {
    const row = { name, url, img: {}, fetch: await testFetch(url) }
    for (const [mode, options] of modes) row.img[mode] = await testImg(url, options)
    rows.push(row)
  }
  if (target) {
    const cell = (r) => (r.loaded ? `✔ ${r.width}×${r.height}${r.canvas && r.canvas !== 'lesbart' ? ' (lerret blokkert)' : ''}` : '✘ feiler')
    target.innerHTML = `<table><thead><tr><th>Adresse</th>${modes.map(([m]) => `<th>${m}</th>`).join('')}<th>fetch (CORS)</th></tr></thead><tbody>${rows
      .map(
        (r) =>
          `<tr><td>${r.name}</td>${modes.map(([m]) => `<td class="${r.img[m].loaded ? 'ok' : 'bad'}">${cell(r.img[m])}</td>`).join('')}<td class="${r.fetch.decoded ? 'ok' : 'bad'}">${
            r.fetch.decoded ? `✔ ${r.fetch.contentType}` : `✘ ${r.fetch.error ?? r.fetch.contentType ?? ''}`
          }</td></tr>`,
      )
      .join('')}</tbody></table>`
  }
  return rows
}
