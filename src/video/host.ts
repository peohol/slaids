/**
 * Avspillingsverten: den eneste koden som snakker med leverandørenes
 * spiller-API-er (§ 26.1, 1A.0, 1A.3 og 1B).
 *
 * Kjører i `video-player.html` på en egen origin, i en ramme Slaids lager. Den
 * tar imot én `MessageChannel` fra sitt eget foreldervindu, og gjør deretter
 * bare det protokollen tillater: laste én video, spille, pause og rive ned.
 *
 * Isolasjonen håndheves her også, ikke bare i appen: verten tar bare imot en
 * kanal når den selv kjører på den konfigurerte, separate origin, og når
 * foreldervinduet er en av app-originene bygget godtar
 * (`playerHostAccepts`). Ellers lastes ingenting fra noen leverandør, selv med
 * en gyldig init-melding. Uten konfigurasjon feiler den lukket.
 *
 * Seerens siste ønske gjelder helt til spilleren faktisk starter: en pause
 * eller en skjult fane før spilleren er klar, gjelder også etterpå, og en fane
 * som blir synlig igjen, starter ingenting av seg selv. Det er felles for alle
 * leverandører; hver leverandør har bare en liten adapter
 * (`PlayerAdapter`) som oversetter til og fra sitt eget API.
 * Den sender bare tilbake hendelser protokollen kjenner. Ingen andre meldinger
 * besvares, og ingenting fra Slaids evalueres.
 *
 * Bare dokumentert API brukes:
 * - YouTube: `YT.Player` med `host` satt til den personvernforbedrede
 *   `youtube-nocookie.com`, `playerVars` fra
 *   developers.google.com/youtube/player_parameters og hendelsene `onReady`,
 *   `onStateChange`, `onError` og `onAutoplayBlocked`.
 * - Vimeo: `Vimeo.Player` fra Vimeos Player SDK (github.com/vimeo/player.js),
 *   opprettet med videoens adresse (med `h` for en unotert video) og
 *   innebyggingsvalgene `dnt`, `playsinline`, `muted` og `start_time`;
 *   metodene `ready`, `play`, `pause`, `setCurrentTime` og `destroy`, og
 *   hendelsene `playing`, `pause`, `ended`, `bufferstart`, `play`, `seeked`,
 *   `timeupdate` og `error`.
 * Ingen udokumenterte parametre, og ingenting som skjuler reklame eller
 * leverandørens egne kontroller.
 */

import type { HostVideoProvider } from '../domain/types'
import { vimeoPlayerUrl } from '../domain/video'
import { playerHostAccepts } from './playerOrigin'
import {
  parsePlayerCommand,
  playerEventForVersion,
  playerInitVersion,
  playerStateFromCode,
  youtubeErrorReason,
  type PlayerCommand,
  type PlayerErrorReason,
  type PlayerEvent,
  type PlayerProtocolVersion,
  type PlayerState,
  PLAYER_PROTOCOL_VERSION,
} from './protocol'

/* ------------------------------------------------------------------ *
 * Leverandørenes API, så langt det brukes her
 * ------------------------------------------------------------------ */

/** Den delen av `YT` som brukes her. */
export interface YouTubePlayer {
  playVideo(): void
  pauseVideo(): void
  mute(): void
  destroy(): void
}

export interface YouTubeNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      host: string
      videoId: string
      width: string
      height: string
      playerVars: Record<string, string | number>
      events: {
        onReady: () => void
        onStateChange: (event: { data: number }) => void
        onError: (event: { data: number }) => void
        onAutoplayBlocked: () => void
      }
    },
  ) => YouTubePlayer
}

/** Den delen av Vimeos `Player` som brukes her. Alle metoder gir et løfte. */
export interface VimeoPlayer {
  ready(): Promise<void>
  play(): Promise<void>
  pause(): Promise<void>
  setCurrentTime(seconds: number): Promise<number>
  destroy(): Promise<void>
  /** `data` er `{ seconds }` for tidshendelser og `{ name, message, method? }` for `error`. */
  on(event: string, callback: (data: { seconds?: number } | undefined) => void): void
}

