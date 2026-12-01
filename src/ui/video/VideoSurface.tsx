/**
 * En video der den står: i en sone, på en videoslide eller i forhåndsvisningen
 * (§ 26.1, 1A.2 og 1A.3). Én komponent for alle tre.
 *
 * Uten avspillingskapabilitet (`VideoPlayback.tsx`) er den bare plassholderen,
 * og kan aldri starte noe. Med den tilbyr plassholderen «Spill av» og «Åpne i
 * YouTube», og spilleren monteres først når seeren har valgt det – eller når
 * forfatteren ba om automatisk start og seeren allerede har tillatt spilleren
 * i denne visningen.
 *
 * Ingenting legges over en aktiv spiller. Beskjeder og knapper står i
 * plassholderen, som erstatter spilleren når den ikke spiller; en beskjed som
 * må gis mens den spiller, går til flaten rundt (`notify`).
 *
 * Spilleren monteres bare når den faktisk har minst 200 × 200 CSS-piksler på
 * skjermen. Blir den mindre (rotasjon, vindusstørrelse), avsluttes den. Er det
 * ikke plass, tilbys «Spill av større» på en egen flate, eller bare «Åpne i
 * YouTube».
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { VideoMedia } from '../../domain/types'
import { videoWatchUrl } from '../../domain/video'
import { Icon } from '../components/Icon'
import {
  AUTOPLAY_BLOCKED_MESSAGE,
  PLAYER_UNAVAILABLE_MESSAGE,
  TOO_SMALL_MESSAGE,
  playerErrorMessage,
} from './playerMessages'
import { useVideoPlayback } from './VideoPlayback'
import { VideoPlaceholder } from './VideoPlaceholder'
import { YouTubePlayer, type PlayerFailure } from './YouTubePlayer'
import { holdsPlayer, useVisibleSize } from './useVisibleSize'

/** Teksten som forteller hva «Spill av» gjør, før seeren har valgt det. */
export const EXTERNAL_PLAYER_NOTE = 'Avspilling laster YouTube-spilleren fra YouTube.'

interface Session {
  /** Øker for hver start, så en ny start alltid er en ny spiller. */
  token: number
  play: boolean
}

function failureMessage(failure: PlayerFailure): string {
  return failure.kind === 'unavailable' ? PLAYER_UNAVAILABLE_MESSAGE : playerErrorMessage(failure.code)
}

