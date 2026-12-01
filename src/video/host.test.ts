// @vitest-environment jsdom
/**
 * Avspillingsverten (§ 26.1, 1A.0 og 1A.3), prøvd uten ramme og uten nett: et
 * falskt vindu, en falsk kanal og en falsk `YT.Player` der testen selv
 * bestemmer når spilleren blir klar.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  installPlayerHost,
  vimeoErrorReason,
  type VimeoEmbedOptions,
  type VimeoNamespace,
  type YouTubeNamespace,
} from './host'
import { VIDEO_APP_ORIGINS_VAR, VIDEO_PLAYER_ORIGIN_VAR } from './playerOrigin'
import { PLAYER_INIT_TYPE, playerInitMessage, type PlayerCommand } from './protocol'

const HOST = 'https://video.slaids.no'
const APP = 'https://www.slaids.no'

interface FakePlayer {
  videoId: string
  ready: () => void
  error: (code: number) => void
  playVideo: ReturnType<typeof vi.fn>
  pauseVideo: ReturnType<typeof vi.fn>
  mute: ReturnType<typeof vi.fn>
}

/** En falsk `Vimeo.Player` der testen selv bestemmer når den er klar og hva `play` gir. */
interface FakeVimeoPlayer {
  options: VimeoEmbedOptions
  ready: () => void
  fail: (error: Error) => void
  playResult: () => Promise<void>
  play: ReturnType<typeof vi.fn>
  pause: ReturnType<typeof vi.fn>
  setCurrentTime: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
  emit: (event: string, data?: object) => void
}

let visibility: DocumentVisibilityState = 'visible'

beforeEach(() => {
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  vi.stubEnv(VIDEO_PLAYER_ORIGIN_VAR, HOST)
  vi.stubEnv(VIDEO_APP_ORIGINS_VAR, APP)
})

afterEach(() => {
  vi.unstubAllEnvs()
  document.head.replaceChildren()
})

function setVisibility(next: DocumentVisibilityState): void {
  visibility = next
  document.dispatchEvent(new Event('visibilitychange'))
}

/** En vert i et falskt vindu på `origin`, med en falsk API-klient som allerede er lastet. */
function host(origin = HOST) {
  const players: FakePlayer[] = []
  const YT: YouTubeNamespace = {
    Player: function (_element: HTMLElement, options: ConstructorParameters<YouTubeNamespace['Player']>[1]) {
      const player: FakePlayer = {
        videoId: options.videoId,
        ready: () => options.events.onReady(),
        error: (code) => options.events.onError({ data: code }),
        playVideo: vi.fn(),
        pauseVideo: vi.fn(),
        mute: vi.fn(),
      }
      players.push(player)
      return { ...player, destroy: () => {} }
    } as unknown as YouTubeNamespace['Player'],
  }
  const vimeoPlayers: FakeVimeoPlayer[] = []
  /** Settes av en test for å la `Vimeo.Player` kaste. */
  const control = { vimeoConstructorError: null as Error | null }
  const Vimeo: VimeoNamespace = {
    Player: function (_element: HTMLElement, options: VimeoEmbedOptions) {
      if (control.vimeoConstructorError) throw control.vimeoConstructorError
      const handlers = new Map<string, Array<(data?: object) => void>>()
      let settle: { resolve: () => void; reject: (error: Error) => void } = { resolve: () => {}, reject: () => {} }
      const readyPromise = new Promise<void>((resolve, reject) => {
        settle = { resolve, reject }
      })
      const player: FakeVimeoPlayer = {
        options,
        ready: () => settle.resolve(),
        fail: (error) => settle.reject(error),
        playResult: () => Promise.resolve(),
        play: vi.fn(() => player.playResult()),
        pause: vi.fn(() => Promise.resolve()),
        setCurrentTime: vi.fn((seconds: number) => Promise.resolve(seconds)),
        destroy: vi.fn(() => Promise.resolve()),
        emit: (event, data) => handlers.get(event)?.forEach((handler) => handler(data)),
      }
      vimeoPlayers.push(player)
      return {
        ready: () => readyPromise,
        play: player.play,
        pause: player.pause,
        setCurrentTime: player.setCurrentTime,
        destroy: player.destroy,
        on: (event: string, handler: (data?: object) => void) =>
          handlers.set(event, [...(handlers.get(event) ?? []), handler]),
      }
    } as unknown as VimeoNamespace['Player'],
  }
  const listeners: Array<(event: unknown) => void> = []
  const parent = {}
  const fakeWindow = {
    parent,
    location: { origin },
    YT,
    Vimeo,
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      if (type === 'message') listeners.push(listener)
    },
    removeEventListener: () => {},
  } as unknown as Window
  const mount = document.createElement('div')
  const uninstall = installPlayerHost({ window: fakeWindow, document, mount })

  const sent: unknown[] = []
  const port = {
    onmessage: null as ((message: { data: unknown }) => void) | null,
    postMessage: (event: unknown) => sent.push(event),
    close: () => {},
  }
  const init = (from = APP, source: unknown = parent, data: unknown = playerInitMessage()): void => {
    for (const listener of listeners) listener({ source, origin: from, data, ports: [port] })
  }
  /** En init-melding som ber om en bestemt protokollversjon. */
  const initVersion = (version: number): void => init(APP, parent, { type: PLAYER_INIT_TYPE, version })
  const command = async (value: PlayerCommand | Record<string, unknown>): Promise<void> => {
    port.onmessage?.({ data: value })
    // Lastingen venter på API-klienten, som her er et allerede oppfylt løfte.
    await Promise.resolve()
    await Promise.resolve()
  }
  return Object.assign(control, { players, vimeoPlayers, sent, port, init, initVersion, command, uninstall })
}