/** Innebyggingsvalgene Slaids bruker (developer.vimeo.com/player/sdk/embed). */
export interface VimeoEmbedOptions {
  url: string
  dnt: boolean
  playsinline: boolean
  autoplay: boolean
  muted: boolean
  start_time?: number
}

export interface VimeoNamespace {
  Player: new (element: HTMLElement, options: VimeoEmbedOptions) => VimeoPlayer
}

declare global {
  interface Window {
    YT?: YouTubeNamespace
    onYouTubeIframeAPIReady?: () => void
    Vimeo?: VimeoNamespace
  }
}

export const YOUTUBE_API_URL = 'https://www.youtube.com/iframe_api'
const YOUTUBE_NOCOOKIE_HOST = 'https://www.youtube-nocookie.com'
export const VIMEO_API_URL = 'https://player.vimeo.com/api/player.js'
/** Så lenge venter verten på API-klienten før den melder at den ikke kan lastes. */
const API_TIMEOUT_MS = 15_000

/* ------------------------------------------------------------------ *
 * Adapterne: én per leverandør, og ingenting annet leverandørspesifikt
 * ------------------------------------------------------------------ */

/** En spiller slik verten styrer den, uansett leverandør. */
interface ProviderPlayer {
  /** Det som skal gjøres i det spilleren blir klar, før noe spilles. */
  prepare?(): void
  play(): void
  pause(): void
  destroy(): void
}

/** Det en spiller melder tilbake til verten. */
interface PlayerSignals {
  ready(): void
  state(state: PlayerState): void
  error(reason: PlayerErrorReason): void
  autoplayBlocked(): void
}

type LoadCommand = Extract<PlayerCommand, { type: 'load' }>

interface PlayerAdapter<Api> {
  /** Adressen API-klienten lastes fra (og den eneste CSP-en tillater for den). */
  scriptUrl: string
  /** Klienten, når den er lastet i vinduet. */
  api(win: Window): Api | undefined
  /** Om klienten kaller en global funksjon når den er klar, i stedet for å være klar når skriptet er lastet. */
  readyCallback?: 'onYouTubeIframeAPIReady'
  create(api: Api, target: HTMLElement, command: LoadCommand, signals: PlayerSignals, win: Window): ProviderPlayer
}

const youtubeAdapter: PlayerAdapter<YouTubeNamespace> = {
  scriptUrl: YOUTUBE_API_URL,
  api: (win) => (win.YT?.Player ? win.YT : undefined),
  readyCallback: 'onYouTubeIframeAPIReady',
  create(yt, target, command, signals, win) {
    const playerVars: Record<string, string | number> = {
      enablejsapi: 1,
      origin: win.location.origin,
      playsinline: 1,
      autoplay: 0,
      start: command.startSeconds,
    }
    if (command.endSeconds !== null) playerVars.end = command.endSeconds
    const player = new yt.Player(target, {
      host: YOUTUBE_NOCOOKIE_HOST,
      videoId: command.source.videoId,
      width: '100%',
      height: '100%',
      playerVars,
      events: {
        onReady: () => signals.ready(),
        onStateChange: (event) => {
          const state = playerStateFromCode(event.data)
          if (state) signals.state(state)
        },
        onError: (event) => signals.error(youtubeErrorReason(event.data)),
        onAutoplayBlocked: () => signals.autoplayBlocked(),
      },
    })
    return {
      prepare: () => {
        if (command.muted) player.mute()
      },
      play: () => player.playVideo(),
      pause: () => player.pauseVideo(),
      destroy: () => player.destroy(),
    }
  },
}

/** Navnet og teksten i en feil fra Vimeos SDK: et `Error`, eller dataene i hendelsen `error`. */
function errorParts(error: unknown): { name: string; message: string } {
  if (typeof error !== 'object' || error === null) return { name: '', message: '' }
  const { name, message } = error as { name?: unknown; message?: unknown }
  return { name: typeof name === 'string' ? name : '', message: typeof message === 'string' ? message : '' }
}

