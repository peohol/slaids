/**
 * Avspillingskapabiliteten en flate gir videoene sine (§ 26.1, 1A.3).
 *
 * Brukes av de to flatene som får spille av: presentasjonsmodus og den
 * eksplisitte forhåndsvisningen i videodialogen. Seerens valg om å laste
 * leverandørens spiller lever så lenge flaten lever, og den automatiske starten
 * brukes opp én gang per sideaktivering – av den første merkede videoen som
 * faktisk er klar når alle foran den er målt, eller av seerens eget trykk.
 */

import { useCallback, useMemo, useRef, useState } from 'react'
import type { VideoMedia, VideoProvider } from '../../domain/types'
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
  /** Leverandørene som har en video i visningen merket for automatisk start. */
  autoplayProviders?: readonly VideoProvider[]
  openLarge?: ((video: VideoMedia, key: string) => void) | null
  largeOpen?: boolean
  closeLarge?: ((key: string) => void) | null
  notify?: (message: string) => void
  reportCramped?: ((key: string, video: VideoMedia | null) => void) | null
}

const ignore = (): void => {}
const NONE: readonly string[] = []
const NO_PROVIDERS: readonly VideoProvider[] = []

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
  autoplayProviders = NO_PROVIDERS,
  openLarge = null,
  largeOpen = false,
  closeLarge = null,
  notify = ignore,
  reportCramped = null,
}: PlaybackCapabilityOptions): VideoPlaybackCapability {
  const playerOrigin = useMemo(() => videoPlayerOrigin(), [])
  const [allowedProviders, setAllowedProviders] = useState<readonly VideoProvider[]>(NO_PROVIDERS)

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

  const allowExternal = useCallback(
    (provider: VideoProvider) => {
      setAllowedProviders((current) => (current.includes(provider) ? current : [...current, provider]))
      consume()
    },
    [consume],
  )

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
    activation !== null && allowedProviders.length > 0 && claimed !== activation && !largeOpen
      ? firstReady(autoplayKeys, readiness)
      : null

  const [playing, setPlaying] = useState<readonly string[]>(NONE)
  const reportPlaying = useCallback(
    (key: string, plays: boolean) =>
      setPlaying((current) => {
        if (current.includes(key) === plays) return current
        return plays ? [...current, key] : current.filter((each) => each !== key)
      }),
    [],
  )
  // Umålt regnes med: en video som skal starte av seg selv, skal ikke rekke å bli bladd forbi.
  const autoplayPending =
    activation !== null &&
    allowedProviders.length > 0 &&
    claimed !== activation &&
    autoplayKeys.some((key) => (readiness[key] ?? 'unknown') !== 'not-ready')
  const busy = largeOpen || playing.length > 0 || autoplayPending

  return useMemo(
    () => ({
      playerOrigin,
      allowedProviders,
      allowExternal,
      activation,
      autoplayProviders,
      autoplayChoice,
      reportAutoplayReady,
      claimAutoplay,
      openLarge,
      largeOpen,
      closeLarge,
      notify,
      reportCramped,
      reportPlaying,
      busy,
    }),
    [
      activation,
      allowExternal,
      allowedProviders,
      autoplayChoice,
      autoplayProviders,
      busy,
      claimAutoplay,
      closeLarge,
      largeOpen,
      notify,
      openLarge,
      playerOrigin,
      reportAutoplayReady,
      reportCramped,
      reportPlaying,
    ],
  )
}