const LOAD: PlayerCommand = {
  type: 'load',
  source: { provider: 'youtube', videoId: 'M7lc1UVf-VE' },
  startSeconds: 0,
  endSeconds: null,
  muted: false,
  play: true,
}

describe('avspillingsverten tar bare imot en kanal der den skal', () => {
  it('godtar appen den er bygget for, på sin egen origin', async () => {
    const h = host()
    h.init()
    expect(h.port.onmessage).not.toBeNull()
    await h.command(LOAD)
    expect(h.players).toHaveLength(1)
  })

  it('nekter når den kjører på appens origin, selv med en gyldig kanal', async () => {
    const h = host(APP)
    h.init(APP)
    expect(h.port.onmessage).toBeNull()
    await h.command(LOAD)
    expect(h.players).toHaveLength(0)
    expect(document.head.querySelector('script')).toBeNull()
  })

  it('nekter en forelder som ikke står på listen', async () => {
    const h = host()
    h.init('https://evil.example')
    expect(h.port.onmessage).toBeNull()
    await h.command(LOAD)
    expect(h.players).toHaveLength(0)
  })

  it('nekter en melding som ikke kommer fra foreldervinduet', () => {
    const h = host()
    h.init(APP, {})
    expect(h.port.onmessage).toBeNull()
  })

  it('feiler lukket uten konfigurasjon', () => {
    vi.stubEnv(VIDEO_PLAYER_ORIGIN_VAR, '')
    const h = host()
    h.init()
    expect(h.port.onmessage).toBeNull()
  })

  it('forstår en fane med den forrige protokollversjonen (bare YouTube) i en overgang', async () => {
    const h = host()
    h.initVersion(1)
    // Versjon 2-formen er ukjent for en slik fane, og godtas ikke fra den.
    await h.command(LOAD)
    expect(h.players).toHaveLength(0)
    await h.command({ type: 'load', videoId: 'M7lc1UVf-VE', startSeconds: 0, endSeconds: null, muted: false, play: true })
    expect(h.players.map((player) => player.videoId)).toEqual(['M7lc1UVf-VE'])
    h.players[0].error(150)
    // Feilen går tilbake som YouTubes tallkode, slik den forrige versjonen ventet.
    expect(h.sent).toContainEqual({ type: 'error', code: 150 })
  })

  it('nekter en ukjent protokollversjon', () => {
    const h = host()
    h.initVersion(3)
    expect(h.port.onmessage).toBeNull()
  })

  it('tar bare imot én kanal', () => {
    const h = host()
    h.init()
    const first = h.port.onmessage
    h.port.onmessage = null
    h.init()
    expect(h.port.onmessage).toBeNull()
    expect(first).not.toBeNull()
  })
})

