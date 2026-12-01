/**
 * Avspillingsverten: den eneste koden som snakker med Googles IFrame Player API
 * (§ 26.1, 1A.0 og 1A.3).
 *
 * Kjører i `video-player.html` på en egen origin, i en ramme Slaids lager. Den
 * tar imot én `MessageChannel` fra sitt eget foreldervindu, og gjør deretter
 * bare det protokollen tillater: laste én video, spille, pause og rive ned.
 *
 * Isolasjonen håndheves her også, ikke bare i appen: verten tar bare imot en
 * kanal når den selv kjører på den konfigurerte, separate origin, og når
 * foreldervinduet er en av app-originene bygget godtar
 * (`playerHostAccepts`). Ellers lastes ingenting fra Google, selv med en
 * gyldig init-melding. Uten konfigurasjon feiler den lukket.
 *
 * Seerens siste ønske gjelder helt til spilleren faktisk starter: en pause
 * eller en skjult fane før spilleren er klar, gjelder også etterpå, og en fane
 * som blir synlig igjen, starter ingenting av seg selv.
 * Den sender bare tilbake hendelser protokollen kjenner. Ingen andre meldinger
 * besvares, og ingenting fra Slaids evalueres.
 *
 * Bare dokumentert API brukes: `YT.Player` med `host` satt til den
 * personvernforbedrede `youtube-nocookie.com`, `playerVars` fra
 * developers.google.com/youtube/player_parameters og hendelsene `onReady`,
 * `onStateChange`, `onError` og `onAutoplayBlocked`. Ingen udokumenterte
 * parametre, og ingenting som skjuler reklame eller YouTubes egne kontroller.
 */

import { playerHostAccepts } from './playerOrigin'
import {
  isPlayerInit,
  parsePlayerCommand,
  playerStateFromCode,
  type PlayerCommand,
  type PlayerEvent,
} from './protocol'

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

declare global {
  interface Window {
    YT?: YouTubeNamespace
    onYouTubeIframeAPIReady?: () => void
  }
}

const API_URL = 'https://www.youtube.com/iframe_api'
const NOCOOKIE_HOST = 'https://www.youtube-nocookie.com'
/** Så lenge venter verten på API-klienten før den melder at den ikke kan lastes. */
const API_TIMEOUT_MS = 15_000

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
  player: YouTubePlayer | null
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
  let current: Current | null = null
  let api: Promise<YouTubeNamespace> | null = null
  /** Øker for hver lasting, så en sen tilbakemelding fra en forrige video ignoreres. */
  let generation = 0

  const send = (event: PlayerEvent): void => port?.postMessage(event)
  const visible = (): boolean => doc.visibilityState !== 'hidden'

  /** API-klienten, lastet én gang. En feilet lasting kan prøves igjen. */
  function loadApi(): Promise<YouTubeNamespace> {
    if (win.YT?.Player) return Promise.resolve(win.YT)
    if (api) return api
    api = new Promise<YouTubeNamespace>((resolve, reject) => {
      const timer = win.setTimeout(() => reject(new Error('timeout')), API_TIMEOUT_MS)
      win.onYouTubeIframeAPIReady = () => {
        win.clearTimeout(timer)
        if (win.YT?.Player) resolve(win.YT)
        else reject(new Error('missing'))
      }
      const script = doc.createElement('script')
      script.src = API_URL
      script.async = true
      script.onerror = () => {
        win.clearTimeout(timer)
        script.remove()
        reject(new Error('blocked'))
      }
      doc.head.append(script)
    }).catch((error: unknown) => {
      api = null
      throw error
    })
    return api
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
    if (current?.player && current.ready && current.wantsPlay && visible()) current.player.playVideo()
  }

  function pause(): void {
    if (!current) return
    current.wantsPlay = false
    if (current.player && current.ready) current.player.pauseVideo()
  }

  async function load(command: Extract<PlayerCommand, { type: 'load' }>): Promise<void> {
    destroyPlayer()
    const mine = generation
    const state: Current = { player: null, ready: false, wantsPlay: command.play && visible() }
    current = state
    let yt: YouTubeNamespace
    try {
      yt = await loadApi()
    } catch {
      if (mine === generation) send({ type: 'api-unavailable' })
      return
    }
    if (mine !== generation) return

    const target = doc.createElement('div')
    mount.append(target)
    const playerVars: Record<string, string | number> = {
      enablejsapi: 1,
      origin: win.location.origin,
      playsinline: 1,
      autoplay: 0,
      start: command.startSeconds,
    }
    if (command.endSeconds !== null) playerVars.end = command.endSeconds

    state.player = new yt.Player(target, {
      host: NOCOOKIE_HOST,
      videoId: command.videoId,
      width: '100%',
      height: '100%',
      playerVars,
      events: {
        onReady: () => {
          if (mine !== generation) return
          state.ready = true
          if (command.muted) state.player?.mute()
          send({ type: 'ready' })
          playIfWanted()
        },
        onStateChange: (event) => {
          if (mine !== generation) return
          const playerState = playerStateFromCode(event.data)
          if (playerState) send({ type: 'state', state: playerState })
        },
        onError: (event) => {
          if (mine !== generation) return
          send({ type: 'error', code: typeof event.data === 'number' && event.data >= 0 ? event.data : 0 })
        },
        onAutoplayBlocked: () => {
          if (mine === generation) send({ type: 'autoplay-blocked' })
        },
      },
    })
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
    if (!isPlayerInit(event.data) || event.ports.length !== 1) return
    port = event.ports[0]
    port.onmessage = (message) => handle(parsePlayerCommand(message.data))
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
