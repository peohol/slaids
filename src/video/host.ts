/**
 * Avspillingsverten: den eneste koden som snakker med Googles IFrame Player API
 * (§ 26.1, 1A.0 og 1A.3).
 *
 * Kjører i `video-player.html` på en egen origin, i en ramme Slaids lager. Den
 * tar imot én `MessageChannel` fra sitt eget foreldervindu, og gjør deretter
 * bare det protokollen tillater: laste én video, spille, pause og rive ned.
 * Den sender bare tilbake hendelser protokollen kjenner. Ingen andre meldinger
 * besvares, og ingenting fra Slaids evalueres.
 *
 * Bare dokumentert API brukes: `YT.Player` med `host` satt til den
 * personvernforbedrede `youtube-nocookie.com`, `playerVars` fra
 * developers.google.com/youtube/player_parameters og hendelsene `onReady`,
 * `onStateChange`, `onError` og `onAutoplayBlocked`. Ingen udokumenterte
 * parametre, og ingenting som skjuler reklame eller YouTubes egne kontroller.
 */

import {
  isPlayerInit,
  parsePlayerCommand,
  playerStateFromCode,
  type PlayerCommand,
  type PlayerEvent,
} from './protocol'

/** Den delen av `YT` som brukes her. */
interface YouTubePlayer {
  playVideo(): void
  pauseVideo(): void
  mute(): void
  destroy(): void
}

interface YouTubeNamespace {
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

let port: MessagePort | null = null
let player: YouTubePlayer | null = null
let api: Promise<YouTubeNamespace> | null = null
/** Øker for hver lasting, så en sen tilbakemelding fra en forrige video ignoreres. */
let generation = 0

function send(event: PlayerEvent): void {
  port?.postMessage(event)
}

/** API-klienten, lastet én gang. En feilet lasting kan prøves igjen. */
function loadApi(): Promise<YouTubeNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (api) return api
  api = new Promise<YouTubeNamespace>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('timeout')), API_TIMEOUT_MS)
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timer)
      if (window.YT?.Player) resolve(window.YT)
      else reject(new Error('missing'))
    }
    const script = document.createElement('script')
    script.src = API_URL
    script.async = true
    script.onerror = () => {
      window.clearTimeout(timer)
      script.remove()
      reject(new Error('blocked'))
    }
    document.head.append(script)
  }).catch((error: unknown) => {
    api = null
    throw error
  })
  return api
}

function destroyPlayer(): void {
  generation += 1
  const current = player
  player = null
  try {
    current?.destroy()
  } catch {
    // En spiller som allerede er borte, er det vi ville.
  }
  const host = document.getElementById('player')
  if (host) host.replaceChildren()
}

async function load(command: Extract<PlayerCommand, { type: 'load' }>): Promise<void> {
  destroyPlayer()
  const mine = generation
  let yt: YouTubeNamespace
  try {
    yt = await loadApi()
  } catch {
    if (mine === generation) send({ type: 'api-unavailable' })
    return
  }
  if (mine !== generation) return

  const target = document.createElement('div')
  document.getElementById('player')?.append(target)
  const playerVars: Record<string, string | number> = {
    enablejsapi: 1,
    origin: window.location.origin,
    playsinline: 1,
    autoplay: 0,
    start: command.startSeconds,
  }
  if (command.endSeconds !== null) playerVars.end = command.endSeconds

  const created: YouTubePlayer = new yt.Player(target, {
    host: NOCOOKIE_HOST,
    videoId: command.videoId,
    width: '100%',
    height: '100%',
    playerVars,
    events: {
      onReady: () => {
        if (mine !== generation) return
        if (command.muted) created.mute()
        send({ type: 'ready' })
        if (command.play) created.playVideo()
      },
      onStateChange: (event) => {
        if (mine !== generation) return
        const state = playerStateFromCode(event.data)
        if (state) send({ type: 'state', state })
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
  player = created
}

function handle(command: PlayerCommand | null): void {
  if (!command) return
  switch (command.type) {
    case 'load':
      void load(command)
      return
    case 'play':
      player?.playVideo()
      return
    case 'pause':
      player?.pauseVideo()
      return
    case 'destroy':
      destroyPlayer()
      return
  }
}

window.addEventListener('message', (event) => {
  // Én kanal, fra rammens eget foreldervindu, og bare én gang.
  if (port || event.source !== window.parent || !isPlayerInit(event.data)) return
  if (event.ports.length !== 1) return
  port = event.ports[0]
  port.onmessage = (message) => handle(parsePlayerCommand(message.data))
})

// Skjult fane: pause, og ikke gjenoppta av seg selv.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') player?.pauseVideo()
})
