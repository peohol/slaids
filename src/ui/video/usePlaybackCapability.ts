/**
 * Avspillingskapabiliteten en flate gir videoene sine (§ 26.1, 1A.3).
 *
 * Brukes av de to flatene som får spille av: presentasjonsmodus og den
 * eksplisitte forhåndsvisningen i videodialogen. Seerens valg om å laste den
 * eksterne spilleren lever så lenge flaten lever, og den automatiske starten
 * brukes opp én gang per sideaktivering – av den første merkede videoen som
 * faktisk er klar når alle foran den er målt, eller av seerens eget trykk.
 */

import { useCallback, useMemo, useRef, useState } from 'react'
import type { VideoMedia } from '../../domain/types'
import { videoPlayerOrigin } from '../../video/playerOrigin'
import type { AutoplayReadiness, VideoPlaybackCapability } from './VideoPlayback'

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

type Readiness = Readonly<Record<string, AutoplayReadiness>>
const UNMEASURED: Readiness = {}

/**
 * Den første klare i sidens rekkefølge – men bare når alle foran den er målt.
 * En video som ennå ikke har svart, kan være den som skal starte.
 */
export function firstReady(keys: readonly string[], readiness: Readiness): string | null {
  for (const key of keys) {
    const status = readiness[key] ?? 'unknown'
    if (status === 'unknown') return null
    if (status === 'ready') return key
  }
  return null
}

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

  // Hva hver merket video vet om seg selv, for denne aktiveringen. En ny
  // aktivering begynner umålt.
  const [reported, setReported] = useState<{ activation: string | null; readiness: Readiness }>({
    activation: null,
    readiness: UNMEASURED,
  })
  const reportAutoplayReady = useCallback(
    (key: string, status: AutoplayReadiness) =>
      setReported((current) => {
        const readiness = current.activation === activation ? current.readiness : UNMEASURED
        if (current.activation === activation && (readiness[key] ?? 'unknown') === status) return current
        return { activation, readiness: { ...readiness, [key]: status } }
      }),
    [activation],
  )
  const readiness = reported.activation === activation ? reported.readiness : UNMEASURED
  const autoplayChoice =
    activation !== null && externalAllowed && claimed !== activation && !largeOpen
      ? firstReady(autoplayKeys, readiness)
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
