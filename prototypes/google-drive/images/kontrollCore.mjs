// ==== BEGIN kontrollCore.mjs ====
/**
 * PROTOTYPE – felles nettleserkjerne for bildeprøvene (IMPLEMENTATION_PLAN.md § 26.1, etappe 2).
 *
 * Ren JavaScript uten import og uten byggesteg, så nøyaktig samme tekst kan
 * stå inne i den frittstående `kontroll.html` (kopieres inn av
 * `syncKontroll.mjs`; `kontrollCore.test.ts` krever at kopien er lik). Den
 * brukes også av `prototype.mjs` og sondene.
 *
 * Det som må være likt produksjonsreglene, er testet mot dem:
 *  - `parseDriveLink` er en tro kopi av `prototypes/google-drive/shared/driveLink.ts`
 *    (paritetstest mot den delte tolkeren);
 *  - `probeRasterFormat` er rastersiden av `src/domain/imageBytes.ts`
 *    (paritetstest mot `probeImageFormat`).
 *
 * Standardhentingen er den foreslåtte bildeløsningens: anonym CORS
 * (`crossorigin="anonymous"`, `credentials: 'omit'`) og `no-referrer`, så
 * nettleseren aldri sender Google-informasjonskapsler eller avslører siden.
 */

/* ---------- Drive-lenker (kopi av shared/driveLink.ts) ---------- */

const DRIVE_FILE_ID = /^[A-Za-z0-9_-]{20,100}$/
const DRIVE_RESOURCE_KEY = /^[A-Za-z0-9_-]{1,100}$/
const DRIVE_HOST = 'drive.google.com'
const DOCS_HOST = 'docs.google.com'
const USERCONTENT_HOST = 'drive.usercontent.google.com'
const LINK_HOSTS = new Set([DRIVE_HOST, DOCS_HOST, USERCONTENT_HOST])
export const LH3_HOST = 'lh3.googleusercontent.com'

export function isDriveFileId(value) {
  return typeof value === 'string' && DRIVE_FILE_ID.test(value)
}

export function isDriveResourceKey(value) {
  return typeof value === 'string' && DRIVE_RESOURCE_KEY.test(value)
}

function refuse(message) {
  return { ok: false, message }
}

function pathSegments(pathname) {
  const trimmed = pathname.replace(/^\/|\/$/g, '')
  if (trimmed === '') return []
  const segments = trimmed.split('/')
  return segments.some((segment) => segment === '') ? null : segments
}

function queryParams(url) {
  const params = new Map()
  for (const [key, value] of url.searchParams) params.set(key, [...(params.get(key) ?? []), value])
  return params
}

function idFromPath(host, segments) {
  if (host === USERCONTENT_HOST) return segments.length === 1 && segments[0] === 'download' ? undefined : null
  if (host === DRIVE_HOST && segments.length === 1 && (segments[0] === 'open' || segments[0] === 'uc')) return undefined
  let rest = segments
  if (rest[0] !== 'file') return null
  rest = rest.slice(1)
  if (rest[0] === 'u' && rest[1] !== undefined && /^\d{1,2}$/.test(rest[1])) rest = rest.slice(2)
  if (rest[0] !== 'd' || rest[1] === undefined) return null
  const [, id, action, ...extra] = rest
  if (extra.length > 0) return null
  if (action !== undefined && !['view', 'preview', 'edit'].includes(action)) return null
  return id ?? null
}

/** `{ ok: true, value: { provider, fileId, resourceKey? } }` eller `{ ok: false, message }`. */
export function parseDriveLink(text) {
  let url
  try {
    url = new URL(String(text).trim())
  } catch {
    return refuse('Dette er ikke en lenke.')
  }
  if (url.protocol !== 'https:') return refuse('Lenken må begynne med https://.')
  if (url.username || url.password || url.port) return refuse('Lenken har en form Slaids ikke godtar.')
  const host = url.hostname.toLowerCase()
  if (!LINK_HOSTS.has(host)) return refuse('Lenken er ikke til Google Drive.')
  const segments = pathSegments(url.pathname)
  if (segments === null) return refuse('Lenken har en form Slaids ikke godtar.')
  const fromPath = idFromPath(host, segments)
  if (fromPath === null) return refuse('Lenken peker ikke på én fil i Google Drive.')
  const params = queryParams(url)
  const ids = [...(fromPath !== undefined ? [fromPath] : []), ...(params.get('id') ?? [])]
  if (ids.length === 0) return refuse('Lenken mangler filens id.')
  if (new Set(ids).size > 1) return refuse('Lenken oppgir flere forskjellige filer.')
  const fileId = ids[0]
  if (!isDriveFileId(fileId)) return refuse('Filens id i lenken er ugyldig.')
  const keys = params.get('resourcekey') ?? []
  if (new Set(keys).size > 1) return refuse('Lenken oppgir flere forskjellige delingsnøkler.')
  const resourceKey = keys[0]
  if (resourceKey !== undefined && !isDriveResourceKey(resourceKey)) return refuse('Delingsnøkkelen i lenken er ugyldig.')
  return { ok: true, value: { provider: 'google-drive', fileId, ...(resourceKey !== undefined ? { resourceKey } : {}) } }
}

