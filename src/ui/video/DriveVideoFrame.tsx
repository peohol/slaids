/**
 * Google Drives egen videospiller i en ramme (§ 26.1, etappe 3).
 *
 * Drive har ikke noe spiller-API, så rammen lastes rett fra Drive
 * (`/file/d/ID/preview`) i Slaids' dokument, ikke gjennom avspillingsverten:
 * det finnes ingen Google-kode å isolere, og verten ville ikke tilføre noe.
 * Rammen er den som ble prøvd i etappe 2 (docs/GOOGLE_DRIVE_VIDEO.md):
 *
 * - sandkasse med bare skript og Drives egen origin – ingen popup, ingen
 *   navigering av Slaids (Drives «Pop-out» gjør derfor ingenting);
 * - bare fullskjerm delegert;
 * - ingen avsender, så delingslenken aldri når Google.
 *
 * Slaids kan verken pause, spole eller høre om feil: viser Drive en feilside
 * eller en innloggingsblokkering i rammen, får Slaids ikke vite det. Derfor
 * står en egen linje under spilleren – aldri oppå den – med «Lukk spilleren»
 * og «Åpne i Google Drive», så seeren alltid har en vei videre uten å bytte
 * side. Linjens høyde regnes med i Drives minste flate (`videoPlayers.ts`).
 *
 * Rammen fjernes helt når seeren lukker den, når komponenten forsvinner
 * (sidebytte, lukket dialog) og når fanen skjules, så ingen lyd kan
 * fortsette; plassholderen kommer tilbake, og posisjonen glemmes.
 */

import { useEffect, useRef, type CSSProperties } from 'react'
import type { GoogleDriveVideoReference, VideoMedia } from '../../domain/types'
import { driveVideoPreviewUrl, openAtProviderLabel, videoDisplayLabel, videoWatchUrl } from '../../domain/video'
import { Icon } from '../components/Icon'
import { unscaled } from './VideoPlayerFrame'
import { DRIVE_CONTROL_BAR_PX } from './videoPlayers'

/** Sandkassen for Drives spiller: skript og Drives egen origin, ingenting mer. */
export const DRIVE_FRAME_SANDBOX = 'allow-scripts allow-same-origin'

/** Det Drives spiller trenger delegert. */
export const DRIVE_FRAME_ALLOW = 'fullscreen'

export function DriveVideoFrame({
  video,
  unitsPerPixel = 1,
  onClose,
}: {
  video: VideoMedia & { source: GoogleDriveVideoReference }
  /** Som i `VideoPlayerFrame`: rammen og linjen får skjermstørrelse også i en nedskalert slide. */
  unitsPerPixel?: number
  /** Seeren lukket spilleren, eller fanen ble skjult: rammen må fjernes, for den kan ikke pauses. */
  onClose: () => void
}) {
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') close.current()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  const style = { ...unscaled(unitsPerPixel), '--video-drive-bar': `${DRIVE_CONTROL_BAR_PX}px` } as CSSProperties
  return (
    <div className="video-drive" data-testid="video-drive" style={style}>
      <iframe
        className="video-player__frame video-drive__frame"
        data-testid="video-player-frame"
        data-provider="google-drive"
        title={`Videoavspiller: ${videoDisplayLabel(video)}`}
        src={driveVideoPreviewUrl(video.source)}
        sandbox={DRIVE_FRAME_SANDBOX}
        allow={DRIVE_FRAME_ALLOW}
        allowFullScreen
        referrerPolicy="no-referrer"
      />
      <div className="video-drive__bar" role="group" aria-label={`Google Drive-video: ${videoDisplayLabel(video)}`}>
        <button type="button" className="video-drive__action" data-testid="video-drive-close" onClick={onClose}>
          <Icon name="close" size={14} /> Lukk spilleren
        </button>
        <a
          className="video-drive__action"
          data-testid="video-drive-open"
          href={videoWatchUrl(video)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon name="external" size={14} /> {openAtProviderLabel(video)}
        </a>
        <span className="video-drive__hint">Vises ikke videoen? Åpne den i Google Drive.</span>
      </div>
    </div>
  )
}
