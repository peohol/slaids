/**
 * Skriftvelgerens eksempler: hver familie vist i seg selv, uten å hente fonten.
 *
 * Velgeren har nesten to tusen familier. Å laste dem som dekket gjør
 * (`ui/fonts.ts`, alle vektene og symbolfonten) ville vært flere hundre
 * megabyte. Et eksempel trenger bare tegnene i navnet og i prøveteksten, i
 * vanlig vekt, og Google lager en slik fil på noen få kilobyte (`&text=`).
 *
 * Eksempelfilen registreres under et eget navn (`slaids-sample-<id>`), ikke
 * familiens. En flate med bare noen få tegn under det ekte navnet ville ellers
 * blitt brukt i dekket også, og alle andre tegn falt til reservefonten.
 *
 * Bare rader som er synlige ber om eksempelet, høyst `CONCURRENCY` om gangen;
 * en rad som rulles ut av syne før den fikk plass, trekker seg fra køen. Et
 * eksempel lastes én gang per økt. Et som feilet, kan prøves igjen.
 */

import { googleFontSampleHref, type FontOption } from '../domain/fonts'

/** Prøveteksten under hvert navn: vanlig norsk, med æ, ø og å. */
export const FONT_SAMPLE_TEXT = 'Blåbærsyltetøy på Ærøya – 2026'

/**
 * Prøvetekst i andre skriftsystemer, for fonter som filtreres fram for dem
 * eller som ikke har latinske bokstaver i det hele tatt. Et skriftsystem uten
 * tekst her vises med den norske.
 */
const SCRIPT_SAMPLES: Readonly<Record<string, string>> = {
  cyrillic: 'Съешь же ещё этих мягких булок',
  greek: 'Γαζίες καὶ μυρτιὲς δὲν θὰ βρῶ',
  vietnamese: 'Tiếng Việt có dấu – 2026',
  arabic: 'نص عربي للعرض ٢٠٢٦',
  hebrew: 'טקסט לדוגמה בעברית',
  japanese: 'いろはにほへと 日本語の文章',
  korean: '다람쥐 헌 쳇바퀴에 타고파',
  'chinese-simplified': '永和九年，岁在癸丑',
  'chinese-traditional': '永和九年，歲在癸丑',
  'chinese-hongkong': '永和九年，歲在癸丑',
  thai: 'เป็นมนุษย์สุดประเสริฐเลิศคุณค่า',
  devanagari: 'ऋषियों को सताने वाले',
  bengali: 'বাংলা লেখার নমুনা',
  tamil: 'தமிழ் எழுத்து மாதிரி',
}

/**
 * Teksten en rad viser: skriftsystemet det filtreres på, om fonten har det;
 * ellers norsk, om fonten har latinske bokstaver; ellers dens eget.
 */
export function fontSampleText(font: FontOption, subset?: string): string {
  if (subset && font.subsets.includes(subset) && SCRIPT_SAMPLES[subset]) return SCRIPT_SAMPLES[subset]
  if (font.subsets.includes('latin')) return FONT_SAMPLE_TEXT
  const own = font.subsets.find((entry) => SCRIPT_SAMPLES[entry])
  return own ? SCRIPT_SAMPLES[own] : FONT_SAMPLE_TEXT
}

/** Hver prøvetekst får et fast nummer, så en familie kan ha flere eksempler. */
const textNumbers = new Map<string, number>()
function sampleKey(font: FontOption, text: string): string {
  let number = textNumbers.get(text)
  if (number === undefined) {
    number = textNumbers.size
    textNumbers.set(text, number)
  }
  return `${font.id}-${number}`
}

