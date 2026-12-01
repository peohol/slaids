/**
 * En video der den står: i en sone, på en videoslide eller i forhåndsvisningen
 * (§ 26.1, 1A.2 og 1A.3). Én komponent for alle tre.
 *
 * Uten avspillingskapabilitet (`VideoPlayback.tsx`) er den bare plassholderen:
 * ren markup som aldri kan starte noe og ikke måler noe. Med den tilbyr
 * plassholderen «Spill av» og «Åpne i YouTube», og spilleren monteres først
 * når seeren har valgt det – eller når forfatteren ba om automatisk start og
 * seeren allerede har tillatt spilleren i denne visningen.
 *
 * Ingenting legges over en aktiv spiller. Beskjeder og knapper står i
 * plassholderen, som erstatter spilleren når den ikke spiller; en beskjed som
 * må gis mens den spiller, går til flaten rundt (`notify`).
 *
 * Spilleren monteres bare når den faktisk har minst 200 × 200 CSS-piksler på
 * skjermen. Blir den mindre (rotasjon, vindusstørrelse), avsluttes den. Er det
 * ikke plass, tilbys «Spill av større» på en egen flate, eller bare «Åpne i
 * YouTube» – utenfor sonen når flaten rundt har plass til det
 * (`reportCramped`), så knappene aldri blir for små til å treffe.
 *
 * Spilleren og knappene får sin naturlige størrelse på skjermen også inne i en
 * nedskalert slide: rammen legges ut i skjermstørrelse og skaleres opp igjen,
 * så YouTubes egne kontroller ikke krymper med sliden.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import type { VideoMedia } from '../../domain/types'
import { videoWatchUrl } from '../../domain/video'
import { Icon } from '../components/Icon'
import {
  AUTOPLAY_BLOCKED_MESSAGE,
  PLAYER_UNAVAILABLE_MESSAGE,
  TOO_SMALL_MESSAGE,
  playerErrorMessage,
} from './playerMessages'
import { useVideoPlayback, type AutoplayReadiness, type VideoPlaybackCapability } from './VideoPlayback'
import { VideoPlaceholder } from './VideoPlaceholder'
import { YouTubePlayer, type PlayerFailure } from './YouTubePlayer'
import { holdsPlayer, useVisibleSize, type VisibleSize } from './useVisibleSize'

/** Teksten som forteller hva «Spill av» gjør, før seeren har valgt det. */
export const EXTERNAL_PLAYER_NOTE = 'Avspilling laster YouTube-spilleren fra YouTube.'

/** Det samme, når visningen også har videoer som starter av seg selv. */
export const EXTERNAL_PLAYER_NOTE_WITH_AUTOPLAY =
  'Avspilling laster YouTube-spilleren fra YouTube. Etterpå kan videoer som er satt til å starte selv, starte automatisk i denne visningen.'

/** Under dette (CSS-piksler, minste side) vises bare det viktigste i plassholderen. */
const COMPACT_CSS_PX = 320

interface Session {
  play: boolean
}

interface SurfaceProps {
  video: VideoMedia | null
  variant: 'zone' | 'slide'
  /** Videoens identitet på siden: sonens innholds-id eller slidens id. */
  playKey: string
  /**
   * Start med en gang flaten har plass – for den store visningen, som seeren
   * åpnet ved å be om avspilling. Bare én gang per montering.
   */
  startOnMount?: boolean
}

function failureMessage(failure: PlayerFailure): string {
  return failure.kind === 'unavailable' ? PLAYER_UNAVAILABLE_MESSAGE : playerErrorMessage(failure.code)
}

export function VideoSurface(props: SurfaceProps) {
  const capability = useVideoPlayback()
  if (!capability) {
    return (
      <div className={`video-surface video-surface--${props.variant}`} data-testid="video-surface">
        <VideoPlaceholder video={props.video} variant={props.variant} />
      </div>
    )
  }
  return <PlayableVideo {...props} capability={capability} />
}

/** Hva en video vet om sin egen automatiske start, ut fra det som er målt. */
function autoplayReadiness({
  eligible,
  size,
  roomy,
  inView,
}: {
  eligible: boolean
  size: VisibleSize | null
  roomy: boolean
  inView: boolean | null
}): AutoplayReadiness {
  if (!eligible) return 'not-ready'
  if (size === null) return 'unknown'
  if (!roomy) return 'not-ready'
  if (inView === null) return 'unknown'
  return inView ? 'ready' : 'not-ready'
}

/** Skjermpiksler som lokale enheter, til CSS-en for knappene og rammen. */
function scaleStyle(size: VisibleSize | null): CSSProperties | undefined {
  return size ? ({ '--video-px': `${size.unitsPerPixel}px` } as CSSProperties) : undefined
}

