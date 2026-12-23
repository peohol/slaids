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
 * Konteksten bærer også seerens valg, per leverandør: YouTube, Vimeo eller Google Drive
 * kontaktes først når seeren selv har trykket «Spill av» på en video derfra.
 * Etter det kan en video fra den samme leverandøren som forfatteren har merket
 * for automatisk start, starte av seg selv på senere sider i samme visning –
 * men aldri før, og et valg for én leverandør gjelder ikke en annen.
 * Forfatterens valg er aldri samtykke på seerens vegne.
 */

import { createContext, useContext } from 'react'
import type { VideoMedia, VideoProvider } from '../../domain/types'

/**
 * Hva en merket video vet om seg selv akkurat nå. `unknown` til den er målt
 * (størrelse og synlighet), så flaten aldri velger en senere video bare fordi
 * en tidligere ennå ikke har rukket å svare.
 */
export type AutoplayReadiness = 'unknown' | 'ready' | 'not-ready'

export interface VideoPlaybackCapability {
  /** Avspillingsvertens origin. Er den `null`, kan bare «Åpne i …» tilbys. */
  playerOrigin: string | null
  /** Leverandørene seeren har valgt å laste spilleren fra i denne visningen. */
  allowedProviders: readonly VideoProvider[]
  /**
   * Seeren har selv startet en video fra denne leverandøren: det gjelder
   * resten av visningen, for den leverandøren. En manuell start bruker også opp
   * sidens automatiske start, så et trykk på én video aldri starter en annen
   * ubedt ved siden av.
   */
  allowExternal: (provider: VideoProvider) => void
  /**
   * Leverandørene som har videoer i visningen som kan starte av seg selv. Da
   * sier teksten ved «Spill av» at tillatelsen også gjelder dem.
   */
  autoplayProviders: readonly VideoProvider[]
  /** Sideaktiveringen den automatiske starten gjelder, eller `null` der ingenting starter av seg selv. */
  activation: string | null
  /**
   * Videoen som nå får starte av seg selv, om noen: den første av sidens
   * merkede videoer (i sidens rekkefølge) som har meldt seg klar – med plass,
   * mer enn halvparten synlig og fanen synlig. Valget venter til alle merkede
   * videoer foran den er målt. Høyst én per sideaktivering.
   */
  autoplayChoice: string | null
  /** En merket video melder om den er klar til å starte av seg selv nå, eller ennå ikke målt. */
  reportAutoplayReady: (key: string, readiness: AutoplayReadiness) => void
  /** Bruker opp den automatiske starten for denne aktiveringen. Sann første gang. */
  claimAutoplay: (key: string) => boolean
  /** Vis videoen stort på en egen flate, fordi den ikke har plass der den står. */
  openLarge: ((video: VideoMedia, key: string) => void) | null
  /** Om en stor visning er åpen – da er alle andre spillere på siden stanset. */
  largeOpen: boolean
  /**
   * Lukk den store visningen av denne videoen, om den er åpen: videoen er
   * skjult for publikum i nøkkelbildet sliden er kommet til (§ 24.2 H).
   */
  closeLarge: ((key: string) => void) | null
  /** En kort beskjed utenfor spilleren, på flaten seeren faktisk ser. */
  notify: (message: string) => void
  /**
   * En video som er for liten til å betjenes der den står, melder seg her med
   * videoen (eller `null` når den har plass igjen eller forsvinner). Flaten
   * rundt tilbyr da knappene utenfor sonen. `null` der flaten ikke har noe
   * sted for dem; da står knappene i plassholderen.
   */
  reportCramped: ((key: string, video: VideoMedia | null) => void) | null
  /** En video melder at den spiller (også på pause), og at den er ferdig eller avsluttet. */
  reportPlaying: (key: string, playing: boolean) => void
  /**
   * En video spiller, står stort, eller er i ferd med å starte av seg selv. Så
   * lenge begynner ikke neste side av seg selv (§ 24.3).
   */
  busy: boolean
}

const VideoPlaybackContext = createContext<VideoPlaybackCapability | null>(null)

export const VideoPlaybackProvider = VideoPlaybackContext.Provider

/** Avspillingskapabiliteten her, eller `null` der ingenting kan spilles. */
export function useVideoPlayback(): VideoPlaybackCapability | null {
  return useContext(VideoPlaybackContext)
}