const CONCURRENCY = 4
const TIMEOUT_MS = 10_000
/** Google peker eksempelfilene hit og ingen andre steder; se `fonts/inlineFaces.ts`. */
const FONT_FILE = /url\((https:\/\/fonts\.gstatic\.com\/[^)\s'"]+)\)/

export type FontSampleState = 'idle' | 'loading' | 'ready' | 'failed'

interface Entry {
  state: FontSampleState
  listeners: Set<() => void>
  wanted: number
}

const entries = new Map<string, Entry>()
const queue: { key: string; run: () => void }[] = []
let active = 0

function entryFor(id: string): Entry {
  let entry = entries.get(id)
  if (!entry) {
    entry = { state: 'idle', listeners: new Set(), wanted: 0 }
    entries.set(id, entry)
  }
  return entry
}

function setState(id: string, state: FontSampleState): void {
  const entry = entryFor(id)
  entry.state = state
  for (const listener of entry.listeners) listener()
}

/** Navnet eksempelet er registrert under. Lokale fonter vises i sin egen stabel. */
export function fontSampleFamily(font: FontOption, text: string): string {
  return font.webFont ? `'slaids-sample-${sampleKey(font, text)}'` : font.stack
}

async function loadSample(font: FontOption, text: string): Promise<void> {
  const family = font.webFont
  if (!family || typeof document === 'undefined' || !document.fonts || typeof FontFace === 'undefined') {
    throw new Error('ingen fontlasting her')
  }
  // Tidsfristen gjelder hele lastingen, også fontfilen: en fil som henger,
  // skal gi «Prøv igjen» og frigjøre plassen i køen, ikke stå og laste.
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error('eksempelet brukte for lang tid'))
    }, TIMEOUT_MS)
  })
  const load = async (): Promise<FontFace> => {
    const href = googleFontSampleHref(family, `${font.label}${text}`)
    const response = await fetch(href, { signal: controller.signal })
    if (!response.ok) throw new Error(`stilarket svarte ${response.status}`)
    const url = FONT_FILE.exec(await response.text())?.[1]
    if (!url) throw new Error('stilarket hadde ingen fontfil')
    const face = new FontFace(`slaids-sample-${sampleKey(font, text)}`, `url(${url})`)
    return face.load()
  }
  try {
    const face = await Promise.race([load(), expired])
    document.fonts.add(face)
  } finally {
    clearTimeout(timer)
  }
}

function pump(): void {
  while (active < CONCURRENCY && queue.length > 0) {
    const next = queue.shift()
    if (!next) return
    next.run()
  }
}

function enqueue(font: FontOption, text: string): void {
  const key = sampleKey(font, text)
  setState(key, 'loading')
  queue.push({
    key,
    run: () => {
      // Rullet ut av syne mens den ventet: ingen grunn til å hente den nå.
      if (entryFor(key).wanted === 0) {
        setState(key, 'idle')
        return
      }
      active += 1
      loadSample(font, text)
        .then(() => setState(key, 'ready'))
        .catch(() => setState(key, 'failed'))
        .finally(() => {
          active -= 1
          pump()
        })
    },
  })
  pump()
}

/**
 * Be om eksempelet til en synlig rad. Svaret er en funksjon som trekker
 * ønsket tilbake når raden ikke lenger vises.
 */
export function wantFontSample(font: FontOption, text: string): () => void {
  const key = sampleKey(font, text)
  const entry = entryFor(key)
  entry.wanted += 1
  if (!font.webFont) setState(key, 'ready')
  else if (entry.state === 'idle') enqueue(font, text)
  return () => {
    entry.wanted = Math.max(0, entry.wanted - 1)
    if (entry.wanted === 0) {
      const index = queue.findIndex((item) => item.key === key)
      if (index !== -1) {
        queue.splice(index, 1)
        setState(key, 'idle')
      }
    }
  }
}

/** Et eksempel som feilet, kan prøves igjen. */
export function retryFontSample(font: FontOption, text: string): void {
  if (entryFor(sampleKey(font, text)).state === 'failed') enqueue(font, text)
}

export function fontSampleState(font: FontOption, text: string): FontSampleState {
  return entries.get(sampleKey(font, text))?.state ?? 'idle'
}

export function subscribeFontSample(font: FontOption, text: string, listener: () => void): () => void {
  const entry = entryFor(sampleKey(font, text))
  entry.listeners.add(listener)
  return () => entry.listeners.delete(listener)
}

/** Test seam: start from nothing. */
export function resetFontSamplesForTest(): void {
  entries.clear()
  textNumbers.clear()
  queue.length = 0
  active = 0
}
