/**
 * «Spill av større»: én video på en egen, midlertidig flate (§ 26.1, 1A.3).
 *
 * Tilbys når en videosone er for liten til en spiller der den står. Flaten
 * dekker vinduet, med Slaids' egen «Tilbake»-knapp over spilleren – aldri
 * oppå den – så seeren alltid kommer tilbake, også når spillerens ramme har
 * tatt tastaturfokuset. Mens den er åpen er alle andre spillere på siden
 * stanset (`largeOpen`). Er også denne flaten for liten, tilbyr plassholderen
 * bare «Åpne i YouTube» (eller Vimeo).
 *
 * Beskjeder fra spilleren her (f.eks. at nettleseren stoppet avspillingen)
 * står i flatens egen linje, ikke i presentasjonens kontroller bak den.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { VideoMedia } from '../../domain/types'
import { videoDisplayLabel } from '../../domain/video'
import { Icon } from '../components/Icon'
import { VideoPlaybackProvider, useVideoPlayback } from './VideoPlayback'
import { VideoSurface } from './VideoSurface'

export function VideoLargeView({
  video,
  playKey,
  onClose,
}: {
  video: VideoMedia
  playKey: string
  onClose: () => void
}) {
  const outer = useVideoPlayback()
  const back = useRef<HTMLButtonElement>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // Den store flaten er selv den eneste spilleren: ingen automatisk start, ingen
  // ny «større», knappene i plassholderen og beskjedene i sin egen linje.
  const capability = useMemo(
    () =>
      outer
        ? {
            ...outer,
            autoplayChoice: null,
            reportAutoplayReady: () => {},
            openLarge: null,
            largeOpen: false,
            closeLarge: null,
            reportCramped: null,
            reportPlaying: () => {},
            notify: setNotice,
          }
        : null,
    [outer],
  )
  useEffect(() => back.current?.focus(), [])

  return (
    <div
      className="video-large"
      role="dialog"
      aria-modal="true"
      aria-label={`Video: ${videoDisplayLabel(video)}`}
      data-testid="video-large"
      onClick={(event) => event.stopPropagation()}
    >
      <div className="video-large__bar">
        <button ref={back} type="button" className="present-controls__btn" data-testid="video-large-close" onClick={onClose}>
          <Icon name="chevron-left" size={20} /> Tilbake
        </button>
        <span className="video-large__title">{videoDisplayLabel(video)}</span>
        {notice && (
          <span className="video-large__notice" role="status" data-testid="video-large-notice">
            {notice}
          </span>
        )}
      </div>
      <div className="video-large__stage">
        <VideoPlaybackProvider value={capability}>
          <VideoSurface video={video} variant="slide" playKey={playKey} startOnMount />
        </VideoPlaybackProvider>
      </div>
    </div>
  )
}
