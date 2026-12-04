/**
 * Web font loading, with readiness as a promise.
 *
 * A font is not a cosmetic choice here: it decides how much text fits, and the
 * fit gate answers that by measuring the real DOM. So the order matters. If a
 * theme change is measured while the browser is still drawing the fallback,
 * the answer describes a font nobody will end up looking at — the web font
 * arrives a moment later, the metrics change, and content that was measured as
 * fitting is quietly clipped.
 *
 * Everything here therefore reports when a family is *usable*, not when it was
 * *requested*: the stylesheet has loaded, the faces are downloaded, and
 * `document.fonts.check()` agrees. A family that fails or hangs is reported as
 * unavailable and forgotten, so a later attempt can try again rather than
 * inheriting a false "loaded" flag.
 *
 * Only families a presentation actually uses are requested: a deck set in the
 * system stack asks for nothing. A guaranteed web-font stylesheet carries both
 * the authored family and the controlled symbol fallback declared in
 * `domain/fonts.ts`.
 */

import { findFontByFamily, googleFontsHref, webFontSpecs, webFontsFor } from '../domain/fonts'
import { fontCoverageText } from './fontSamples'

/**
 * How long to wait for a family before calling it unavailable.
 *
 * A hung request must not leave the editor waiting forever: without a deadline
 * a font chooser that never answers is indistinguishable from a broken app.
 */
const FONT_TIMEOUT_MS = 8000

/**
 * Hvor mange ganger en familie lastes og kontrolleres før den regnes som
 * utilgjengelig. Se `loadFamily`.
 */
const LOAD_ROUNDS = 5

export interface FontLoadOutcome {
  /** Families that are downloaded and usable for measurement. */
  ready: string[]
  /** Families that could not be loaded — network, blocking, or timeout. */
  failed: string[]
}

/** Families whose complete face set is confirmed usable, keyed by authored family. */
const usable = new Set<string>()
/**
 * Tegnene som er bekreftet lastet for hver familie.
 *
 * Google deler en familie i filer etter tegnområde (`unicode-range`). Et
 * `load()` uten tekst laster bare filen for mellomrom – for en latinsk font den
 * latinske, for en khmer-font kanskje ingen av dem som trengs. Derfor lastes og
 * kontrolleres alltid tegnene fonten er laget for (`fontCoverageText`) og
 * tegnene som faktisk skal tegnes, når de er kjent.
 */
const coveredText = new Map<string, Set<string>>()
/** Stilark som har lastet. */
const loadedSheets = new WeakSet<HTMLLinkElement>()
/** In-flight (or settled-successful) loads, so concurrent callers share one request. */
const pending = new Map<string, Promise<boolean>>()

/** De ulike tegnene i teksten, uten mellomrom og linjeskift. */
function characters(text: string): string[] {
  return [...new Set(text.replace(/\s+/g, ''))]
}

/** Tegnene familien trenger som ikke er bekreftet lastet ennå. */
function missingText(family: string, text: string): string {
  const font = findFontByFamily(family)
  const wanted = characters(`${font ? fontCoverageText(font) : ''}${text}`)
  const covered = coveredText.get(family)
  return wanted.filter((char) => !covered?.has(char)).join('')
}

function injectStylesheet(family: string): HTMLLinkElement {
  if (!document.querySelector('link[data-slaids-font-preconnect]')) {
    const preconnect = document.createElement('link')
    preconnect.rel = 'preconnect'
    preconnect.href = 'https://fonts.gstatic.com'
    preconnect.crossOrigin = 'anonymous'
    preconnect.setAttribute('data-slaids-font-preconnect', '')
    document.head.appendChild(preconnect)
  }

  const existing = [...document.querySelectorAll<HTMLLinkElement>('link[data-slaids-font]')].find(
    (link) => link.getAttribute('data-slaids-font') === family,
  )
  if (existing) return existing

  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.setAttribute('data-slaids-font', family)
  link.href = googleFontsHref(family)
  document.head.appendChild(link)
  return link
}

/** Resolves once the stylesheet for this family has loaded, or rejects. */
function stylesheetReady(link: HTMLLinkElement): Promise<void> {
  // `sheet` is populated only for a stylesheet that has actually loaded, which
  // is how a link element reused across calls reports "already there". Et
  // stilark vi selv har sett laste, huskes også: en senere lasting av nye tegn
  // for samme familie skal ikke vente på en hendelse som allerede har skjedd.
  if (link.sheet || loadedSheets.has(link)) return Promise.resolve()
  return new Promise((resolve, reject) => {
    link.addEventListener(
      'load',
      () => {
        loadedSheets.add(link)
        resolve()
      },
      { once: true },
    )
    link.addEventListener('error', () => reject(new Error('stylesheet')), { once: true })
  })
}

