/**
 * Hvem som kan starte en video, og hvor (§ 26.1, 1A.2 og 1A.3).
 *
 * En video tegnes som en lokal plassholder overalt: i filmstripen, på
 * redigeringsflaten, i biblioteket, i forhåndsvisningen og i PDF. Bare to
 * flater gir den en avspillingskapabilitet: den aktive siden i
 * presentasjonsmodus (privat og delt) og den eksplisitte forhåndsvisningen i
 * videodialogen. Det avgjøres av om treet har fått denne konteksten – aldri av
 * `isStatic`, som også er sann i presentasjonsmodus.
 *
 * Konteksten bærer også seerens valg: YouTube kontaktes først når seeren selv
 * har trykket «Spill av». Etter det kan en video som forfatteren har merket for
 * automatisk start, starte av seg selv på senere sider i samme visning – men
 * aldri før, og forfatterens valg er aldri samtykke på seerens vegne.
 */

import { createContext, useContext } from 'react'
import type { VideoMedia } from '../../domain/types'

export interface VideoPlaybackCapability {
  /** Avspillingsvertens origin. Er den `null`, kan bare «Åpne i YouTube» tilbys. */
  playerOrigin: string | null
  /** Om seeren har valgt å laste den eksterne spilleren i denne visningen. */
  externalAllowed: boolean
  /** Seeren har trykket «Spill av»: det gjelder resten av visningen. */
  allowExternal: () => void
  /**
   * Hvilken video på siden som får starte av seg selv, om noen. Høyst én per
   * sideaktivering, valgt av flaten (første kvalifiserte i rekkefølge).
   */
  autoplayKey: string | null
  /** Bruker opp den automatiske starten for denne aktiveringen. Sann første gang. */
  claimAutoplay: (key: string) => boolean
  /** Vis videoen stort på en egen flate, fordi den ikke har plass der den står. */
  openLarge: ((video: VideoMedia, key: string) => void) | null
  /** Om en stor visning er åpen – da er alle andre spillere på siden stanset. */
  largeOpen: boolean
  /** En kort beskjed utenfor spilleren, f.eks. når nettleseren stoppet autoplay. */
  notify: (message: string) => void
}

const VideoPlaybackContext = createContext<VideoPlaybackCapability | null>(null)

export const VideoPlaybackProvider = VideoPlaybackContext.Provider

/** Avspillingskapabiliteten her, eller `null` der ingenting kan spilles. */
export function useVideoPlayback(): VideoPlaybackCapability | null {
  return useContext(VideoPlaybackContext)
}
