/**
 * Hvem som kan starte en video, og hva som skjer da (§ 26.1, 1A.2–1A.3).
 *
 * Reglene som testes: uten avspillingskapabilitet er videoen bare en lokal
 * plassholder; uten konfigurert vert tilbys bare «Åpne i YouTube»; spilleren
 * monteres først når seeren ber om det, i en ramme med vertens sandkasse og
 * uten avsender; en for liten flate tilbyr «Spill av større»; automatisk start
 * krever seerens tillatelse og skjer én gang; og ingen ramme overlever at
 * flaten forsvinner.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { VideoMedia } from '../../domain/types'
import { videoMedia } from '../../domain/video'
import { VIDEO_PLAYER_PATH } from '../../video/playerOrigin'
import { VideoPlaybackProvider, type VideoPlaybackCapability } from './VideoPlayback'
import { VideoSurface } from './VideoSurface'
import { VIDEO_HOST_ALLOW, VIDEO_HOST_SANDBOX } from './YouTubePlayer'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ORIGIN = 'https://player.test'

function media(playback: Partial<VideoMedia['playback']> = {}): VideoMedia {
  const result = videoMedia({ provider: 'youtube', videoId: 'M7lc1UVf-VE' }, playback, 'Demo')
  if (!result.ok) throw new Error('ugyldig video')
  return result.value
}

function capability(overrides: Partial<VideoPlaybackCapability> = {}): VideoPlaybackCapability {
  return {
    playerOrigin: ORIGIN,
    externalAllowed: false,
    allowExternal: vi.fn(),
    autoplayKey: null,
    claimAutoplay: vi.fn(() => true),
    openLarge: null,
    largeOpen: false,
    notify: vi.fn(),
    ...overrides,
  }
}

let mounted: { root: Root; container: HTMLElement } | null = null
let boxSize = { width: 640, height: 360 }

beforeEach(() => {
  boxSize = { width: 640, height: 360 }
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ x: 0, y: 0, top: 0, left: 0, right: boxSize.width, bottom: boxSize.height, ...boxSize, toJSON: () => ({}) }) as DOMRect,
  )
})

afterEach(() => {
  if (mounted) {
    act(() => mounted?.root.unmount())
    mounted.container.remove()
    mounted = null
  }
  vi.restoreAllMocks()
})

function render(element: React.ReactElement): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  mounted = { root, container }
  act(() => root.render(element))
  return container
}

function rerender(element: React.ReactElement): void {
  act(() => mounted?.root.render(element))
}

const byTestId = (root: ParentNode, id: string) => root.querySelector(`[data-testid="${id}"]`)

describe('VideoSurface', () => {
  it('er bare en lokal plassholder uten avspillingskapabilitet', () => {
    const container = render(<VideoSurface video={media()} variant="zone" playKey="a" />)
    expect(byTestId(container, 'video-placeholder')).not.toBeNull()
    expect(container.querySelector('iframe, script, img, button, a')).toBeNull()
    expect(container.textContent).toContain('Demo')
  })

  it('tilbyr bare «Åpne i YouTube» når ingen avspillingsvert er satt', () => {
    const container = render(
      <VideoPlaybackProvider value={capability({ playerOrigin: null })}>
        <VideoSurface video={media({ startSeconds: 12 })} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(byTestId(container, 'video-play')).toBeNull()
    const link = byTestId(container, 'video-open-youtube') as HTMLAnchorElement
    expect(link.href).toBe('https://www.youtube.com/watch?v=M7lc1UVf-VE&t=12s')
    expect(link.rel).toBe('noopener noreferrer')
    expect(link.target).toBe('_blank')
  })

  it('monterer spilleren først når seeren trykker «Spill av», i en isolert ramme', () => {
    const allowExternal = vi.fn()
    const container = render(
      <VideoPlaybackProvider value={capability({ allowExternal })}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.textContent).toContain('Avspilling laster YouTube-spilleren fra YouTube.')
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    expect(allowExternal).toHaveBeenCalledOnce()
    const frame = container.querySelector('iframe') as HTMLIFrameElement
    expect(frame.src).toBe(`${ORIGIN}${VIDEO_PLAYER_PATH}`)
    expect(frame.getAttribute('sandbox')).toBe(VIDEO_HOST_SANDBOX)
    expect(frame.getAttribute('allow')).toBe(VIDEO_HOST_ALLOW)
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(frame.getAttribute('sandbox')).not.toContain('allow-top-navigation')
    // Ingenting legges over den aktive spilleren.
    expect(byTestId(container, 'video-placeholder')).toBeNull()
  })

  it('river ned spilleren når flaten forsvinner', () => {
    const container = render(
      <VideoPlaybackProvider value={capability()}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    expect(container.querySelector('iframe')).not.toBeNull()
    rerender(<VideoPlaybackProvider value={capability()}>{null}</VideoPlaybackProvider>)
    expect(container.querySelector('iframe')).toBeNull()
  })

  it('tilbyr «Spill av større» der det ikke er plass, og monterer ingen spiller', () => {
    boxSize = { width: 180, height: 120 }
    const openLarge = vi.fn()
    const video = media()
    const container = render(
      <VideoPlaybackProvider value={capability({ openLarge })}>
        <VideoSurface video={video} variant="zone" playKey="sone-1" />
      </VideoPlaybackProvider>,
    )
    expect(byTestId(container, 'video-play')).toBeNull()
    act(() => (byTestId(container, 'video-play-large') as HTMLButtonElement).click())
    expect(openLarge).toHaveBeenCalledWith(video, 'sone-1')
    expect(container.querySelector('iframe')).toBeNull()
  })

  it('avslutter en spiller som ikke lenger har plass', () => {
    const container = render(
      <VideoPlaybackProvider value={capability()}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    expect(container.querySelector('iframe')).not.toBeNull()
    boxSize = { width: 150, height: 150 }
    act(() => window.dispatchEvent(new Event('resize')))
    expect(container.querySelector('iframe')).toBeNull()
    expect(byTestId(container, 'video-message')?.textContent).toBe('Videoen har ikke plass til å spilles av her.')
  })

  it('starter av seg selv bare med seerens tillatelse, for den valgte videoen', () => {
    const claimAutoplay = vi.fn(() => true)
    const video = media({ autoplay: true })
    const notAllowed = render(
      <VideoPlaybackProvider value={capability({ autoplayKey: 'a', claimAutoplay })}>
        <VideoSurface video={video} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(notAllowed.querySelector('iframe')).toBeNull()
    expect(claimAutoplay).not.toHaveBeenCalled()

    rerender(
      <VideoPlaybackProvider value={capability({ autoplayKey: 'b', claimAutoplay, externalAllowed: true })}>
        <VideoSurface video={video} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(notAllowed.querySelector('iframe')).toBeNull()

    rerender(
      <VideoPlaybackProvider value={capability({ autoplayKey: 'a', claimAutoplay, externalAllowed: true })}>
        <VideoSurface video={video} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(claimAutoplay).toHaveBeenCalledWith('a')
    expect(notAllowed.querySelector('iframe')).not.toBeNull()
  })

  it('stanser spillerne på siden mens den store visningen er åpen', () => {
    const container = render(
      <VideoPlaybackProvider value={capability()}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    act(() => (byTestId(container, 'video-play') as HTMLButtonElement).click())
    rerender(
      <VideoPlaybackProvider value={capability({ largeOpen: true })}>
        <VideoSurface video={media()} variant="zone" playKey="a" />
      </VideoPlaybackProvider>,
    )
    expect(container.querySelector('iframe')).toBeNull()
  })
})