export function VideoSurface({
  video,
  variant,
  playKey,
  startOnMount = false,
}: {
  video: VideoMedia | null
  variant: 'zone' | 'slide'
  /** Videoens identitet på siden: sonens innholds-id eller slidens id. */
  playKey: string
  /**
   * Start med en gang flaten har plass – for den store visningen, som seeren
   * åpnet ved å be om avspilling. Bare én gang per montering.
   */
  startOnMount?: boolean
}) {
  const capability = useVideoPlayback()
  const boxRef = useRef<HTMLDivElement>(null)
  const size = useVisibleSize(boxRef)
  const [session, setSession] = useState<Session | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const tokens = useRef(0)
  const roomy = holdsPlayer(size)
  const origin = capability?.playerOrigin ?? null

  const start = useCallback((play: boolean) => {
    tokens.current += 1
    setMessage(null)
    setSession({ token: tokens.current, play })
  }, [])

  // En spiller som ikke lenger har plass, eller som en stor visning har tatt
  // over for, avsluttes. Seeren kan starte den igjen.
  const running = session !== null && video !== null && origin !== null
  const blocked = running && (!roomy || capability?.largeOpen === true)
  // Justert under tegningen, ikke i en effekt: spilleren skal aldri tegnes
  // én gang til i en flate som ikke lenger har plass til den.
  if (blocked) {
    setSession(null)
    if (!roomy) setMessage(TOO_SMALL_MESSAGE)
  }

  // Seeren ba om avspilling før denne flaten fantes («Spill av større»).
  const pendingStart = useRef(startOnMount)
  useEffect(() => {
    if (!pendingStart.current || !roomy || origin === null || video === null) return
    pendingStart.current = false
    start(true)
  }, [origin, roomy, start, video])

  // Automatisk start: bare med seerens tillatelse, bare for den ene videoen
  // flaten har valgt, bare når den har plass, mer enn halvparten er synlig og
  // fanen vises – og bare én gang per sideaktivering.
  const autoplayCandidate =
    capability !== null &&
    origin !== null &&
    video !== null &&
    video.playback.autoplay &&
    capability.externalAllowed &&
    capability.autoplayKey === playKey &&
    !capability.largeOpen &&
    roomy &&
    session === null
  useEffect(() => {
    const element = boxRef.current
    if (!autoplayCandidate || !capability || !element) return
    let cancelled = false
    const tryStart = (visibleEnough: boolean): void => {
      if (cancelled || !visibleEnough || document.visibilityState !== 'visible') return
      if (capability.claimAutoplay(playKey)) start(true)
    }
    if (typeof IntersectionObserver !== 'function') {
      tryStart(true)
      return () => {
        cancelled = true
      }
    }
    const observer = new IntersectionObserver(
      (entries) => tryStart(entries.some((entry) => entry.intersectionRatio > 0.5)),
      { threshold: [0.5, 0.75, 1] },
    )
    observer.observe(element)
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [autoplayCandidate, capability, playKey, start])

  const live = running && !blocked ? session : null
  const playerOrigin = origin

  return (
    <div
      ref={boxRef}
      className={`video-surface video-surface--${variant}`}
      data-testid="video-surface"
      data-playing={live ? '' : undefined}
    >
      {live && video && playerOrigin ? (
        <YouTubePlayer
          key={`${live.token}:${video.source.videoId}`}
          video={video}
          origin={playerOrigin}
          play={live.play}
          onFailure={(failure) => {
            setSession(null)
            setMessage(failureMessage(failure))
          }}
          onAutoplayBlocked={() => capability?.notify(AUTOPLAY_BLOCKED_MESSAGE)}
        />
      ) : (
        <VideoPlaceholder video={video} variant={variant} message={capability ? message : null}>
          {capability && video ? (
            <VideoActions
              video={video}
              canPlayHere={playerOrigin !== null && roomy}
              onPlay={() => {
                capability.allowExternal()
                start(true)
              }}
              onPlayLarge={
                playerOrigin !== null && !roomy && capability.openLarge
                  ? () => {
                      capability.allowExternal()
                      setMessage(null)
                      capability.openLarge?.(video, playKey)
                    }
                  : null
              }
              showNote={playerOrigin !== null && !capability.externalAllowed}
            />
          ) : null}
        </VideoPlaceholder>
      )}
    </div>
  )
}

/** Knappene i en plassholder som kan spilles av. Delt med den store visningen. */
export function VideoActions({
  video,
  canPlayHere,
  onPlay,
  onPlayLarge,
  showNote,
}: {
  video: VideoMedia
  canPlayHere: boolean
  onPlay: () => void
  onPlayLarge: (() => void) | null
  showNote: boolean
}) {
  return (
    <>
      {canPlayHere && (
        <button type="button" className="video-action video-action--play" data-testid="video-play" onClick={onPlay}>
          <Icon name="play" size={18} /> Spill av
        </button>
      )}
      {!canPlayHere && onPlayLarge && (
        <button
          type="button"
          className="video-action video-action--play"
          data-testid="video-play-large"
          onClick={onPlayLarge}
        >
          <Icon name="expand" size={18} /> Spill av større
        </button>
      )}
      <a
        className="video-action"
        data-testid="video-open-youtube"
        href={videoWatchUrl(video)}
        target="_blank"
        rel="noopener noreferrer"
      >
        <Icon name="external" size={16} /> Åpne i YouTube
      </a>
      {showNote && (canPlayHere || onPlayLarge) && (
        <span className="video-placeholder__note">{EXTERNAL_PLAYER_NOTE}</span>
      )}
    </>
  )
}
