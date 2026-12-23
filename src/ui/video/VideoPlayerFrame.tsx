/**
 * Én aktiv videospiller – YouTube eller Vimeo – i den isolerte
 * avspillingsverten (§ 26.1, 1A.3 og 1B). Rammen og kanalen er de samme for
 * alle leverandører; bare verten vet hvilket API den snakker med.
 *
 * Rammen lastes fra vertens egne origin (`src/video/playerOrigin.ts`) og får
 * ingen avsender fra Slaids, så verken delingslenken, spørring eller fragment
 * når verten eller leverandøren. Sandkassen gir verten dens egen origin – ikke
 * Slaids' – og det den trenger for leverandørens spiller: skript, fullskjerm,
 * popup for leverandørens egne lenker. Den kan ikke navigere Slaids-siden.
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
import type { HostVideoReference, VideoMedia } from '../../domain/types'
import { copyVideoSource, videoDisplayLabel } from '../../domain/video'
import {
  parsePlayerEvent,
  playerInitMessage,
  type PlayerCommand,
  type PlayerErrorReason,
  type PlayerState,
} from '../../video/protocol'
import { VIDEO_PLAYER_PATH } from '../../video/playerOrigin'

/** Så lenge venter Slaids på at spilleren blir klar, før den gir opp. */
const READY_TIMEOUT_MS = 20_000

/** Sandkassen for verten: dens egen origin, aldri Slaids'. */
export const VIDEO_HOST_SANDBOX =
  'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox'

/** Det leverandørenes spillere trenger delegert: avspilling, fullskjerm og bilde-i-bilde. */
export const VIDEO_HOST_ALLOW = 'autoplay; encrypted-media; picture-in-picture; fullscreen'

/** Skalaen rammen trenger for å få skjermstørrelse, eller ingenting når den alt har det. */
export function unscaled(unitsPerPixel: number): CSSProperties | undefined {
  if (!Number.isFinite(unitsPerPixel) || unitsPerPixel <= 0 || Math.abs(unitsPerPixel - 1) < 0.01) return undefined
  const share = `${100 / unitsPerPixel}%`
  return { width: share, height: share, transform: `scale(${unitsPerPixel})`, transformOrigin: '0 0' }
}

export type PlayerFailure = { kind: 'error'; reason: PlayerErrorReason } | { kind: 'unavailable' }

export function VideoPlayerFrame({
  video,
  origin,
  play,
  unitsPerPixel = 1,
  onFailure,
  onAutoplayBlocked,
  onIdleChange,
}: {
  /** Bare leverandører med spiller-API; Google Drive har sin egen ramme (`DriveVideoFrame`). */
  video: VideoMedia & { source: HostVideoReference }
  /** Avspillingsvertens origin. */
  origin: string
  /** Start avspilling så snart spilleren er klar. */
  play: boolean
  /**
   * Hvor mange av flatens enheter én skjermpiksel er. Rammen legges ut i
   * skjermstørrelse og skaleres tilbake, så spillerens kontroller får sin
   * naturlige størrelse også i en nedskalert slide.
   */
  unitsPerPixel?: number
  onFailure: (failure: PlayerFailure) => void
  onAutoplayBlocked?: () => void
  /** Videoen spilte ferdig, eller fikk ikke starte av seg selv (`true`), eller spiller igjen (`false`). */
  onIdleChange?: (idle: boolean) => void
}) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const portRef = useRef<MessagePort | null>(null)
  const [state, setState] = useState<PlayerState | 'loading' | 'ready'>('loading')
  // Tilbakekallene leses ved hendelsen, ikke ved oppkoblingen.
  const callbacks = useRef({ onFailure, onAutoplayBlocked, onIdleChange })
  useEffect(() => {
    callbacks.current = { onFailure, onAutoplayBlocked, onIdleChange }
  })
  const command = useRef<PlayerCommand>({
    type: 'load',
    source: copyVideoSource(video.source),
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
          if (event.state === 'ended') callbacks.current.onIdleChange?.(true)
          if (event.state === 'playing') callbacks.current.onIdleChange?.(false)
          return
        case 'error':
          callbacks.current.onFailure({ kind: 'error', reason: event.reason })
          return
        case 'api-unavailable':
          callbacks.current.onFailure({ kind: 'unavailable' })
          return
        case 'autoplay-blocked':
          callbacks.current.onAutoplayBlocked?.()
          callbacks.current.onIdleChange?.(true)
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
