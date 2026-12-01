/**
 * Hvor den isolerte avspillingsverten for video bor (§ 26.1, 1A.0).
 *
 * Verten må ligge på en annen origin enn Slaids selv. Det er det som gjør at
 * Googles API-kode som kjører der, ikke kan lese Slaids' dokument, delingslenke,
 * innlogging eller lagring. En sandkasse uten samme-origin-rettigheter på
 * Slaids' egen adresse er ikke nok: YouTube-spilleren inne i den arver
 * sandkassen og virker ikke (verifisert ved 1A.0).
 *
 * Adressen settes ved bygging med `VITE_VIDEO_PLAYER_ORIGIN`, f.eks.
 * `https://video.slaids.no`. Er den ikke satt, eller er den ugyldig eller lik
 * appens egen origin, spiller Slaids ikke av video inne i appen; plassholderen
 * tilbyr da bare «Åpne i YouTube». Det er det trygge standardvalget, aldri en
 * løsere isolasjon.
 */

export const VIDEO_PLAYER_ORIGIN_VAR = 'VITE_VIDEO_PLAYER_ORIGIN'

/** Stien til vertssiden, på vertens origin. */
export const VIDEO_PLAYER_PATH = '/video-player.html'

function readEnv(): string {
  const env = import.meta.env as Record<string, unknown> | undefined
  const value = env?.[VIDEO_PLAYER_ORIGIN_VAR]
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * En konfigurert origin slik den kan brukes: https, eller http bare for lokal
 * utvikling, uten sti, brukerinfo, spørring eller fragment. Ellers `null`.
 */
export function parsePlayerOrigin(value: string): string | null {
  if (value === '') return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null
  if (url.username || url.password || url.search || url.hash) return null
  if (url.pathname !== '/' && url.pathname !== '') return null
  return url.origin
}

/** Den konfigurerte verts-originen, uansett hvor appen kjører. */
export function configuredPlayerOrigin(): string | null {
  return parsePlayerOrigin(readEnv())
}

/**
 * Verts-originen appen kan bruke herfra, eller `null` når video ikke kan spilles
 * av inne i appen. Lik appens egen origin regnes som ikke satt.
 */
export function videoPlayerOrigin(appOrigin: string = globalThis.location?.origin ?? ''): string | null {
  const origin = configuredPlayerOrigin()
  return origin && origin !== appOrigin ? origin : null
}

/** Om denne siden er lastet på avspillingsvertens origin, der appen ikke skal kjøre. */
export function isPlayerOriginPage(appOrigin: string = globalThis.location?.origin ?? ''): boolean {
  return configuredPlayerOrigin() === appOrigin
}
