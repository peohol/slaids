// @vitest-environment jsdom
/**
 * Avspillingsverten (§ 26.1, 1A.0 og 1A.3), prøvd uten ramme og uten nett: et
 * falskt vindu, en falsk kanal og en falsk `YT.Player` der testen selv
 * bestemmer når spilleren blir klar.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installPlayerHost, type YouTubeNamespace } from './host'
import { VIDEO_APP_ORIGINS_VAR, VIDEO_PLAYER_ORIGIN_VAR } from './playerOrigin'
import { playerInitMessage, type PlayerCommand } from './protocol'

const HOST = 'https://video.slaids.no'
const APP = 'https://www.slaids.no'

interface FakePlayer {
  videoId: string
  ready: () => void
  playVideo: ReturnType<typeof vi.fn>
  pauseVideo: ReturnType<typeof vi.fn>
  mute: ReturnType<typeof vi.fn>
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
        playVideo: vi.fn(),
        pauseVideo: vi.fn(),
        mute: vi.fn(),
      }
      players.push(player)
      return { ...player, destroy: () => {} }
    } as unknown as YouTubeNamespace['Player'],
  }
  const listeners: Array<(event: unknown) => void> = []
  const parent = {}
  const fakeWindow = {
    parent,
    location: { origin },
    YT,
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
  const init = (from = APP, source: unknown = parent): void => {
    for (const listener of listeners) listener({ source, origin: from, data: playerInitMessage(), ports: [port] })
  }
  const command = async (value: PlayerCommand): Promise<void> => {
    port.onmessage?.({ data: value })
    // Lastingen venter på API-klienten, som her er et allerede oppfylt løfte.
    await Promise.resolve()
    await Promise.resolve()
  }
  return { players, sent, port, init, command, uninstall }
}

const LOAD: PlayerCommand = {
  type: 'load',
  videoId: 'M7lc1UVf-VE',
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
    await h.command({ ...LOAD, muted: true })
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
