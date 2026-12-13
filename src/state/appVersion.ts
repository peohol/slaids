/**
 * Oppdager at en nyere versjon av Slaids er utrullet mens fanen står åpen
 * (sak #261).
 *
 * En åpen fane kjører koden den ble lastet med. Etter en ny utrulling finnes
 * ikke lenger filene den henter ved behov (bildebehandlingens arbeider, PDF-
 * eksporten, lokal filopprydding): nettstedet svarer 404 på de gamle navnene.
 * Fanen kan heller ikke åpne en presentasjon lagret i et nyere format.
 *
 * Derfor sammenligner fanen versjonen den ble bygget som (`<meta>` i siden)
 * med den som er ute (`version.json`), når fanen får fokus og når en del av
 * appen ikke kan lastes. Er de ulike, viser appen et varsel med «Last inn på
 * nytt» (`UpdateNotice`), som bare tilbys når alt er lagret. Appen laster
 * aldri inn på nytt av seg selv. Feil fra moduler som ikke kan hentes, får en
 * melding brukeren forstår (`loadAppModule`).
 */

import { create } from 'zustand'
import { APP_VERSION_FILE, APP_VERSION_META, parseAppVersionFile } from './appVersionFile'

/** Minste tid mellom to sjekker som utløses av at fanen får fokus. */
export const VERSION_CHECK_INTERVAL_MS = 5 * 60_000

export const APP_UPDATED_MESSAGE =
  'Slaids er oppdatert siden siden ble åpnet. Last inn siden på nytt for å bruke denne funksjonen.'
export const MODULE_UNAVAILABLE_MESSAGE =
  'Kunne ikke hente en del av Slaids. Sjekk nettforbindelsen og prøv igjen.'

interface AppVersionState {
  /** En nyere versjon er ute enn den fanen kjører. */
  outdated: boolean
  /** Varselet er lagt bort. Det kommer tilbake når en funksjon ikke kan lastes. */
  dismissed: boolean
  dismiss: () => void
}

export const useAppVersion = create<AppVersionState>((set) => ({
  outdated: false,
  dismissed: false,
  dismiss: () => set({ dismissed: true }),
}))

export interface VersionCheckSources {
  /** Versjonen fanen kjører; `null` når siden ikke er et bygg (utvikling, tester). */
  current: string | null
  /** Versjonen som er ute; `null` når den ikke kan leses. */
  fetchLatest: () => Promise<string | null>
  now?: () => number
}

export interface VersionCheck {
  /** Sjekker nå. Svarer `true` når en nyere versjon er ute. */
  check: () => Promise<boolean>
  /** Sjekker bare når det er gått en stund siden forrige sjekk. */
  checkIfDue: () => Promise<boolean>
}

export function createVersionCheck({ current, fetchLatest, now = Date.now }: VersionCheckSources): VersionCheck {
  let lastCheck = Number.NEGATIVE_INFINITY
  let inflight: Promise<boolean> | null = null

  const run = async (): Promise<boolean> => {
    lastCheck = now()
    try {
      const latest = await fetchLatest()
      if (latest === null || latest === current) return false
      useAppVersion.setState({ outdated: true })
      return true
    } catch {
      // Uten nett eller svar vet vi ingenting; neste fokus prøver igjen.
      return false
    }
  }

  const check = (): Promise<boolean> => {
    if (current === null) return Promise.resolve(false)
    if (useAppVersion.getState().outdated) return Promise.resolve(true)
    inflight ??= run().finally(() => {
      inflight = null
    })
    return inflight
  }

  return {
    check,
    checkIfDue: () =>
      now() - lastCheck >= VERSION_CHECK_INTERVAL_MS ? check() : Promise.resolve(useAppVersion.getState().outdated),
  }
}

function currentVersion(): string | null {
  if (typeof document === 'undefined') return null
  return document.querySelector<HTMLMetaElement>(`meta[name="${APP_VERSION_META}"]`)?.content || null
}

async function fetchLatestVersion(): Promise<string | null> {
  const response = await fetch(`${import.meta.env.BASE_URL}${APP_VERSION_FILE}`, { cache: 'no-store' })
  if (!response.ok) return null
  return parseAppVersionFile(await response.json().catch(() => null))
}

let appCheck: VersionCheck | null = null
/** Appens egen sjekk, laget første gang den trengs, når siden er lastet. */
function appVersionCheck(): VersionCheck {
  appCheck ??= createVersionCheck({ current: currentVersion(), fetchLatest: fetchLatestVersion })
  return appCheck
}

/** Sjekker nå om en nyere versjon er ute, og viser varselet igjen i så fall. */
export async function checkForNewVersion(): Promise<boolean> {
  const updated = await appVersionCheck().check()
  if (updated) useAppVersion.setState({ dismissed: false })
  return updated
}

/**
 * Feilen å vise når en del av appen ikke kunne hentes: at Slaids er oppdatert
 * når det er grunnen, ellers at nettet sviktet. Aldri nettleserens tekniske
 * melding med filnavn.
 */
export async function moduleLoadError(cause?: unknown): Promise<Error> {
  const updated = await checkForNewVersion()
  return new Error(updated ? APP_UPDATED_MESSAGE : MODULE_UNAVAILABLE_MESSAGE, { cause })
}

/**
 * Henter en modul som lastes ved behov, som `loadAppModule(() => import('./x'))`.
 * Feiler hentingen, kastes feilen fra `moduleLoadError`.
 */
export async function loadAppModule<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    throw await moduleLoadError(error)
  }
}

/** Laster siden inn på nytt. Et objekt, så testene kan følge kallet. */
export const appPage = {
  reload: (): void => window.location.reload(),
}

/**
 * Følger med på versjonen så lenge appen er åpen: når fanen får fokus eller
 * blir synlig igjen, og når Vite melder at en modul ikke kunne lastes.
 * Returnerer en funksjon som stopper.
 */
export function watchAppVersion(): () => void {
  const onFocus = (): void => {
    if (document.visibilityState === 'visible') void appVersionCheck().checkIfDue()
  }
  const onPreloadError = (): void => {
    void checkForNewVersion()
  }
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onFocus)
  window.addEventListener('vite:preloadError', onPreloadError)
  return () => {
    window.removeEventListener('focus', onFocus)
    document.removeEventListener('visibilitychange', onFocus)
    window.removeEventListener('vite:preloadError', onPreloadError)
  }
}
