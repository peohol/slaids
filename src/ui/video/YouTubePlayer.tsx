/**
 * Én aktiv YouTube-spiller, i den isolerte avspillingsverten (§ 26.1, 1A.3).
 *
 * Rammen lastes fra vertens egne origin (`src/video/playerOrigin.ts`) og får
 * ingen avsender fra Slaids, så verken delingslenken, spørring eller fragment
 * når verten eller YouTube. Sandkassen gir verten dens egen origin – ikke
 * Slaids' – og det den trenger for YouTubes spiller: skript, fullskjerm,
 * popup for YouTubes egne lenker. Den kan ikke navigere Slaids-siden.
 *
 * Kommunikasjonen er én `MessageChannel`, sendt én gang til vertens eksakte
 * origin. Hendelser valideres (`src/video/protocol.ts`) før de brukes, og
 * ingenting etter at komponenten er borte, brukes.
 *
 * Når komponenten forsvinner – sidebytte, lukket dialog, en annen video – rives
 * spilleren ned og rammen fjernes, så ingen lyd kan fortsette. En skjult fane
 * pauser avspillingen, og den gjenopptas ikke av seg selv – også når fanen ble
 * skjult før kanalen til verten fantes: da lastes videoen uten å starte.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import type { VideoMedia } from '../../domain/types'
import { videoDisplayLabel } from '../../domain/video'
import {
  parsePlayerEvent,
  playerInitMessage,
  type PlayerCommand,
  type PlayerState,
} from '../../video/protocol'
import { VIDEO_PLAYER_PATH } from '../../video/playerOrigin'

/** Så lenge venter Slaids på at spilleren blir klar, før den gir opp. */
const READY_TIMEOUT_MS = 20_000

/** Sandkassen for verten: dens egen origin, aldri Slaids'. */
export const VIDEO_HOST_SANDBOX =
  'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox'

/** Det YouTubes spiller trenger delegert: avspilling, fullskjerm og bilde-i-bilde. */
export const VIDEO_HOST_ALLOW = 'autoplay; encrypted-media; picture-in-picture; fullscreen'

/** Skalaen rammen trenger for å få skjermstørrelse, eller ingenting når den alt har det. */
function unscaled(unitsPerPixel: number): CSSProperties | undefined {
  if (!Number.isFinite(unitsPerPixel) || unitsPerPixel <= 0 || Math.abs(unitsPerPixel - 1) < 0.01) return undefined
  const share = `${100 / unitsPerPixel}%`
  return { width: share, height: share, transform: `scale(${unitsPerPixel})`, transformOrigin: '0 0' }
}

export type PlayerFailure = { kind: 'error'; code: number } | { kind: 'unavailable' }

export function YouTubePlayer({
  video,
  origin,
  play,
  unitsPerPixel = 1,
  onFailure,
  onAutoplayBlocked,
}: {
  video: VideoMedia
  /** Avspillingsvertens origin. */
  origin: string
  /** Start avspilling så snart spilleren er klar. */
  play: boolean
  /**
   * Hvor mange av flatens enheter én skjermpiksel er. Rammen legges ut i
   * skjermstørrelse og skaleres tilbake, så YouTubes kontroller får sin
   * naturlige størrelse også i en nedskalert slide.
   */
  unitsPerPixel?: number
  onFailure: (failure: PlayerFailure) => void
  onAutoplayBlocked?: () => void
}) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const portRef = useRef<MessagePort | null>(null)
  const [state, setState] = useState<PlayerState | 'loading' | 'ready'>('loading')
  // Tilbakekallene leses ved hendelsen, ikke ved oppkoblingen.
  const callbacks = useRef({ onFailure, onAutoplayBlocked })
  useEffect(() => {
    callbacks.current = { onFailure, onAutoplayBlocked }
  })
  const command = useRef<PlayerCommand>({
    type: 'load',
    videoId: video.source.videoId,
    startSeconds: video.playback.startSeconds,
    endSeconds: video.playback.endSeconds,
    muted: video.playback.muted,
    play,
  })
  /**
   * Seerens siste ønske om avspilling, til kanalen finnes. En pause eller en
   * skjult fane før det gjelder også lastekommandoen, så ingenting starter av
   * seg selv når fanen vises igjen.
   */
  const wantsPlay = useRef(play && document.visibilityState === 'visible')

  const connect = useCallback(() => {
    const frame = frameRef.current
    if (!frame?.contentWindow || portRef.current) return
    const channel = new MessageChannel()
    portRef.current = channel.port1
    channel.port1.onmessage = (message) => {
      if (portRef.current !== channel.port1) return
      const event = parsePlayerEvent(message.data)
      if (!event) return
      switch (event.type) {
        case 'ready':
          setState('ready')
          return
        case 'state':
          setState(event.state)
          return
        case 'error':
          callbacks.current.onFailure({ kind: 'error', code: event.code })
          return
        case 'api-unavailable':
          callbacks.current.onFailure({ kind: 'unavailable' })
          return
        case 'autoplay-blocked':
          callbacks.current.onAutoplayBlocked?.()
          return
      }
    }
    // Til vertens eksakte origin: er rammen et annet sted, leveres ingenting.
    frame.contentWindow.postMessage(playerInitMessage(), origin, [channel.port2])
    channel.port1.postMessage({ ...command.current, play: wantsPlay.current })
  }, [origin])

  // Gir opp hvis spilleren aldri blir klar.
  useEffect(() => {
    if (state !== 'loading') return
    const timer = window.setTimeout(
      () => callbacks.current.onFailure({ kind: 'unavailable' }),
      READY_TIMEOUT_MS,
    )
    return () => window.clearTimeout(timer)
  }, [state])

  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState !== 'hidden') return
      wantsPlay.current = false
      portRef.current?.postMessage({ type: 'pause' })
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      const port = portRef.current
      portRef.current = null
      port?.postMessage({ type: 'destroy' })
      port?.close()
    }
  }, [])

  return (
    <iframe
      ref={frameRef}
      className="video-player__frame"
      data-testid="video-player-frame"
      data-state={state}
      title={`Videoavspiller: ${videoDisplayLabel(video)}`}
      src={`${origin}${VIDEO_PLAYER_PATH}`}
      sandbox={VIDEO_HOST_SANDBOX}
      allow={VIDEO_HOST_ALLOW}
      allowFullScreen
      referrerPolicy="no-referrer"
      onLoad={connect}
      style={unscaled(unitsPerPixel)}
    />
  )
}