/** Kaster hvis referansen ikke er gyldig, så ingen adressebygger kan få en vilkårlig id eller nøkkel. */
export function assertDriveReference(source) {
  if (!source || source.provider !== 'google-drive' || !isDriveFileId(source.fileId)) {
    throw new TypeError('Ugyldig Drive-referanse.')
  }
  if (source.resourceKey !== undefined && !isDriveResourceKey(source.resourceKey)) {
    throw new TypeError('Ugyldig delingsnøkkel.')
  }
  return source
}

function assertWidth(width) {
  if (!Number.isInteger(width) || width < 1 || width > 16383) throw new RangeError('Ugyldig bildebredde.')
}

function withKey(url, source, includeKey) {
  if (includeKey && source.resourceKey !== undefined) url.searchParams.set('resourcekey', source.resourceKey)
  return url.toString()
}

/** Bildeadressen den foreslåtte løsningen bruker (udokumentert). `withKey: false` prøver bevisst uten nøkkel. */
export function lh3Url(source, width, { includeKey = true } = {}) {
  assertDriveReference(source)
  assertWidth(width)
  return withKey(new URL(`https://${LH3_HOST}/d/${source.fileId}=w${width}`), source, includeKey)
}

/** Diagnose: Drives miniatyrbilde-adresse (omdirigerer til lh3, uten CORS på omdirigeringen). */
export function thumbnailUrl(source, width, { includeKey = true } = {}) {
  assertDriveReference(source)
  assertWidth(width)
  const url = new URL(`https://${DRIVE_HOST}/thumbnail`)
  url.searchParams.set('id', source.fileId)
  url.searchParams.set('sz', `w${width}`)
  return withKey(url, source, includeKey)
}

/** Diagnose: nedlastingsadressen (blokkeres for andre nettsider, se rapporten). */
export function usercontentUrl(source, { includeKey = true } = {}) {
  assertDriveReference(source)
  const url = new URL(`https://${USERCONTENT_HOST}/download`)
  url.searchParams.set('id', source.fileId)
  url.searchParams.set('export', 'view')
  return withKey(url, source, includeKey)
}

/** Adresse uten delingsnøkkelens verdi, for logger og lagrede resultater. */
export function redactUrl(text) {
  return String(text).replace(/([?&]resourcekey=)[^&#]*/gi, '$1<skjult>')
}

/* ---------- Bytesjekk (rastersiden av src/domain/imageBytes.ts) ---------- */

function startsWithBytes(bytes, signature, offset = 0) {
  return bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte)
}

function asciiAt(bytes, offset, length) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length))
}

function isAvifBytes(bytes) {
  const brands = new Set(['avif', 'avis'])
  if (asciiAt(bytes, 4, 4) !== 'ftyp') return false
  if (brands.has(asciiAt(bytes, 8, 4))) return true
  const size = bytes.length >= 4 ? ((bytes[0] << 24) >>> 0) + (bytes[1] << 16) + (bytes[2] << 8) + bytes[3] : 0
  const limit = Math.min(size, bytes.length)
  for (let offset = 16; offset + 4 <= limit; offset += 4) {
    if (brands.has(asciiAt(bytes, offset, 4))) return true
  }
  return false
}

/** MIME-typen bytene faktisk har, eller `null` for alt som ikke er et rasterbilde Slaids godtar. */
export function probeRasterFormat(bytes) {
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (asciiAt(bytes, 0, 6) === 'GIF87a' || asciiAt(bytes, 0, 6) === 'GIF89a') return 'image/gif'
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') return 'image/webp'
  if (isAvifBytes(bytes)) return 'image/avif'
  return null
}

/* ---------- Henting med grenser ---------- */

