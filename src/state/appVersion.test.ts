// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  APP_UPDATED_MESSAGE,
  MODULE_UNAVAILABLE_MESSAGE,
  VERSION_CHECK_INTERVAL_MS,
  createVersionCheck,
  loadAppModule,
  useAppVersion,
  watchAppVersion,
} from './appVersion'
import { APP_VERSION_FILE, APP_VERSION_META, parseAppVersionFile } from './appVersionFile'

const reset = (): void => useAppVersion.setState({ outdated: false, dismissed: false })

beforeEach(reset)
afterEach(() => {
  vi.unstubAllGlobals()
  reset()
})

describe('parseAppVersionFile', () => {
  it('godtar bare en fil med en ikke-tom versjon', () => {
    expect(parseAppVersionFile({ version: 'abc' })).toBe('abc')
    for (const content of [null, 'abc', {}, { version: '' }, { version: 3 }]) {
      expect(parseAppVersionFile(content)).toBeNull()
    }
  })
})

describe('createVersionCheck', () => {
  it('melder ny versjon bare når den utrullede er en annen enn fanens', async () => {
    expect(await createVersionCheck({ current: 'a', fetchLatest: async () => 'a' }).check()).toBe(false)
    expect(useAppVersion.getState().outdated).toBe(false)
    expect(await createVersionCheck({ current: 'a', fetchLatest: async () => 'b' }).check()).toBe(true)
    expect(useAppVersion.getState().outdated).toBe(true)
  })

  it('sier ingenting når versjonen ikke kan leses eller nettet svikter', async () => {
    expect(await createVersionCheck({ current: 'a', fetchLatest: async () => null }).check()).toBe(false)
    const offline = createVersionCheck({
      current: 'a',
      fetchLatest: async () => {
        throw new TypeError('Failed to fetch')
      },
    })
    expect(await offline.check()).toBe(false)
    expect(useAppVersion.getState().outdated).toBe(false)
  })

  it('sjekker aldri når siden ikke er et bygg', async () => {
    const fetchLatest = vi.fn(async () => 'b')
    expect(await createVersionCheck({ current: null, fetchLatest }).check()).toBe(false)
    expect(fetchLatest).not.toHaveBeenCalled()
  })

  it('slår sammen samtidige sjekker og spør ikke mer når ny versjon er funnet', async () => {
    const fetchLatest = vi.fn(async () => 'b')
    const check = createVersionCheck({ current: 'a', fetchLatest })
    await Promise.all([check.check(), check.check(), check.check()])
    await check.check()
    expect(fetchLatest).toHaveBeenCalledTimes(1)
  })

  it('sjekker ved fokus høyst én gang per intervall', async () => {
    let time = 1_000_000
    const fetchLatest = vi.fn(async () => 'a')
    const check = createVersionCheck({ current: 'a', fetchLatest, now: () => time })
    await check.checkIfDue()
    time += VERSION_CHECK_INTERVAL_MS - 1
    await check.checkIfDue()
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    time += 1
    await check.checkIfDue()
    expect(fetchLatest).toHaveBeenCalledTimes(2)
    // En direkte sjekk (en modul som ikke kunne lastes) venter ikke på intervallet.
    await check.check()
    expect(fetchLatest).toHaveBeenCalledTimes(3)
  })
})

describe('appens egen sjekk', () => {
  // Siden er bygget som «gammel»; serveren svarer det testen setter.
  let deployed = 'gammel'
  const fetchMock = vi.fn(async (url: string) => {
    expect(url).toBe(`/${APP_VERSION_FILE}`)
    return new Response(JSON.stringify({ version: deployed }), { status: 200 })
  })
  beforeEach(() => {
    if (!document.querySelector(`meta[name="${APP_VERSION_META}"]`)) {
      const meta = document.createElement('meta')
      meta.name = APP_VERSION_META
      meta.content = 'gammel'
      document.head.append(meta)
    }
    deployed = 'gammel'
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('gir en forståelig feil når en modul ikke kan hentes og ingen ny versjon er ute', async () => {
    const failing = loadAppModule(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/x-1.js')))
    await expect(failing).rejects.toThrow(MODULE_UNAVAILABLE_MESSAGE)
    expect(useAppVersion.getState().outdated).toBe(false)
  })

  it('sier at Slaids er oppdatert, og viser varselet igjen, når en ny versjon er grunnen', async () => {
    deployed = 'ny'
    useAppVersion.setState({ dismissed: true })
    const failing = loadAppModule(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')))
    await expect(failing).rejects.toThrow(APP_UPDATED_MESSAGE)
    expect(useAppVersion.getState()).toMatchObject({ outdated: true, dismissed: false })
  })

  it('gir modulen videre når den kan hentes', async () => {
    await expect(loadAppModule(async () => ({ answer: 42 }))).resolves.toEqual({ answer: 42 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sjekker når Vite melder at en modul ikke kunne lastes', async () => {
    deployed = 'ny'
    const stop = watchAppVersion()
    window.dispatchEvent(new Event('vite:preloadError'))
    await vi.waitFor(() => expect(useAppVersion.getState().outdated).toBe(true))
    stop()
  })
})