describe('seerens siste ønske gjelder til spilleren faktisk starter', () => {
  it('spiller når den blir klar, og demper først når det er bedt om', async () => {
    const h = host()
    h.init()
    await h.command({ ...(LOAD as Extract<PlayerCommand, { type: 'load' }>), muted: true })
    const [player] = h.players
    expect(player.playVideo).not.toHaveBeenCalled()
    player.ready()
    expect(player.mute).toHaveBeenCalledTimes(1)
    expect(player.playVideo).toHaveBeenCalledTimes(1)
    expect(h.sent).toContainEqual({ type: 'ready' })
  })

  it('en pause før spilleren er klar, gjelder også etterpå', async () => {
    const h = host()
    h.init()
    await h.command(LOAD)
    await h.command({ type: 'pause' })
    const [player] = h.players
    player.ready()
    expect(player.playVideo).not.toHaveBeenCalled()
    setVisibility('hidden')
    setVisibility('visible')
    expect(player.playVideo).not.toHaveBeenCalled()
  })

  it('en skjult fane før spilleren er klar, starter ingenting – heller ikke når den vises igjen', async () => {
    const h = host()
    h.init()
    await h.command(LOAD)
    setVisibility('hidden')
    const [player] = h.players
    player.ready()
    expect(player.playVideo).not.toHaveBeenCalled()
    setVisibility('visible')
    expect(player.playVideo).not.toHaveBeenCalled()
  })

  it('en fane som er skjult når videoen lastes, starter den ikke', async () => {
    const h = host()
    h.init()
    setVisibility('hidden')
    await h.command(LOAD)
    const [player] = h.players
    player.ready()
    expect(player.playVideo).not.toHaveBeenCalled()
  })

  it('pauser en spillende video når fanen skjules, og «spill» etterpå starter den igjen', async () => {
    const h = host()
    h.init()
    await h.command(LOAD)
    const [player] = h.players
    player.ready()
    setVisibility('hidden')
    expect(player.pauseVideo).toHaveBeenCalledTimes(1)
    setVisibility('visible')
    expect(player.playVideo).toHaveBeenCalledTimes(1)
    await h.command({ type: 'play' })
    expect(player.playVideo).toHaveBeenCalledTimes(2)
  })
})

const VIMEO_LOAD: PlayerCommand = {
  type: 'load',
  source: { provider: 'vimeo', videoId: '76979871', hash: '8272103f6e' },
  startSeconds: 30,
  endSeconds: 90,
  muted: true,
  play: true,
}

/** Et løfte testen selv bestemmer når oppfylles. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** Hvor mange ganger verten har meldt at videoen er ferdig. */
const ended = (sent: unknown[]): number =>
  sent.filter((event) => (event as { state?: string }).state === 'ended').length

/** Vimeos løfter er ekte, så tilbakemeldingene kommer etter noen mikrooppgaver. */
const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 5; tick += 1) await Promise.resolve()
}

