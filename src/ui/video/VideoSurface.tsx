/**
 * En video der den står: i en sone, på en videoslide eller i forhåndsvisningen
 * (§ 26.1, 1A.2 og 1A.3). Én komponent for alle tre.
 *
 * Uten avspillingskapabilitet (`VideoPlayback.tsx`) er den bare plassholderen:
 * ren markup som aldri kan starte noe og ikke måler noe. Med den tilbyr
 * plassholderen «Spill av» og «Åpne i YouTube» (eller Vimeo, Google Drive), og
 * spilleren monteres først når seeren har valgt det – eller når forfatteren ba
 * om automatisk start og seeren allerede har tillatt spilleren fra den
 * leverandøren i denne visningen. Hvilken spiller, og om den kan vises her i
 * det hele tatt (Google Drive ikke på telefon), avgjør `videoPlayers.ts`.
 *
 * Ingenting legges over en aktiv spiller. Beskjeder og knapper står i
 * plassholderen, som erstatter spilleren når den ikke spiller; en beskjed som
 * må gis mens den spiller, går til flaten rundt (`notify`).
 *
 * Spilleren monteres bare når den faktisk har leverandørens minste flate på
 * skjermen (200 × 200 CSS-piksler for YouTube og Vimeo). Blir den mindre (rotasjon, vindusstørrelse), avsluttes den. Er det
 * ikke plass, tilbys «Spill av større» på en egen flate, eller bare «Åpne i
 * …» – utenfor sonen når flaten rundt har plass til det
 * (`reportCramped`), så knappene aldri blir for små til å treffe.
 *
 * En video som er skjult i nøkkelbildet sliden vises i (§ 24.2 H), kan verken
 * starte eller spille: en spiller avsluttes idet overgangen dit begynner, og
 * den automatiske starten venter til videoen blir synlig.
 *
 * Spilleren og knappene får sin naturlige størrelse på skjermen også inne i en
 * nedskalert slide: rammen legges ut i skjermstørrelse og skaleres opp igjen,
 * så leverandørens egne kontroller ikke krymper med sliden.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { VideoMedia, VideoProvider } from '../../domain/types'
import {
  VIDEO_PROVIDER_LABELS,
  isHostVideoSource,
  openAtProviderLabel,
  providerList,
  videoSourceKey,
  videoWatchUrl,
} from '../../domain/video'
import { Icon } from '../components/Icon'
import {
  AUTOPLAY_BLOCKED_MESSAGE,
  TOO_SMALL_MESSAGE,
  playerErrorMessage,
  playerUnavailableMessage,
} from './playerMessages'
import { useVideoPlayback, type AutoplayReadiness, type VideoPlaybackCapability } from './VideoPlayback'
import { VideoPlaceholder } from './VideoPlaceholder'
import { DriveVideoFrame } from './DriveVideoFrame'
import { VideoPlayerFrame, type PlayerFailure } from './VideoPlayerFrame'
import { useVisibleSize, type VisibleSize } from './useVisibleSize'
import { useElementHidden } from '../slide/usePoseDrawing'
import { holdsPlayer, isPhoneDevice, notPlayableNote, notPlayableReason } from './videoPlayers'

/**
 * Teksten som forteller hva «Spill av» gjør, før seeren har valgt det: hvilken
 * leverandør spilleren lastes fra, og – når visningen har videoer derfra som
 * starter av seg selv – at tillatelsen også gjelder dem.
 */
export function externalPlayerNoteText(providers: readonly VideoProvider[], autoplay: boolean): string {
  const unique = [...new Set(providers)]
  if (unique.length === 1) {
    const name = VIDEO_PROVIDER_LABELS[unique[0]]
    const loads = `Avspilling laster ${name}-spilleren fra ${name}.`
    return autoplay
      ? `${loads} Etterpå kan ${name}-videoer som er satt til å starte selv, starte automatisk i denne visningen.`
      : loads
  }
  const loads = `Avspilling laster spilleren fra ${providerList(unique)}.`
  return autoplay
    ? `${loads} Etterpå kan videoer fra samme leverandør som er satt til å starte selv, starte automatisk i denne visningen.`
    : loads
}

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

