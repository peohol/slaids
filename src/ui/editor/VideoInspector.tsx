/**
 * Hva en video er satt til, og døren til å endre den (§ 26.1, 1A.2, 1B og 3).
 *
 * Brukes både for en videoslide og for en videosone. Endringen gjøres i
 * videodialogen, så den blir én kommando som angres med Ctrl+Z.
 */

import type { VideoMedia, VideoSlide } from '../../domain/types'
import {
  VIDEO_PROVIDERS,
  VIDEO_PROVIDER_LABELS,
  formatTimecode,
  hasPlaybackOptions,
  openAtProviderLabel,
  providerList,
  videoDisplayLabel,
  videoHasAccessKey,
  videoLinkGrantsAccess,
  videoWatchUrl,
} from '../../domain/video'
import { Icon } from '../components/Icon'
import { InspectorHeader, InspectorPanel } from './InspectorParts'

/** Videoens valg som korte linjer, for panelet. */
export function videoSummaryLines(video: VideoMedia): string[] {
  const { startSeconds, endSeconds, autoplay, muted } = video.playback
  const lines = [`${VIDEO_PROVIDER_LABELS[video.source.provider]}: ${videoDisplayLabel(video)}`]
  if (videoLinkGrantsAccess(video.source)) {
    lines.push(
      videoHasAccessKey(video.source) && video.source.provider === 'vimeo'
        ? 'Unotert video: delingsnøkkelen lagres og følger med når presentasjonen deles eller eksporteres'
        : 'Lenken gir tilgang til filen: den lagres og følger med når presentasjonen deles eller eksporteres',
    )
  }
  if (!hasPlaybackOptions(video.source.provider)) {
    const name = VIDEO_PROVIDER_LABELS[video.source.provider]
    lines.push(`Spilles med ${name}s egne kontroller, inne i Slaids bare på større skjermer; på telefon åpnes den i ${name}`)
  }
  if (startSeconds > 0 || endSeconds !== null) {
    lines.push(`Spilles fra ${formatTimecode(startSeconds)} til ${endSeconds !== null ? formatTimecode(endSeconds) : 'slutten'}`)
  }
  if (autoplay) lines.push('Starter automatisk når seeren har tillatt det')
  if (muted) lines.push('Starter uten lyd')
  return lines
}

/** Oppsummeringen og knappene, delt av videoslide og videosone. */
export function VideoDetails({ video, onEdit }: { video: VideoMedia | null; onEdit: () => void }) {
  return (
    <div className="video-details" data-testid="video-details">
      {video ? (
        videoSummaryLines(video).map((line) => (
          <p key={line} className="hint">
            {line}
          </p>
        ))
      ) : (
        <p className="hint">Ingen video valgt ennå.</p>
      )}
      <div className="inspector__actions">
        <button type="button" className="btn btn--sm" onClick={onEdit} data-testid="video-inspector-edit">
          <Icon name="video" size={14} /> {video ? 'Endre video' : 'Legg inn video'}
        </button>
        {video && (
          <a
            className="btn btn--sm"
            href={videoWatchUrl(video)}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="video-inspector-open"
          >
            <Icon name="external" size={14} /> {openAtProviderLabel(video)}
          </a>
        )}
      </div>
    </div>
  )
}

export function VideoInspector({ slide, onEdit }: { slide: VideoSlide; onEdit: () => void }) {
  return (
    <InspectorPanel>
      <InspectorHeader
        icon="video"
        title="Videoslide"
        detail={`Én video fra ${providerList(VIDEO_PROVIDERS, 'eller')} over hele siden. Siden har ingen soner, tittel eller logo; videoen spilles av i presentasjonsmodus.`}
      />
      <section className="inspector__section">
        <h2 className="inspector__heading">Video</h2>
        <VideoDetails video={slide.video} onEdit={onEdit} />
      </section>
    </InspectorPanel>
  )
}
