/**
 * Avspillingskapabiliteten en flate gir videoene sine (§ 26.1, 1A.3).
 *
 * Brukes av de to flatene som får spille av: presentasjonsmodus og den
 * eksplisitte forhåndsvisningen i videodialogen. Seerens valg om å laste den
 * eksterne spilleren lever så lenge flaten lever, og den automatiske starten
 * brukes opp én gang per sideaktivering – av den første merkede videoen som
 * faktisk er klar, eller av seerens eget trykk.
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
  /** Sidens videoer som er merket for automatisk start, i sidens rekkefølge. */
  autoplayKeys?: readonly string[]
  /** Om visningen har noen video merket for automatisk start. */
  autoplayInView?: boolean
  openLarge?: ((video: VideoMedia, key: string) => void) | null
  largeOpen?: boolean
  notify?: (message: string) => void
  reportCramped?: ((key: string, video: VideoMedia | null) => void) | null
}

const ignore = (): void => {}
const NONE: readonly string[] = []

export function usePlaybackCapability({
  activation,
  autoplayKeys = NONE,
  autoplayInView = false,
  openLarge = null,
  largeOpen = false,
  notify = ignore,
  reportCramped = null,
}: PlaybackCapabilityOptions): VideoPlaybackCapability {
  const playerOrigin = useMemo(() => videoPlayerOrigin(), [])
  const [externalAllowed, setExternalAllowed] = useState(false)

  // Hvilken aktivering som allerede har brukt sin automatiske start. Refen
  // svarer med en gang (to kall i samme øyeblikk), tilstanden tegner på nytt.
  const claimedRef = useRef<string | null>(null)
  const [claimed, setClaimed] = useState<string | null>(null)
  const consume = useCallback((): boolean => {
    if (activation === null || claimedRef.current === activation) return false
    claimedRef.current = activation
    setClaimed(activation)
    return true
  }, [activation])

  const allowExternal = useCallback(() => {
    setExternalAllowed(true)
    consume()
  }, [consume])

  const claimAutoplay = useCallback(
    (key: string): boolean => autoplayKeys.includes(key) && consume(),
    [autoplayKeys, consume],
  )

  // Hvilke merkede videoer som er klare nå, for denne aktiveringen.
  const [ready, setReady] = useState<{ activation: string | null; keys: readonly string[] }>({
    activation: null,
    keys: NONE,
  })
  const reportAutoplayReady = useCallback(
    (key: string, isReady: boolean) =>
      setReady((current) => {
        const keys = current.activation === activation ? current.keys : NONE
        if (keys.includes(key) === isReady && current.activation === activation) return current
        return { activation, keys: isReady ? [...keys, key] : keys.filter((each) => each !== key) }
      }),
    [activation],
  )
  const readyKeys = ready.activation === activation ? ready.keys : NONE
  const autoplayChoice =
    activation !== null && externalAllowed && claimed !== activation && !largeOpen
      ? (autoplayKeys.find((key) => readyKeys.includes(key)) ?? null)
      : null

  return useMemo(
    () => ({
      playerOrigin,
      externalAllowed,
      allowExternal,
      activation,
      autoplayInView,
      autoplayChoice,
      reportAutoplayReady,
      claimAutoplay,
      openLarge,
      largeOpen,
      notify,
      reportCramped,
    }),
    [
      activation,
      allowExternal,
      autoplayChoice,
      autoplayInView,
      claimAutoplay,
      externalAllowed,
      largeOpen,
      notify,
      openLarge,
      playerOrigin,
      reportAutoplayReady,
      reportCramped,
    ],
  )
}
