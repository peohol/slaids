/**
 * Avspillingskapabiliteten en flate gir videoene sine (§ 26.1, 1A.3).
 *
 * Brukes av de to flatene som får spille av: presentasjonsmodus og den
 * eksplisitte forhåndsvisningen i videodialogen. Seerens valg om å laste den
 * eksterne spilleren lever så lenge flaten lever, og den automatiske starten
 * brukes opp én gang per sideaktivering.
 */

import { useCallback, useMemo, useRef, useState } from 'react'
import type { VideoMedia } from '../../domain/types'
import { videoPlayerOrigin } from '../../video/playerOrigin'
import type { VideoPlaybackCapability } from './VideoPlayback'

export interface PlaybackCapabilityOptions {
  /**
   * Endres for hver sideaktivering. En ny verdi gir en ny automatisk start;
   * `null` betyr at flaten aldri starter noe av seg selv.
   */
  activation: string | null
  /** Videoen på siden som får starte av seg selv, om noen. */
  autoplayKey?: string | null
  openLarge?: ((video: VideoMedia, key: string) => void) | null
  largeOpen?: boolean
  notify?: (message: string) => void
}

const ignore = (): void => {}

export function usePlaybackCapability({
  activation,
  autoplayKey = null,
  openLarge = null,
  largeOpen = false,
  notify = ignore,
}: PlaybackCapabilityOptions): VideoPlaybackCapability {
  const playerOrigin = useMemo(() => videoPlayerOrigin(), [])
  const [externalAllowed, setExternalAllowed] = useState(false)
  const allowExternal = useCallback(() => setExternalAllowed(true), [])
  // Hvilken aktivering som allerede har brukt sin automatiske start.
  const claimed = useRef<string | null>(null)
  const claimAutoplay = useCallback(
    (key: string): boolean => {
      if (activation === null || key !== autoplayKey || claimed.current === activation) return false
      claimed.current = activation
      return true
    },
    [activation, autoplayKey],
  )

  return useMemo(
    () => ({
      playerOrigin,
      externalAllowed,
      allowExternal,
      autoplayKey: activation === null ? null : autoplayKey,
      claimAutoplay,
      openLarge,
      largeOpen,
      notify,
    }),
    [activation, allowExternal, autoplayKey, claimAutoplay, externalAllowed, largeOpen, notify, openLarge, playerOrigin],
  )
}