function PlayableVideo({
  video,
  variant,
  playKey,
  startOnMount = false,
  capability,
}: SurfaceProps & { capability: VideoPlaybackCapability }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const size = useVisibleSize(boxRef)
  const [session, setSession] = useState<Session | null>(null)
  /** Øker for hver start, så en ny start alltid er en ny spiller. */
  const [starts, setStarts] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  const roomy = holdsPlayer(size)
  const origin = capability.playerOrigin
  const { allowExternal, claimAutoplay, notify, reportAutoplayReady, reportCramped } = capability

  const start = useCallback(() => {
    setMessage(null)
    setStarts((count) => count + 1)
    setSession({ play: true })
  }, [])

  // En spiller som ikke lenger har plass, eller som en stor visning har tatt
  // over for, avsluttes. Seeren kan starte den igjen.
  const running = session !== null && video !== null && origin !== null
  const blocked = running && (!roomy || capability.largeOpen)
  // Justert under tegningen, ikke i en effekt: spilleren skal aldri tegnes
  // én gang til i en flate som ikke lenger har plass til den.
  if (blocked) {
    setSession(null)
    if (!roomy) setMessage(TOO_SMALL_MESSAGE)
  }
  // «Ikke plass» gjelder bare så lenge det er sant.
  const shownMessage = message === TOO_SMALL_MESSAGE && roomy ? null : message

  // For liten til å betjenes her: knappene og beskjedene står utenfor sonen.
  const cramped = reportCramped !== null && video !== null && size !== null && !roomy
  useEffect(() => {
    if (!reportCramped) return
    reportCramped(playKey, cramped ? video : null)
    return () => reportCramped(playKey, null)
  }, [cramped, playKey, reportCramped, video])
  useEffect(() => {
    if (cramped && shownMessage) notify(shownMessage)
  }, [cramped, notify, shownMessage])

  // Seeren ba om avspilling før denne flaten fantes («Spill av større»).
  const [pendingStart, setPendingStart] = useState(startOnMount)
  if (pendingStart && roomy && origin !== null && video !== null) {
    setPendingStart(false)
    start()
  }

  // Automatisk start: bare for en merket video, med seerens tillatelse, med
  // plass og mer enn halvparten synlig. Videoen melder hva den vet om seg selv
  // – også «ennå ikke målt», så flaten venter på den før den velger en senere.
  // Flaten velger den første klare i sidens rekkefølge, høyst én per
  // aktivering, og den starter bare om fanen vises akkurat da.
  const eligible =
    origin !== null &&
    video !== null &&
    video.playback.autoplay &&
    capability.externalAllowed &&
    !capability.largeOpen &&
    session === null
  const candidate = eligible && roomy
  /** Om mer enn halvparten er synlig; `null` til observatøren har svart. */
  const [inView, setInView] = useState<boolean | null>(null)
  if (!candidate && inView !== null) setInView(null)
  const observes = typeof IntersectionObserver === 'function'
  useEffect(() => {
    const element = boxRef.current
    if (!candidate || !element || !observes) return
    const observer = new IntersectionObserver(
      (entries) => setInView(entries.some((entry) => entry.intersectionRatio > 0.5)),
      { threshold: [0.5, 0.75, 1] },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [candidate, observes])
  const readiness = autoplayReadiness({ eligible, size, roomy, inView: observes ? inView : true })
  const autoplayReady = readiness === 'ready'
  useEffect(() => {
    reportAutoplayReady(playKey, readiness)
    return () => reportAutoplayReady(playKey, 'not-ready')
  }, [readiness, playKey, reportAutoplayReady])
  // Valgt: start med en gang (justert under tegningen), og bruk opp sidens
  // automatiske start, så ingen annen video tar over plassen etterpå.
  const { activation } = capability
  const chosen =
    autoplayReady && activation !== null && capability.autoplayChoice === playKey && document.visibilityState === 'visible'
  const [autoplayedIn, setAutoplayedIn] = useState<string | null>(null)
  if (chosen && autoplayedIn !== activation) {
    setAutoplayedIn(activation)
    start()
  }
  useEffect(() => {
    if (autoplayedIn !== null && autoplayedIn === activation) claimAutoplay(playKey)
  }, [activation, autoplayedIn, claimAutoplay, playKey])

  const live = running && !blocked ? session : null
  const compact = size !== null && Math.min(size.width, size.height) < COMPACT_CSS_PX

  return (
    <div
      ref={boxRef}
      className={`video-surface video-surface--${variant}`}
      data-testid="video-surface"
      data-playable=""
      data-playing={live ? '' : undefined}
      data-compact={compact ? '' : undefined}
      data-cramped={cramped ? '' : undefined}
      style={scaleStyle(size)}
    >
      {live && video && origin ? (
        <YouTubePlayer
          key={`${starts}:${video.source.videoId}`}
          video={video}
          origin={origin}
          play={live.play}
          unitsPerPixel={size?.unitsPerPixel ?? 1}
          onFailure={(failure) => {
            setSession(null)
            setMessage(failureMessage(failure))
          }}
          onAutoplayBlocked={() => notify(AUTOPLAY_BLOCKED_MESSAGE)}
        />
      ) : (
        <VideoPlaceholder video={video} variant={variant} message={cramped ? null : shownMessage}>
          {video && !cramped ? (
            <VideoActions
              video={video}
              canPlayHere={origin !== null && roomy}
              onPlay={() => {
                allowExternal()
                start()
              }}
              onPlayLarge={
                origin !== null && !roomy && capability.openLarge
                  ? () => {
                      allowExternal()
                      setMessage(null)
                      capability.openLarge?.(video, playKey)
                    }
                  : null
              }
              note={
                origin !== null && !capability.externalAllowed ? externalPlayerNote(capability) : null
              }
            />
          ) : null}
        </VideoPlaceholder>
      )}
    </div>
  )
}

/** Teksten ved «Spill av» for denne visningen. */
export function externalPlayerNote(capability: Pick<VideoPlaybackCapability, 'autoplayInView'>): string {
  return capability.autoplayInView ? EXTERNAL_PLAYER_NOTE_WITH_AUTOPLAY : EXTERNAL_PLAYER_NOTE
}

/** Knappene i en plassholder som kan spilles av. */
export function VideoActions({
  video,
  canPlayHere,
  onPlay,
  onPlayLarge,
  note,
}: {
  video: VideoMedia
  canPlayHere: boolean
  onPlay: () => void
  onPlayLarge: (() => void) | null
  /** Hva avspilling laster, før seeren har valgt det; `null` når det er sagt. */
  note: string | null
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
      {note && (canPlayHere || onPlayLarge) && <span className="video-placeholder__note">{note}</span>}
    </>
  )
}