describe('Vimeo i avspillingsverten', () => {
  it('lager spilleren med adressen og nøkkelen, uten sporing, og med start og lyd av', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    expect(h.players).toHaveLength(0)
    const [player] = h.vimeoPlayers
    expect(player.options).toEqual({
      url: 'https://player.vimeo.com/video/76979871?h=8272103f6e',
      dnt: true,
      playsinline: true,
      autoplay: false,
      muted: true,
      start_time: 30,
    })
    expect(player.play).not.toHaveBeenCalled()
    player.ready()
    await settle()
    expect(h.sent).toContainEqual({ type: 'ready' })
    expect(player.play).toHaveBeenCalledTimes(1)
  })

  it('en pause før spilleren er klar, gjelder også etterpå', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    await h.command({ type: 'pause' })
    const [player] = h.vimeoPlayers
    player.ready()
    await settle()
    expect(player.play).not.toHaveBeenCalled()
  })

  it('melder blokkert autoplay, passord og nektet innebygging', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    const [player] = h.vimeoPlayers
    const named = (name: string) => Object.assign(new Error(name), { name })
    player.playResult = () => Promise.reject(named('NotAllowedError'))
    player.ready()
    await settle()
    expect(h.sent).toContainEqual({ type: 'autoplay-blocked' })

    player.playResult = () => Promise.reject(named('PasswordError'))
    await h.command({ type: 'play' })
    await settle()
    expect(h.sent).toContainEqual({ type: 'error', reason: 'password' })
  })

  it('en video som ikke kan lastes, gir en felles årsak', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    h.vimeoPlayers[0].fail(new Error('“https://player.vimeo.com/video/76979871?h=8272103f6e” is not embeddable.'))
    await settle()
    expect(h.sent).toContainEqual({ type: 'error', reason: 'embed-blocked' })
    expect(h.sent).not.toContainEqual({ type: 'ready' })
  })

  it('stopper ved sluttiden først når pausen er bekreftet, og en ny avspilling derfra begynner på starttiden', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    const [player] = h.vimeoPlayers
    const pausing = deferred<void>()
    player.pause.mockImplementationOnce(() => pausing.promise)
    player.ready()
    await settle()
    player.emit('timeupdate', { seconds: 60 })
    expect(player.pause).not.toHaveBeenCalled()
    player.emit('timeupdate', { seconds: 90.2 })
    player.emit('timeupdate', { seconds: 90.4 })
    expect(player.pause).toHaveBeenCalledTimes(1)
    await settle()
    expect(ended(h.sent)).toBe(0)

    pausing.resolve()
    player.emit('pause')
    await settle()
    expect(ended(h.sent)).toBe(1)
    expect(h.sent).not.toContainEqual({ type: 'state', state: 'paused' })

    player.emit('play')
    expect(player.setCurrentTime).toHaveBeenCalledWith(30)
  })

  it('en tidshendelse fra før spolingen, som kommer sent, stopper ikke videoen på nytt', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    const [player] = h.vimeoPlayers
    player.ready()
    await settle()
    player.emit('timeupdate', { seconds: 90 })
    await settle()
    expect(ended(h.sent)).toBe(1)

    const seeking = deferred<number>()
    player.setCurrentTime.mockImplementationOnce(() => seeking.promise)
    player.emit('play')
    // Den gamle posisjonen meldes mens spolingen pågår.
    player.emit('timeupdate', { seconds: 90.3 })
    await settle()
    expect(player.pause).toHaveBeenCalledTimes(1)

    seeking.resolve(30)
    await settle()
    player.emit('timeupdate', { seconds: 31 })
    expect(player.pause).toHaveBeenCalledTimes(1)
    // Når den så når sluttiden igjen, stopper den igjen.
    player.emit('timeupdate', { seconds: 90.1 })
    await settle()
    expect(player.pause).toHaveBeenCalledTimes(2)
    expect(ended(h.sent)).toBe(2)
  })

  it('en avvist pause meldes ikke som ferdig, og neste tidshendelse prøver igjen', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    const [player] = h.vimeoPlayers
    player.pause.mockImplementationOnce(() => Promise.reject(new Error('nei')))
    player.ready()
    await settle()
    player.emit('timeupdate', { seconds: 91 })
    await settle()
    expect(ended(h.sent)).toBe(0)
    player.emit('timeupdate', { seconds: 92 })
    await settle()
    expect(player.pause).toHaveBeenCalledTimes(2)
    expect(ended(h.sent)).toBe(1)
  })

  it('en avvist spoling til starten gir et nytt stopp når videoen fortsatt er forbi sluttiden', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    const [player] = h.vimeoPlayers
    player.ready()
    await settle()
    player.emit('timeupdate', { seconds: 90 })
    await settle()
    player.setCurrentTime.mockImplementationOnce(() => Promise.reject(new Error('nei')))
    player.emit('play')
    await settle()
    player.emit('timeupdate', { seconds: 90.5 })
    await settle()
    expect(player.pause).toHaveBeenCalledTimes(2)
    expect(ended(h.sent)).toBe(2)
  })

  it('spoler seeren selv forbi sluttiden, stopper den; spoler seeren tilbake, gjelder den posisjonen', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    const [player] = h.vimeoPlayers
    player.ready()
    await settle()
    player.emit('seeked', { seconds: 120 })
    player.emit('timeupdate', { seconds: 120 })
    await settle()
    expect(ended(h.sent)).toBe(1)

    player.emit('seeked', { seconds: 45 })
    player.emit('play')
    expect(player.setCurrentTime).not.toHaveBeenCalled()
  })

  it('en vanlig feil fra play() vises som feil, ikke som blokkert autoplay', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    const [player] = h.vimeoPlayers
    player.playResult = () => Promise.reject(new Error('noe gikk galt'))
    player.ready()
    await settle()
    expect(h.sent).toContainEqual({ type: 'error', reason: 'unknown' })
    expect(h.sent).not.toContainEqual({ type: 'autoplay-blocked' })
  })

  it('en avbrutt avspilling (pause under start) er ingen feil', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    const [player] = h.vimeoPlayers
    player.playResult = () => Promise.reject(Object.assign(new Error('avbrutt'), { name: 'AbortError' }))
    player.ready()
    await settle()
    expect(h.sent.some((event) => (event as { type: string }).type === 'error')).toBe(false)
  })

  it('melder en feil spilleren gir etter at den er klar, men ikke feil fra et metodekall to ganger', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    const [player] = h.vimeoPlayers
    player.ready()
    await settle()
    player.emit('error', { name: 'PrivacyError', message: 'privat', method: 'play' })
    expect(h.sent.some((event) => (event as { type: string }).type === 'error')).toBe(false)
    player.emit('error', { name: 'PrivacyError', message: 'Videoen er privat.' })
    expect(h.sent).toContainEqual({ type: 'error', reason: 'embed-blocked' })
  })

  it('en SDK som kaster når spilleren lages, gir en feil i stedet for stillhet', async () => {
    const h = host()
    h.init()
    h.vimeoConstructorError = new Error('kaput')
    await h.command(VIMEO_LOAD)
    await settle()
    expect(h.sent).toContainEqual({ type: 'error', reason: 'unknown' })
  })

  it('river ned den gamle spilleren når en ny video lastes, og ignorerer dens sene svar', async () => {
    const h = host()
    h.init()
    await h.command(VIMEO_LOAD)
    const [first] = h.vimeoPlayers
    await h.command(LOAD)
    expect(first.destroy).toHaveBeenCalledTimes(1)
    first.ready()
    await settle()
    expect(h.sent).not.toContainEqual({ type: 'ready' })
    expect(first.play).not.toHaveBeenCalled()
  })
})

describe('vimeoErrorReason', () => {
  it('oversetter SDK-ens feil til en felles årsak', () => {
    const named = (name: string, message = '') => Object.assign(new Error(message), { name })
    expect(vimeoErrorReason(named('PasswordError'))).toBe('password')
    expect(vimeoErrorReason(named('PrivacyError'))).toBe('embed-blocked')
    expect(vimeoErrorReason(new Error('“x” was not found.'))).toBe('not-found')
    expect(vimeoErrorReason(new Error('noe annet'))).toBe('unknown')
    expect(vimeoErrorReason('ikke en feil')).toBe('unknown')
  })
})
