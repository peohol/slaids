/**
 * En video som ikke spilles: den lokale plassholderen (§ 26.1, 1A.2).
 *
 * Tegnes overalt der en video vises uten å spilles – filmstrip, bibliotek,
 * redigeringsflate, sandkasse, agentens forhåndsvisning og PDF – og før seeren
 * har startet den. Den er ren, lokal markup: ingen iframe, ingen skript, intet
 * miniatyrbilde fra leverandøren og ingen nettverksforespørsel av noe slag.
 *
 * Den viser etiketten (eller «YouTube-video»/«Vimeo-video»), kilden og et videomotiv.
 * Handlinger – «Spill av», «Åpne i YouTube/Vimeo/Google Drive», «Legg inn video» – gis inn av
 * flaten rundt som `children`, så en miniatyr aldri kan starte noe.
 */

import type { ReactNode } from 'react'
import type { VideoMedia } from '../../domain/types'
import { VIDEO_PROVIDER_LABELS, formatTimecode, videoDisplayLabel, videoSourceId } from '../../domain/video'
import { Icon } from '../components/Icon'

export function VideoPlaceholder({
  video,
  variant,
  message,
  children,
}: {
  /** `null` for en ufylt videosone. */
  video: VideoMedia | null
  /** En sone har kort og skygge; en videoslide fyller hele flaten kant til kant. */
  variant: 'zone' | 'slide'
  /** En kort tekst under etiketten, f.eks. en feilmelding. */
  message?: string | null
  children?: ReactNode
}) {
  const playback = video?.playback
  const range =
    playback && (playback.startSeconds > 0 || playback.endSeconds !== null)
      ? `${formatTimecode(playback.startSeconds)}–${
          playback.endSeconds !== null ? formatTimecode(playback.endSeconds) : 'slutt'
        }`
      : null
  return (
    <div
      className={`video-placeholder video-placeholder--${variant}`}
      data-testid="video-placeholder"
      data-video-id={video ? videoSourceId(video.source) : undefined}
      data-filled={video ? '' : undefined}
    >
      <div className="video-placeholder__inner">
        <Icon name="video" size={variant === 'slide' ? 96 : 56} />
        <span className="video-placeholder__label" data-testid="video-label">
          {video ? videoDisplayLabel(video) : 'Video'}
        </span>
        <span className="video-placeholder__source">
          {video
            ? [VIDEO_PROVIDER_LABELS[video.source.provider], range].filter(Boolean).join(' · ')
            : 'Ingen video valgt'}
        </span>
        {message && (
          <span className="video-placeholder__message" role="status" data-testid="video-message">
            {message}
          </span>
        )}
        {children && <div className="video-placeholder__actions">{children}</div>}
      </div>
    </div>
  )
}
