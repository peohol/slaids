/**
 * Reservefonter for serverens Chromium.
 *
 * Chromium-pakken Vercel-funksjonen bruker (`@sparticuz/chromium`), har bare
 * Open Sans som systemfont. Dekkets egne webfonter bygges inn i dokumentet,
 * men tegn ingen av dem har, faller tilbake til systemfontene – og på serveren
 * finnes det da ingen emoji og nesten ingen matematiske tegn. 🌿 i en tittel
 * ble borte, og senket «ᵢ» ble en tom boks, både i PDF-en og i agentenes
 * forhåndsvisninger. På en vanlig datamaskin har operativsystemet slike fonter.
 *
 * Her hentes de samme reservefontene operativsystemene har, fra Google Fonts,
 * og legges i mappen Chromiums fontoppsett leser, før nettleseren startes. De
 * blir dermed vanlige systemfonter for reservetegn, uten at temaenes
 * fontlister endres. Hentingen skjer én gang per kald start; en fil som alt
 * ligger der, hentes ikke igjen. Feiler den, startes nettleseren likevel, og
 * bare de berørte tegnene mangler – som før.
 */

import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Fargeemoji og matematiske tegn, i den rekkefølgen de er viktigst. */
export const SERVER_FALLBACK_FONT_FAMILIES = ['Noto Color Emoji', 'Noto Sans Math'] as const

/** Miljøvariabel som peker på en mappe fontoppsettet leser (tester og lokal kjøring). */
export const FALLBACK_FONT_DIR_VAR = 'SLAIDS_FALLBACK_FONT_DIR'

const FONT_FILE_ORIGIN = 'https://fonts.gstatic.com/'
const FETCH_TIMEOUT_MS = 15_000
/**
 * En klient Google ikke kjenner, får hele fonten som én TrueType-fil, som er
 * det fontoppsettet kan lese (det leser ikke `woff2`).
 */
const TRUETYPE_UA = 'Slaids/1.0'

export async function installFallbackFonts(
  directory: string,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<string[]> {
  try {
    await mkdir(directory, { recursive: true })
  } catch (error) {
    // En mappe som ikke kan lages, er som en henting som feilet: nettleseren
    // starter likevel, uten reservefontene.
    console.warn(`slaids-render: kunne ikke lage fontmappen ${directory}`, error)
    return [...SERVER_FALLBACK_FONT_FAMILIES]
  }
  // Svarene kommer i den rekkefølgen hentingene blir ferdige; de som feilet,
  // gis tilbake i den faste rekkefølgen, så svaret ikke avhenger av tilfeldig tidsbruk.
  const installed = await Promise.all(
    SERVER_FALLBACK_FONT_FAMILIES.map(async (family): Promise<boolean> => {
      const target = join(directory, `slaids-${family.toLowerCase().replace(/\s+/g, '-')}.ttf`)
      // Skrives ferdig ved siden av og flyttes på plass i ett steg, så en fil
      // som ligger der, alltid er hel.
      const partial = `${target}.${process.pid}.${Date.now()}.part`
      try {
        if ((await stat(target).catch(() => null))?.size) return true
        const css = await (await request(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}`, fetchImpl)).text()
        const url = /url\((https:\/\/[^)]+\.ttf)\)/.exec(css)?.[1]
        if (!url || !url.startsWith(FONT_FILE_ORIGIN)) throw new Error('fant ingen TrueType-fil')
        const bytes = new Uint8Array(await (await request(url, fetchImpl)).arrayBuffer())
        if (bytes.byteLength === 0) throw new Error('fontfilen var tom')
        await writeFile(partial, bytes)
        await rename(partial, target)
        return true
      } catch (error) {
        await rm(partial, { force: true }).catch(() => undefined)
        console.warn(`slaids-render: kunne ikke hente reservefonten ${family}`, error)
        return false
      }
    }),
  )
  return SERVER_FALLBACK_FONT_FAMILIES.filter((_, index) => !installed[index])
}

async function request(url: string, fetchImpl: typeof globalThis.fetch): Promise<Response> {
  const response = await fetchImpl(url, {
    headers: { 'User-Agent': TRUETYPE_UA },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`${url} svarte ${response.status}.`)
  return response
}