/**
 * Last flatene for akkurat denne teksten, og svar om de er der.
 *
 * Google deler en familie i filer etter tegnområde, så det er teksten som
 * avgjør hvilke filer som trengs: `load()` uten tekst laster bare filen for
 * mellomrom. En flate som ikke dekker noen av tegnene, lastes ikke og teller
 * ikke. Uten tekst velger nettleseren, slik den alltid har gjort. Brukes også
 * av PDF-eksporten, med teksten siden faktisk tegner.
 */
export async function facesReady(fonts: FontFaceSet, specs: readonly string[], text: string): Promise<boolean> {
  const sample = text === '' ? undefined : text
  await Promise.all(specs.map((spec) => fonts.load(spec, sample)))
  return specs.every((spec) => fonts.check(spec, sample))
}

async function loadFamily(family: string, text: string): Promise<boolean> {
  if (typeof document === 'undefined') return false
  const link = injectStylesheet(family)
  await stylesheetReady(link)

  const fonts = document.fonts
  // Without the CSS Font Loading API there is nothing to wait for and nothing
  // to verify; the stylesheet is as far as this environment goes.
  if (!fonts) return true

  const specs = webFontSpecs([family]).map(({ spec }) => spec)
  /*
   * Lastet og kontrollert, og lastet på nytt så lenge kontrollen sier nei.
   *
   * Hver families stilark har sin egen kopi av den delte symbolfonten. Kommer
   * stilarket for en annen familie mens denne lastes, legger det til flater for
   * symbolfonten som ennå ikke er ferdige, og `check()` svarer nei for dem –
   * selv om alt denne familien ba om, er lastet og kan brukes. Da ble fonten
   * meldt som utilgjengelig uten grunn. Et nytt `load()` venter også på de nye
   * flatene. En flate som ikke kan lastes, avviser `load()`, og fristen over
   * gjelder hele løkken; rundene er begrenset bare så et `check()` som aldri
   * sier ja, ikke kan gå i ring.
   */
  for (let round = 0; round < LOAD_ROUNDS; round += 1) {
    if (await facesReady(fonts, specs, text)) return true
  }
  return false
}

function withTimeout(work: Promise<boolean>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms)
    work
      .then((value) => resolve(value))
      .catch(() => resolve(false))
      .finally(() => clearTimeout(timer))
  })
}

/**
 * Make sure every web font these stacks name is downloaded and usable.
 *
 * Resolves when there is nothing left to wait for, listing what worked and what
 * did not. System stacks resolve immediately and touch the network not at all.
 *
 * `text` er teksten som skal tegnes, om den er kjent (for eksempel dekkets
 * tekst): da ventes det også på filene for akkurat de tegnene, ikke bare for
 * dem fonten er laget for. En familie som allerede har alle tegnene, svarer
 * straks.
 */
export function ensureWebFonts(stacks: readonly string[], text = ''): Promise<FontLoadOutcome> {
  const families = webFontsFor(stacks)
  if (families.length === 0 || typeof document === 'undefined') {
    return Promise.resolve({ ready: [], failed: [] })
  }

  const loads = families.map((family) => {
    const missing = missingText(family, text)
    if (usable.has(family) && missing === '') return Promise.resolve(true)
    const key = `${family}\u0000${missing}`
    let load = pending.get(key)
    if (!load) {
      load = withTimeout(loadFamily(family, missing), FONT_TIMEOUT_MS).then((ok) => {
        pending.delete(key)
        if (ok) {
          usable.add(family)
          const covered = coveredText.get(family) ?? new Set<string>()
          for (const char of missing) covered.add(char)
          coveredText.set(family, covered)
        }
        return ok
      })
      pending.set(key, load)
    }
    return load
  })

  return Promise.all(loads).then((results) => {
    const outcome: FontLoadOutcome = { ready: [], failed: [] }
    results.forEach((ok, index) => {
      ;(ok ? outcome.ready : outcome.failed).push(families[index])
    })
    return outcome
  })
}

/**
 * Om hver webfont i stablene allerede kan tegne teksten, uten å vente: familien
 * er lastet, og hvert tegn i teksten er bekreftet. Et nytt tegn i samme familie
 * er ikke klart før filen for det er lastet.
 */
export function webFontsReady(stacks: readonly string[], text = ''): boolean {
  return webFontsFor(stacks).every((family) => usable.has(family) && missingText(family, text) === '')
}

/** Test seam: forget what has been loaded so a case can start from nothing. */
export function resetWebFontsForTest(): void {
  usable.clear()
  coveredText.clear()
  pending.clear()
}
