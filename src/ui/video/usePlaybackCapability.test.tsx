/**
 * Hvem som får starte av seg selv (§ 26.1, 1A.3): den første merkede videoen i
 * sidens rekkefølge som faktisk er klar, høyst én per sideaktivering, og aldri
 * ved siden av en video seeren selv startet.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { usePlaybackCapability, type PlaybackCapabilityOptions } from './usePlaybackCapability'
import type { VideoPlaybackCapability } from './VideoPlayback'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
})

/** Kapabiliteten slik den er etter siste tegning. */
function harness(initial: PlaybackCapabilityOptions) {
  let latest: VideoPlaybackCapability | null = null
  function Probe(props: PlaybackCapabilityOptions) {
    latest = usePlaybackCapability(props)
    return null
  }
  root = createRoot(document.createElement('div'))
  act(() => root?.render(<Probe {...initial} />))
  return {
    get current(): VideoPlaybackCapability {
      if (!latest) throw new Error('ikke tegnet')
      return latest
    },
    update(options: PlaybackCapabilityOptions) {
      act(() => root?.render(<Probe {...options} />))
    },
  }
}

const KEYS = ['a', 'b', 'c']

describe('usePlaybackCapability', () => {
  it('velger ingen før seeren har tillatt spilleren', () => {
    const h = harness({ activation: 'p:1', autoplayKeys: KEYS })
    act(() => h.current.reportAutoplayReady('a', 'ready'))
    expect(h.current.autoplayChoice).toBeNull()
  })

  it('velger den første klare i sidens rekkefølge, ikke den første merkede', () => {
    const h = harness({ activation: 'p:1', autoplayKeys: KEYS })
    act(() => h.current.allowExternal('youtube'))
    h.update({ activation: 'p:2', autoplayKeys: KEYS })
    act(() => {
      h.current.reportAutoplayReady('c', 'ready')
      h.current.reportAutoplayReady('b', 'ready')
      h.current.reportAutoplayReady('a', 'not-ready')
    })
    expect(h.current.autoplayChoice).toBe('b')
    let claimed = false
    act(() => {
      claimed = h.current.claimAutoplay('b')
    })
    expect(claimed).toBe(true)
    expect(h.current.autoplayChoice).toBeNull()
    expect(h.current.claimAutoplay('c')).toBe(false)
  })

  it('venter på at alle foran er målt, selv om en senere melder seg klar først', () => {
    const h = harness({ activation: 'p:1', autoplayKeys: KEYS })
    act(() => h.current.allowExternal('youtube'))
    h.update({ activation: 'p:2', autoplayKeys: KEYS })
    // B svarer først: A er ennå ikke målt, så ingenting velges.
    act(() => h.current.reportAutoplayReady('b', 'ready'))
    expect(h.current.autoplayChoice).toBeNull()
    act(() => h.current.reportAutoplayReady('a', 'unknown'))
    expect(h.current.autoplayChoice).toBeNull()
    // A er målt og klar: A vinner, fordi den står først.
    act(() => h.current.reportAutoplayReady('a', 'ready'))
    expect(h.current.autoplayChoice).toBe('a')

    // En ny aktivering begynner umålt igjen; en A som ikke kvalifiserer, slipper B fram.
    h.update({ activation: 'p:3', autoplayKeys: KEYS })
    act(() => h.current.reportAutoplayReady('b', 'ready'))
    expect(h.current.autoplayChoice).toBeNull()
    act(() => h.current.reportAutoplayReady('a', 'not-ready'))
    expect(h.current.autoplayChoice).toBe('b')
  })

  it('en manuell start bruker opp sidens automatiske start', () => {
    const h = harness({ activation: 'p:1', autoplayKeys: KEYS })
    act(() => h.current.reportAutoplayReady('a', 'ready'))
    act(() => h.current.allowExternal('youtube'))
    expect(h.current.allowedProviders).toEqual(['youtube'])
    expect(h.current.autoplayChoice).toBeNull()
    expect(h.current.claimAutoplay('a')).toBe(false)

    // Et nytt besøk har sin egen automatiske start.
    h.update({ activation: 'p:2', autoplayKeys: KEYS })
    act(() => h.current.reportAutoplayReady('a', 'ready'))
    expect(h.current.autoplayChoice).toBe('a')
  })

  it('starter aldri noe uten aktivering, eller mens den store visningen er åpen', () => {
    const none = harness({ activation: null, autoplayKeys: KEYS })
    act(() => none.current.allowExternal('youtube'))
    act(() => none.current.reportAutoplayReady('a', 'ready'))
    expect(none.current.autoplayChoice).toBeNull()
    expect(none.current.claimAutoplay('a')).toBe(false)
    act(() => root?.unmount())

    const h = harness({ activation: 'p:1', autoplayKeys: KEYS })
    act(() => h.current.allowExternal('youtube'))
    h.update({ activation: 'p:2', autoplayKeys: KEYS, largeOpen: true })
    act(() => h.current.reportAutoplayReady('a', 'ready'))
    expect(h.current.autoplayChoice).toBeNull()
  })

  it('husker seerens valg per leverandør', () => {
    const h = harness({ activation: 'p:1' })
    expect(h.current.allowedProviders).toEqual([])
    act(() => h.current.allowExternal('vimeo'))
    act(() => h.current.allowExternal('vimeo'))
    expect(h.current.allowedProviders).toEqual(['vimeo'])
    act(() => h.current.allowExternal('youtube'))
    expect(h.current.allowedProviders).toEqual(['vimeo', 'youtube'])
  })

  it('tar bare imot merkede videoer', () => {
    const h = harness({ activation: 'p:1', autoplayKeys: ['a'] })
    act(() => h.current.allowExternal('youtube'))
    h.update({ activation: 'p:2', autoplayKeys: ['a'] })
    expect(h.current.claimAutoplay('x')).toBe(false)
    expect(h.current.claimAutoplay('a')).toBe(true)
  })
})

describe('om noe spiller (§ 24.3)', () => {
  it('gjelder fra en merket video venter på å starte, til den er ferdig', () => {
    const h = harness({ activation: 'p:1' })
    act(() => h.current.allowExternal('youtube'))
    expect(h.current.busy).toBe(false)
    // Ny side med en merket video: umålt, så klar, så i gang, så ferdig.
    h.update({ activation: 'p:2', autoplayKeys: ['a'] })
    expect(h.current.busy).toBe(true)
    act(() => h.current.reportAutoplayReady('a', 'ready'))
    act(() => {
      h.current.claimAutoplay('a')
      h.current.reportPlaying('a', true)
    })
    expect(h.current.busy).toBe(true)
    act(() => h.current.reportPlaying('a', false))
    expect(h.current.busy).toBe(false)
  })

  it('gjelder ikke en merket video som ikke kan starte, eller som seeren ikke har tillatt', () => {
    const h = harness({ activation: 'p:1', autoplayKeys: ['a'] })
    expect(h.current.busy).toBe(false)
    act(() => h.current.allowExternal('youtube'))
    h.update({ activation: 'p:2', autoplayKeys: ['a'] })
    act(() => h.current.reportAutoplayReady('a', 'not-ready'))
    expect(h.current.busy).toBe(false)
  })

  it('gjelder så lenge en video står stort', () => {
    expect(harness({ activation: 'p:1', largeOpen: true }).current.busy).toBe(true)
  })
})