/** Samme øvre grense som en lagret fil (`MAX_ASSET_BYTES`), og et tidsavbrudd. */
export const FETCH_LIMITS = { timeoutMs: 20000, maxBytes: 25 * 1024 * 1024 }

/**
 * Hent bildebytes med anonym CORS og `no-referrer`, og si hva som skjedde.
 *
 * Kategorier: `ok`, `not-found` (404/410), `denied` (401/403), `not-image`
 * (svar uten rasterbytes, f.eks. HTML eller video), `http-error` (annen status),
 * `network-unknown` (nettleseren fikk ikke lese svaret – nettverksfeil, CORS
 * eller et feilsvar uten CORS-hode; **ikke** bevis for at filen mangler),
 * `timeout` og `too-large`. lh3 svarer på ukjente filer med 500 uten CORS-hode,
 * så i nettleseren blir en manglende fil alltid `network-unknown`.
 */
export async function fetchImageBytes(url, { timeoutMs = FETCH_LIMITS.timeoutMs, maxBytes = FETCH_LIMITS.maxBytes, credentials = 'omit', referrerPolicy = 'no-referrer' } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const started = Date.now()
  const done = (result) => ({ ...result, credentials, ms: Date.now() - started })
  try {
    let response
    try {
      response = await fetch(url, { mode: 'cors', credentials, referrerPolicy, signal: controller.signal })
    } catch (error) {
      return done({ category: controller.signal.aborted ? 'timeout' : 'network-unknown', detail: String(error?.message ?? error) })
    }
    const contentType = response.headers.get('content-type')
    if (!response.ok) {
      const category = response.status === 404 || response.status === 410 ? 'not-found' : response.status === 401 || response.status === 403 ? 'denied' : 'http-error'
      return done({ category, status: response.status, contentType })
    }
    const declared = Number(response.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > maxBytes) {
      controller.abort()
      return done({ category: 'too-large', status: response.status, contentType })
    }
    const reader = response.body.getReader()
    const chunks = []
    let total = 0
    for (;;) {
      let part
      try {
        part = await reader.read()
      } catch (error) {
        return done({ category: controller.signal.aborted ? 'timeout' : 'network-unknown', status: response.status, detail: String(error?.message ?? error) })
      }
      if (part.done) break
      total += part.value.length
      if (total > maxBytes) {
        controller.abort()
        return done({ category: 'too-large', status: response.status, contentType })
      }
      chunks.push(part.value)
    }
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    const mimeType = probeRasterFormat(bytes)
    if (!mimeType) return done({ category: 'not-image', status: response.status, contentType, byteLength: total })
    return done({ category: 'ok', status: response.status, contentType, mimeType, byteLength: total, bytes })
  } finally {
    clearTimeout(timer)
  }
}

