/**
 * Hvor og hvordan en video kan spilles inne i Slaids (§ 26.1, etappe 1A, 1B og 3).
 *
 * To slags spillere: YouTube og Vimeo spilles i den isolerte
 * avspillingsverten, som må finnes (`playerOrigin`). Google Drive har ikke
 * noe spiller-API og vises som Drives egen spiller i en ramme
 * (`DriveVideoFrame.tsx`) – men ikke på telefon, der Drive blokkerer rammen
 * for innloggede seere og kontrollene dekker videoen. Der tilbys bare «Åpne i
 * Google Drive». Én modul svarer, så plassholderen, den store visningen og
 * presentasjonens knapplinje aldri er uenige.
 */

import type { VideoProvider, VideoReference } from '../../domain/types'
import { VIDEO_PROVIDER_LABELS, isHostVideoSource } from '../../domain/video'

export interface PlayerSize {
  width: number
  height: number
}

/**
 * Høyden (CSS-piksler) på Slaids' egen linje under Drives spiller, med «Lukk
 * spilleren» og «Åpne i Google Drive» (`DriveVideoFrame.tsx`).
 */
export const DRIVE_CONTROL_BAR_PX = 40

/**
 * Den minste flaten (CSS-piksler) spilleren er brukbar i. YouTube krever
 * 200 × 200, og Slaids bruker det samme for Vimeo. Drives spiller klipper
 * bildet og kontrollene under omtrent 320 × 300 (observert i etappe 2), og
 * Slaids' linje under den kommer i tillegg.
 */
export const MIN_PLAYER_SIZE: { [P in VideoProvider]: PlayerSize } = {
  youtube: { width: 200, height: 200 },
  vimeo: { width: 200, height: 200 },
  'google-drive': { width: 320, height: 300 + DRIVE_CONTROL_BAR_PX },
}

/** Den minste siden en telefon har (CSS-piksler); et nettbrett har mer. */
const PHONE_MAX_SHORT_SIDE_PX = 600

/**
 * Om seeren er på en telefon: berøring som viktigste peker og en liten
 * skjerm. Skjermen, ikke vinduet, så et smalt vindu på en PC ikke regnes med.
 */
export function isPhoneDevice(win: Pick<Window, 'matchMedia' | 'screen'> | undefined = globalThis.window): boolean {
  if (!win?.matchMedia || !win.screen) return false
  const shortSide = Math.min(win.screen.width, win.screen.height)
  return win.matchMedia('(pointer: coarse)').matches && shortSide > 0 && shortSide < PHONE_MAX_SHORT_SIDE_PX
}

/** Hvorfor videoen ikke kan spilles inne i Slaids her, eller `null` når den kan. */
export type NotPlayableReason = 'no-host' | 'phone'

export function notPlayableReason(
  source: VideoReference,
  playerOrigin: string | null,
  phone: boolean = isPhoneDevice(),
): NotPlayableReason | null {
  if (isHostVideoSource(source)) return playerOrigin !== null ? null : 'no-host'
  return phone ? 'phone' : null
}

/** Om videoen kan spilles inne i Slaids her (med plass nok), eller bare åpnes hos leverandøren. */
export function canPlayInSlaids(source: VideoReference, playerOrigin: string | null, phone?: boolean): boolean {
  return notPlayableReason(source, playerOrigin, phone) === null
}

/** Teksten i plassholderen når videoen bare kan åpnes hos leverandøren, eller `null`. */
export function notPlayableNote(reason: NotPlayableReason | null, provider: VideoProvider): string | null {
  return reason === 'phone'
    ? `${VIDEO_PROVIDER_LABELS[provider]}-video spilles inne i Slaids bare på større skjermer. På telefon åpnes den i ${VIDEO_PROVIDER_LABELS[provider]}.`
    : null
}

/** Om flaten er stor nok til leverandørens spiller. */
export function holdsPlayer(size: PlayerSize | null, provider: VideoProvider): boolean {
  const min = MIN_PLAYER_SIZE[provider]
  return size !== null && size.width >= min.width && size.height >= min.height
}