/** Hvorfor Vimeos spiller ikke kan spille, ut fra feilen SDK-en gir. */
export function vimeoErrorReason(error: unknown): PlayerErrorReason {
  const { name, message } = errorParts(error)
  if (name === 'PasswordError') return 'password'
  if (name === 'PrivacyError' || /not embeddable/i.test(message)) return 'embed-blocked'
  if (/not found/i.test(message)) return 'not-found'
  return 'unknown'
}

/**
 * Feil fra `play()` som ikke er feil ved videoen: en avspilling som ble avbrutt
 * av en pause eller en ny lasting. Nettleserens blokkering av programstyrt
 * start (`NotAllowedError`) behandles for seg.
 */
const INTERRUPTED_PLAY_ERRORS = new Set(['AbortError'])

const ignore = (): void => {}

/**
 * Hvor Vimeo-spilleren står i forhold til sluttiden:
 * - `playing`: før sluttiden, eller ingen stopp i gang;
 * - `stopping`: sluttiden er nådd, og pausen er bedt om, men ikke bekreftet;
 * - `stopped`: pauset ved sluttiden og meldt ferdig;
 * - `rewinding`: spilt igjen fra sluttiden, og spolingen til starten pågår.
 */
type EndPhase = 'playing' | 'stopping' | 'stopped' | 'rewinding'

/**
 * Sluttiden for en Vimeo-video, håndhevet med SDK-ens dokumenterte
 * `timeupdate` (omtrent hvert kvarter sekund), så stoppet er omtrentlig.
 *
 * Hvert skritt venter på Vimeos svar før tilstanden går videre: sluttiden
 * meldes først når pausen er bekreftet, og tidshendelser under en spoling
 * ignoreres til spolingen er ferdig. Avviser Vimeo pausen eller spolingen,
 * går vakten tilbake til `playing`, så neste tidshendelse etter sluttiden
 * stopper videoen på nytt.
 *
 * Returnerer om en `pause`-hendelse hører til stoppet (og ikke skal meldes som
 * en vanlig pause).
 */
function guardVimeoEnd(
  player: VimeoPlayer,
  startSeconds: number,
  endSeconds: number,
  signals: PlayerSignals,
): () => boolean {
  let phase: EndPhase = 'playing'
  /** Gå fra `from` til `to`, bare om ingenting annet har skjedd i mellomtiden. */
  const advance = (from: EndPhase, to: EndPhase): boolean => {
    if (phase !== from) return false
    phase = to
    return true
  }

  player.on('timeupdate', (data) => {
    if (phase !== 'playing' || (data?.seconds ?? 0) < endSeconds) return
    phase = 'stopping'
    player.pause().then(
      () => {
        if (advance('stopping', 'stopped')) signals.state('ended')
      },
      () => advance('stopping', 'playing'),
    )
  })
  // Seeren spolte selv tilbake før sluttiden: da gjelder den posisjonen.
  player.on('seeked', (data) => {
    if (phase === 'stopped' && (data?.seconds ?? 0) < endSeconds) phase = 'playing'
  })
  // Spilt igjen fra sluttiden: begynn på starttiden, som hos YouTube.
  player.on('play', () => {
    if (!advance('stopped', 'rewinding')) return
    const done = (): void => {
      advance('rewinding', 'playing')
    }
    player.setCurrentTime(startSeconds).then(done, done)
  })
  return () => phase === 'stopping' || phase === 'stopped'
}

