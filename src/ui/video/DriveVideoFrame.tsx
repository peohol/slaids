/**
 * Google Drives egen videospiller i en ramme (§ 26.1, etappe 3).
 *
 * Drive har ikke noe spiller-API, så rammen lastes rett fra Drive
 * (`/file/d/ID/preview`) i Slaids' dokument, ikke gjennom avspillingsverten:
 * det finnes ingen Google-kode å isolere, og verten ville ikke tilføre noe.
 * Rammen er den som ble prøvd i etappe 2 (docs/GOOGLE_DRIVE_VIDEO.md):
 *
 * - sandkasse med bare skript og Drives egen origin – ingen popup, ingen
 *   navigering av Slaids (Drives «Pop-out» gjør derfor ingenting; Slaids har
 *   sin egen «Åpne i Google Drive»);
 * - bare fullskjerm delegert;
 * - ingen avsender, så delingslenken aldri når Google.
 *
 * Slaids kan verken pause, spole eller høre om feil. Derfor fjernes rammen
 * helt når komponenten forsvinner (sidebytte, lukket dialog) og når fanen
 * skjules (`onStop`), så ingen lyd kan fortsette; plassholderen kommer
 * tilbake, og posisjonen glemmes.
 */

import { useEffect, useRef } from 'react'
import type { GoogleDriveVideoReference, VideoMedia } from '../../domain/types'
import { driveVideoPreviewUrl, videoDisplayLabel } from '../../domain/video'
import { unscaled } from './VideoPlayerFrame'

/** Sandkassen for Drives spiller: skript og Drives egen origin, ingenting mer. */
export const DRIVE_FRAME_SANDBOX = 'allow-scripts allow-same-origin'

/** Det Drives spiller trenger delegert. */
export const DRIVE_FRAME_ALLOW = 'fullscreen'

export function DriveVideoFrame({
  video,
  unitsPerPixel = 1,
  onStop,
}: {
  video: VideoMedia & { source: GoogleDriveVideoReference }
  /** Som i `VideoPlayerFrame`: rammen får skjermstørrelse også i en nedskalert slide. */
  unitsPerPixel?: number
  /** Fanen ble skjult: rammen må fjernes, for den kan ikke pauses. */
  onStop: () => void
}) {
  const stop = useRef(onStop)
  useEffect(() => {
    stop.current = onStop
  })
  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') stop.current()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  return (
    <iframe
      className="video-player__frame"
      data-testid="video-player-frame"
      data-provider="google-drive"
      title={`Videoavspiller: ${videoDisplayLabel(video)}`}
      src={driveVideoPreviewUrl(video.source)}
      sandbox={DRIVE_FRAME_SANDBOX}
      allow={DRIVE_FRAME_ALLOW}
      allowFullScreen
      referrerPolicy="no-referrer"
      style={unscaled(unitsPerPixel)}
    />
  )
}