function failureMessage(failure: PlayerFailure, provider: VideoProvider): string {
  return failure.kind === 'unavailable'
    ? playerUnavailableMessage(provider)
    : playerErrorMessage(failure.reason, provider)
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
  const hidden = useElementHidden(playKey)
  const [session, setSession] = useState<Session | null>(null)
  /** Øker for hver start, så en ny start alltid er en ny spiller. */
  const [starts, setStarts] = useState(0)
  /** Spilleren står, men videoen er ferdig. */
  const [idle, setIdle] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const origin = capability.playerOrigin
  const phone = useMemo(() => isPhoneDevice(), [])
  const unplayable = video ? notPlayableReason(video.source, origin, phone) : null
  /** Om videoen kan spilles inne i Slaids her, når det er plass. */
  const playable = video !== null && unplayable === null
  const roomy = video !== null && holdsPlayer(size, video.source.provider)
  const { allowExternal, claimAutoplay, notify, reportAutoplayReady, reportCramped, reportPlaying } = capability

  const start = useCallback(() => {
    setMessage(null)
    setIdle(false)
    setStarts((count) => count + 1)
    setSession({ play: true })
  }, [])

  // En spiller som ikke lenger har plass, som en stor visning har tatt over
  // for, eller som er skjult for publikum, avsluttes. Seeren kan starte den igjen.
  const running = session !== null && playable
  const blocked = running && (!roomy || capability.largeOpen || hidden)
  // Justert under tegningen, ikke i en effekt: spilleren skal aldri tegnes
  // én gang til i en flate som ikke lenger har plass til den.
  if (blocked) {
    setSession(null)
    if (!roomy) setMessage(TOO_SMALL_MESSAGE)
  }
  // Den store visningen er den samme videoen, så den lukkes når videoen skjules.
  const { closeLarge, largeOpen } = capability
  useEffect(() => {
    if (hidden && largeOpen) closeLarge?.(playKey)
  }, [closeLarge, hidden, largeOpen, playKey])
  // «Ikke plass» gjelder bare så lenge det er sant.
  const shownMessage = message === TOO_SMALL_MESSAGE && roomy ? null : message

  // For liten til å betjenes her: knappene og beskjedene står utenfor sonen.
  const cramped = reportCramped !== null && !hidden && video !== null && size !== null && !roomy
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
  if (pendingStart && roomy && playable) {
    setPendingStart(false)
    start()
  }

  // Automatisk start: bare for en merket video, med seerens tillatelse, med
  // plass og mer enn halvparten synlig. Videoen melder hva den vet om seg selv
  // – også «ennå ikke målt», så flaten venter på den før den velger en senere.
  // Flaten velger den første klare i sidens rekkefølge, høyst én per
  // aktivering, og den starter bare om fanen vises akkurat da.
  const eligible =
    playable &&
    !hidden &&
    video !== null &&
    video.playback.autoplay &&
    capability.allowedProviders.includes(video.source.provider) &&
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
  const playing = live !== null && !idle
  useEffect(() => {
    reportPlaying(playKey, playing)
    return () => reportPlaying(playKey, false)
  }, [playKey, playing, reportPlaying])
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
      {live && video ? (
        isHostVideoSource(video.source) ? (
          origin && (
            <VideoPlayerFrame
              key={`${starts}:${videoSourceKey(video.source)}`}
              video={{ ...video, source: video.source }}
              origin={origin}
              play={live.play}
              unitsPerPixel={size?.unitsPerPixel ?? 1}
              onFailure={(failure) => {
                setSession(null)
                setMessage(failureMessage(failure, video.source.provider))
              }}
              onAutoplayBlocked={() => notify(AUTOPLAY_BLOCKED_MESSAGE)}
              onIdleChange={setIdle}
            />
          )
        ) : (
          <DriveVideoFrame
            key={`${starts}:${videoSourceKey(video.source)}`}
            video={{ ...video, source: video.source }}
            unitsPerPixel={size?.unitsPerPixel ?? 1}
            onClose={() => setSession(null)}
          />
        )
      ) : (
        <VideoPlaceholder
          video={video}
          variant={variant}
          message={cramped ? null : (shownMessage ?? (video ? notPlayableNote(unplayable, video.source.provider) : null))}
        >
          {video && !cramped ? (
            <VideoActions
              video={video}
              canPlayHere={playable && roomy}
              onPlay={() => {
                allowExternal(video.source.provider)
                start()
              }}
              onPlayLarge={
                playable && !roomy && capability.openLarge
                  ? () => {
                      allowExternal(video.source.provider)
                      setMessage(null)
                      capability.openLarge?.(video, playKey)
                    }
                  : null
              }
              note={playable ? externalPlayerNote(capability, [video.source.provider]) : null}
            />
          ) : null}
        </VideoPlaceholder>
      )}
    </div>
  )
}

/**
 * Teksten ved «Spill av» for disse videoenes leverandører i denne visningen,
 * eller `null` når seeren allerede har valgt dem alle.
 */
export function externalPlayerNote(
  capability: Pick<VideoPlaybackCapability, 'allowedProviders' | 'autoplayProviders'>,
  providers: readonly VideoProvider[],
): string | null {
  const pending = [...new Set(providers)].filter((provider) => !capability.allowedProviders.includes(provider))
  if (pending.length === 0) return null
  return externalPlayerNoteText(
    pending,
    pending.some((provider) => capability.autoplayProviders.includes(provider)),
  )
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
        data-testid="video-open-source"
        data-provider={video.source.provider}
        href={videoWatchUrl(video)}
        target="_blank"
        rel="noopener noreferrer"
      >
        <Icon name="external" size={16} /> {openAtProviderLabel(video)}
      </a>
      {note && (canPlayHere || onPlayLarge) && <span className="video-placeholder__note">{note}</span>}
    </>
  )
}