const vimeoAdapter: PlayerAdapter<VimeoNamespace> = {
  scriptUrl: VIMEO_API_URL,
  api: (win) => (win.Vimeo?.Player ? win.Vimeo : undefined),
  create(vimeo, target, command, signals) {
    if (command.source.provider !== 'vimeo') throw new Error('Feil leverandør')
    const { startSeconds, endSeconds } = command
    const options: VimeoEmbedOptions = {
      url: vimeoPlayerUrl(command.source),
      dnt: true,
      playsinline: true,
      autoplay: false,
      muted: command.muted,
    }
    if (startSeconds > 0) options.start_time = startSeconds
    const player = new vimeo.Player(target, options)

    const stoppedAtEnd = endSeconds !== null ? guardVimeoEnd(player, startSeconds, endSeconds, signals) : () => false
    player.on('playing', () => signals.state('playing'))
    player.on('pause', () => {
      if (!stoppedAtEnd()) signals.state('paused')
    })
    player.on('ended', () => signals.state('ended'))
    player.on('bufferstart', () => signals.state('buffering'))
    // Feil spilleren melder selv, for eksempel når seeren starter videoen med
    // Vimeos egne kontroller. Feil fra et metodekall (`method` er satt) får
    // kallet sitt eget svar på.
    player.on('error', (data) => {
      if (!(data as { method?: unknown } | undefined)?.method) signals.error(vimeoErrorReason(data))
    })
    player.ready().then(
      () => signals.ready(),
      (error: unknown) => signals.error(vimeoErrorReason(error)),
    )
    return {
      play: () => {
        player.play().catch((error: unknown) => {
          const { name } = errorParts(error)
          // Blokkert programstyrt start: Vimeos egen avspillingsknapp virker fortsatt.
          if (name === 'NotAllowedError') signals.autoplayBlocked()
          else if (!INTERRUPTED_PLAY_ERRORS.has(name)) signals.error(vimeoErrorReason(error))
        })
      },
      pause: () => {
        player.pause().catch(ignore)
      },
      destroy: () => {
        player.destroy().catch(ignore)
      },
    }
  },
}

const ADAPTERS: { [P in HostVideoProvider]: PlayerAdapter<unknown> } = {
  youtube: youtubeAdapter as PlayerAdapter<unknown>,
  vimeo: vimeoAdapter as PlayerAdapter<unknown>,
}

/* ------------------------------------------------------------------ *
 * Verten
 * ------------------------------------------------------------------ */

/** Det verten trenger fra omgivelsene, så den kan prøves uten en ekte ramme. */
export interface PlayerHostEnvironment {
  window: Window
  document: Document
  /** Elementet spilleren tegnes i. */
  mount: HTMLElement
  /** Om en kanal fra `appOrigin` godtas her. Standard: `playerHostAccepts`. */
  accepts?: (hostOrigin: string, appOrigin: string) => boolean
}

/** Én video og hva seeren sist ba om for den. */
interface Current {
  player: ProviderPlayer | null
  ready: boolean
  /** Seerens siste ønske: spill eller ikke. Gjelder til spilleren faktisk starter. */
  wantsPlay: boolean
}

/**
 * Start verten: lytt etter den ene init-meldingen, og svar bare på
 * protokollens kommandoer etterpå. Returnerer en funksjon som river alt ned.
 */