/** `data:`-adresse av kontrollerte bytes, slik PDF-eksporten bruker lagrede filer. */
export function bytesToDataUrl(bytes, mimeType) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${mimeType};base64,${btoa(binary)}`
}

/* ---------- Lasting og dekoding ---------- */

/**
 * Last en adresse i et `<img>` og vent til den faktisk er dekodet.
 * `state`: `decoded`, `load-error` (error-hendelse), `decode-error` (lastet,
 * men `decode()` feilet eller ingen størrelse) eller `timeout`.
 * `sendsCookies` sier om nettleseren sendte Google-informasjonskapsler.
 */
export function loadImage(src, { crossOrigin = 'anonymous', referrerPolicy = 'no-referrer', timeoutMs = FETCH_LIMITS.timeoutMs } = {}) {
  return new Promise((resolve) => {
    const img = new Image()
    if (crossOrigin) img.crossOrigin = crossOrigin
    if (referrerPolicy) img.referrerPolicy = referrerPolicy
    const sendsCookies = !crossOrigin || crossOrigin === 'use-credentials'
    const started = Date.now()
    let settled = false
    const finish = (state, extra = {}) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ state, sendsCookies, ms: Date.now() - started, img, ...extra })
    }
    const timer = setTimeout(() => finish('timeout'), timeoutMs)
    img.addEventListener('error', () => finish('load-error'), { once: true })
    img.addEventListener('load', () => {
      img.decode().then(
        () => (img.naturalWidth > 0 && img.naturalHeight > 0 ? finish('decoded', { width: img.naturalWidth, height: img.naturalHeight }) : finish('decode-error')),
        () => finish('decode-error'),
      )
    }, { once: true })
    img.src = src
  })
}

/** Om bildet kan tegnes og leses tilbake (lerretet blir ikke «tainted»). */
export function canvasReadable(img) {
  const canvas = document.createElement('canvas')
  canvas.width = 8
  canvas.height = 8
  try {
    canvas.getContext('2d').drawImage(img, 0, 0, 8, 8)
    canvas.toDataURL()
    return true
  } catch {
    return false
  }
}

/* ---------- Beskjæring og pikselsammenligning ---------- */

/** Samme regnestykke som `object-fit: cover` + `object-position` (se `src/domain/imageGeometry.ts`). */
export function coverSourceRect(natural, frame, focus) {
  const scale = Math.max(frame.width / natural.width, frame.height / natural.height)
  const width = frame.width / scale
  const height = frame.height / scale
  return { x: (natural.width - width) * focus.x, y: (natural.height - height) * focus.y, width, height }
}

/** Tegn `source` beskåret som i et bildepanel inn i `rect` på `ctx`. */
export function drawCover(ctx, source, natural, rect, focus) {
  const src = coverSourceRect(natural, rect, focus)
  ctx.drawImage(source, src.x, src.y, src.width, src.height, rect.x, rect.y, rect.width, rect.height)
}

/** Gjennomsnittlige RGB-verdier i et rutenett av punkter inne i `rect` (kantene utelatt: hjørner og kantutjevning). */
export function sampleGrid(ctx, rect, { grid = 24, inset = 0.12 } = {}) {
  const x0 = rect.x + rect.width * inset
  const y0 = rect.y + rect.height * inset
  const w = rect.width * (1 - 2 * inset)
  const h = rect.height * (1 - 2 * inset)
  const data = ctx.getImageData(Math.floor(x0), Math.floor(y0), Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h))).data
  const width = Math.max(1, Math.floor(w))
  const height = Math.max(1, Math.floor(h))
  const samples = []
  for (let j = 0; j < grid; j += 1) {
    for (let i = 0; i < grid; i += 1) {
      const px = Math.min(width - 1, Math.floor(((i + 0.5) / grid) * width))
      const py = Math.min(height - 1, Math.floor(((j + 0.5) / grid) * height))
      const o = (py * width + px) * 4
      samples.push([data[o], data[o + 1], data[o + 2]])
    }
  }
  return samples
}

/** Gjennomsnittlig absolutt forskjell per kanal (0–255) mellom to like store utvalg. */
export function meanDifference(a, b) {
  let sum = 0
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i][0] - b[i][0]) + Math.abs(a[i][1] - b[i][1]) + Math.abs(a[i][2] - b[i][2])
  return sum / (a.length * 3)
}

/** Grense for «samme innhold». Omskalering og html-to-image gir små avvik; et annet bilde gir store. */
export const MATCH_TOLERANCE = 10
/** Det forventede bildet må skille seg minst så mye fra en tom ramme, ellers er sammenligningen ikke avgjørende. */
export const DISTINCT_MIN = 3 * MATCH_TOLERANCE

/**
 * Sammenlign et område i et ferdig rasterisert lerret med det forventede
 * innholdet. `expected` og `blank` er utvalg av samme punkter. Svar:
 * `match` (innholdet er der), `mismatch` (noe annet er tegnet) eller
 * `inconclusive` (det forventede bildet ligner for mye på en tom ramme til at
 * testen kan skille dem).
 */
export function judgeRegion(actual, expected, blank) {
  const difference = meanDifference(actual, expected)
  const distinctness = meanDifference(expected, blank)
  if (distinctness < DISTINCT_MIN) return { verdict: 'inconclusive', difference, distinctness }
  return { verdict: difference <= MATCH_TOLERANCE ? 'match' : 'mismatch', difference, distinctness }
}

/** Forventet utvalg: de kontrollerte bytene dekodet og tegnet med samme utsnitt, i samme pikselstørrelse. */
export async function expectedSamples(bytes, mimeType, frame, focus, pixelRatio) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(frame.width * pixelRatio)
  canvas.height = Math.round(frame.height * pixelRatio)
  const ctx = canvas.getContext('2d')
  drawCover(ctx, bitmap, { width: bitmap.width, height: bitmap.height }, { x: 0, y: 0, width: canvas.width, height: canvas.height }, focus)
  bitmap.close()
  return sampleGrid(ctx, { x: 0, y: 0, width: canvas.width, height: canvas.height })
}

/** Utvalg av en ensfarget flate (den tomme rammen) i samme rutenett. */
export function solidSamples(color, grid = 24) {
  return Array.from({ length: grid * grid }, () => color)
}
// ==== END kontrollCore.mjs ====