export function installPlayerHost({
  window: win,
  document: doc,
  mount,
  accepts = playerHostAccepts,
}: PlayerHostEnvironment): () => void {
  let port: MessagePort | null = null
  /** Versjonen appen i forelderen snakker (se `SUPPORTED_PLAYER_PROTOCOL_VERSIONS`). */
  let version: PlayerProtocolVersion = PLAYER_PROTOCOL_VERSION
  let current: Current | null = null
  /** API-klientene, lastet høyst én gang hver. */
  const apis = new Map<HostVideoProvider, Promise<unknown>>()
  /** Øker for hver lasting, så en sen tilbakemelding fra en forrige video ignoreres. */
  let generation = 0

  const send = (event: PlayerEvent): void => port?.postMessage(playerEventForVersion(event, version))
  const visible = (): boolean => doc.visibilityState !== 'hidden'

  /** Leverandørens API-klient, lastet én gang. En feilet lasting kan prøves igjen. */
  function loadApi(provider: HostVideoProvider): Promise<unknown> {
    const adapter = ADAPTERS[provider]
    const loaded = adapter.api(win)
    if (loaded) return Promise.resolve(loaded)
    const pending = apis.get(provider)
    if (pending) return pending
    const promise = new Promise<unknown>((resolve, reject) => {
      const timer = win.setTimeout(() => reject(new Error('timeout')), API_TIMEOUT_MS)
      const settle = (): void => {
        win.clearTimeout(timer)
        const api = adapter.api(win)
        if (api) resolve(api)
        else reject(new Error('missing'))
      }
      const script = doc.createElement('script')
      script.src = adapter.scriptUrl
      script.async = true
      if (adapter.readyCallback) win[adapter.readyCallback] = settle
      else script.onload = settle
      script.onerror = () => {
        win.clearTimeout(timer)
        script.remove()
        reject(new Error('blocked'))
      }
      doc.head.append(script)
    }).catch((error: unknown) => {
      apis.delete(provider)
      throw error
    })
    apis.set(provider, promise)
    return promise
  }

  function destroyPlayer(): void {
    generation += 1
    const player = current?.player
    current = null
    try {
      player?.destroy()
    } catch {
      // En spiller som allerede er borte, er det vi ville.
    }
    mount.replaceChildren()
  }

  /** Spill bare når seeren fortsatt vil, spilleren er klar og fanen vises. */
  function playIfWanted(): void {
    if (current?.player && current.ready && current.wantsPlay && visible()) current.player.play()
  }

  function pause(): void {
    if (!current) return
    current.wantsPlay = false
    if (current.player && current.ready) current.player.pause()
  }

  async function load(command: LoadCommand): Promise<void> {
    destroyPlayer()
    const mine = generation
    const state: Current = { player: null, ready: false, wantsPlay: command.play && visible() }
    current = state
    let api: unknown
    try {
      api = await loadApi(command.source.provider)
    } catch {
      if (mine === generation) send({ type: 'api-unavailable' })
      return
    }
    if (mine !== generation) return

    const target = doc.createElement('div')
    target.className = 'player-target'
    mount.append(target)
    // Bare den gjeldende videoen får melde fra; en sen tilbakemelding fra en
    // forrige video ignoreres.
    const signals: PlayerSignals = {
      ready: () => {
        if (mine !== generation) return
        state.ready = true
        state.player?.prepare?.()
        send({ type: 'ready' })
        playIfWanted()
      },
      state: (playerState) => {
        if (mine === generation) send({ type: 'state', state: playerState })
      },
      error: (reason) => {
        if (mine === generation) send({ type: 'error', reason })
      },
      autoplayBlocked: () => {
        if (mine === generation) send({ type: 'autoplay-blocked' })
      },
    }
    try {
      state.player = ADAPTERS[command.source.provider].create(api, target, command, signals, win)
    } catch {
      // Leverandørens SDK kastet i stedet for å melde en feil: forklar det
      // som en video som ikke kunne spilles, så seeren får veien videre.
      mount.replaceChildren()
      signals.error('unknown')
    }
  }

  function handle(command: PlayerCommand | null): void {
    if (!command) return
    switch (command.type) {
      case 'load':
        void load(command)
        return
      case 'play':
        if (current) current.wantsPlay = true
        playIfWanted()
        return
      case 'pause':
        pause()
        return
      case 'destroy':
        destroyPlayer()
        return
    }
  }

  const onMessage = (event: MessageEvent): void => {
    // Én kanal, fra rammens eget foreldervindu, bare én gang – og bare når
    // verten står der den skal og forelderen er en app den er bygget for.
    if (port || event.source !== win.parent || win.parent === win) return
    if (!accepts(win.location.origin, event.origin)) return
    const requested = playerInitVersion(event.data)
    if (requested === null || event.ports.length !== 1) return
    version = requested
    port = event.ports[0]
    port.onmessage = (message) => handle(parsePlayerCommand(message.data, version))
  }

  // Skjult fane: pause, og ikke gjenoppta av seg selv – heller ikke en spiller
  // som ennå ikke var klar.
  const onVisibility = (): void => {
    if (!visible()) pause()
  }

  win.addEventListener('message', onMessage)
  doc.addEventListener('visibilitychange', onVisibility)
  return () => {
    win.removeEventListener('message', onMessage)
    doc.removeEventListener('visibilitychange', onVisibility)
    destroyPlayer()
    port?.close()
    port = null
  }
}
